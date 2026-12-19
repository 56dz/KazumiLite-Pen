/*
 * httpjson —— 有道词典笔 Falcon 原生 JSAPI（纯 C）
 *
 * 存在原因：运行时的 $falcon.jsapi.http.request 会对 data 字符串做二次 JSON 序列化
 * （httpbin 实测：Content-Length 明显大于原始 JSON，服务端 json 字段收到的是字符串），
 * 也无法通过任何开关发送原始请求体，导致 DeepSeek/GLM 等 OpenAI 兼容 API 返回 422。
 *
 * 本模块直接调用设备自带的 libcurl，把 JS 传入的字符串原样作为 POST body 发送。
 *
 * JS 用法：
 *   import { postSync } from 'httpjson'
 *   const r = postSync(url, "Key: value\r\nKey2: v2", bodyString, timeoutMs)
 *   // r = { status:number, body:string, error:string|null, curlCode:number }
 *
 * 异步接口（页面不卡死的关键）：
 *   const id = startPost(url, headers, body, timeoutMs)   // 立即返回，后台线程发请求
 *   const raw = takeResult(id)                            // 轮询：null=未完成，字符串=JSON 结果
 *   cancelAll()                                           // 页面销毁时丢弃所有在途请求
 * 同步接口 postSync 保留给诊断使用。
 *
 * 纯 C 实现（不使用 C++ 标准库），避免与设备上的 libstdc++ ABI 耦合。
 */

#include <jquick_config.h>
#include <jsmodules/JSCModuleExtension.h>
#include <quickjs/quickjs.h>

#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

/* ---------------- libcurl 最小声明（无需 curl 头文件） ---------------- */
typedef void CURL;
struct curl_slist;
typedef struct curl_slist CURL_slist;

extern CURL *curl_easy_init(void);
extern void curl_easy_cleanup(CURL *handle);
extern int curl_easy_setopt(CURL *handle, int option, ...);
extern int curl_easy_perform(CURL *handle);
extern int curl_easy_getinfo(CURL *handle, int info, ...);
extern CURL_slist *curl_slist_append(CURL_slist *list, const char *s);
extern void curl_slist_free_all(CURL_slist *list);
extern const char *curl_easy_strerror(int code);

#define CURLOPT_WRITEDATA 10001
#define CURLOPT_URL 10002
#define CURLOPT_POSTFIELDS 10015
#define CURLOPT_HTTPHEADER 10023
#define CURLOPT_WRITEFUNCTION 20011
#define CURLOPT_TIMEOUT_MS 155
#define CURLOPT_CONNECTTIMEOUT_MS 156
#define CURLOPT_LOW_SPEED_LIMIT 19
#define CURLOPT_LOW_SPEED_TIME 20
#define CURLOPT_FOLLOWLOCATION 52
#define CURLOPT_SSLVERSION 32
#define CURL_SSLVERSION_TLSv1_2 6L
#define CURL_SSLVERSION_MAX_TLSv1_2 (6L << 16)
#define CURLOPT_SSL_VERIFYPEER 64
#define CURLOPT_SSL_VERIFYHOST 81
#define CURLOPT_NOSIGNAL 99
#define CURLOPT_POST 47
#define CURLOPT_POSTFIELDSIZE 60
#define CURLOPT_ACCEPT_ENCODING 10102
#define CURLOPT_IPRESOLVE 113
#define CURL_IPRESOLVE_V4 1L
#define CURLOPT_NOPROGRESS 43
#define CURLOPT_XFERINFODATA 10057
#define CURLOPT_XFERINFOFUNCTION 20219
#define CURLINFO_RESPONSE_CODE 0x200002
#define CURLINFO_CONTENT_LENGTH_DOWNLOAD_T 0x60000f

static const char *curl_code_hint(int code) {
    switch (code) {
        case 6:  return "dns_resolve_failed";
        case 7:  return "connect_failed";
        case 28: return "operation_timedout";
        case 35: return "ssl_connect_error";
        case 52: return "empty_reply";
        case 56: return "recv_error";
        case 60: return "ssl_cacert";
        default: return NULL;
    }
}

struct resp_buf {
    char *data;
    size_t len;
    size_t cap;
};

static size_t write_cb(char *ptr, size_t size, size_t nmemb, void *userdata) {
    struct resp_buf *b = (struct resp_buf *)userdata;
    size_t n = size * nmemb;
    if (b->len + n + 1 > b->cap) {
        size_t cap = b->cap ? b->cap : 4096;
        while (cap < b->len + n + 1) cap *= 2;
        char *p = (char *)realloc(b->data, cap);
        if (!p) return 0;
        b->data = p;
        b->cap = cap;
    }
    memcpy(b->data + b->len, ptr, n);
    b->len += n;
    b->data[b->len] = '\0';
    return n;
}

static char *dup_str(const char *s) {
    size_t n;
    char *p;
    if (!s) return NULL;
    n = strlen(s) + 1;
    p = (char *)malloc(n);
    if (p) memcpy(p, s, n);
    return p;
}

/* headersText: "Key: value\nKey2: value2"（JS 侧用 \r\n 或 \n 拼接均可）
 * insecure: 1 = 跳过 TLS 校验（设备无 CA 库时的回退路径，结果中会标记） */
static int do_post(const char *url, const char *headersText, const char *body, long bodyLen,
                   long timeoutMs, int insecure, struct resp_buf *out, long *status,
                   int *curlCode, char **errMsg) {
    CURL *h;
    CURL_slist *list = NULL;
    int code;

    *status = 0;
    *curlCode = 0;
    *errMsg = NULL;

    h = curl_easy_init();
    if (!h) {
        *errMsg = dup_str("curl_easy_init failed");
        return -1;
    }
    if (headersText && headersText[0]) {
        char *copy = dup_str(headersText);
        if (copy) {
            char *save = NULL;
            char *line = strtok_r(copy, "\n", &save);
            while (line) {
                size_t l = strlen(line);
                while (l && (line[l - 1] == '\r' || line[l - 1] == ' ')) line[--l] = '\0';
                if (l) list = curl_slist_append(list, line);
                line = strtok_r(NULL, "\n", &save);
            }
            free(copy);
        }
    }

    curl_easy_setopt(h, CURLOPT_URL, url);
    if (list) curl_easy_setopt(h, CURLOPT_HTTPHEADER, list);
    curl_easy_setopt(h, CURLOPT_POST, 1L);
    curl_easy_setopt(h, CURLOPT_POSTFIELDS, body);
    curl_easy_setopt(h, CURLOPT_POSTFIELDSIZE, bodyLen);
    curl_easy_setopt(h, CURLOPT_WRITEFUNCTION, write_cb);
    curl_easy_setopt(h, CURLOPT_WRITEDATA, out);
    curl_easy_setopt(h, CURLOPT_TIMEOUT_MS, timeoutMs);
    curl_easy_setopt(h, CURLOPT_CONNECTTIMEOUT_MS, (timeoutMs > 0 && timeoutMs < 10000L) ? timeoutMs : 10000L);
    curl_easy_setopt(h, CURLOPT_FOLLOWLOCATION, 1L);
    curl_easy_setopt(h, CURLOPT_NOSIGNAL, 1L);
    curl_easy_setopt(h, CURLOPT_IPRESOLVE, CURL_IPRESOLVE_V4);
    curl_easy_setopt(h, CURLOPT_SSLVERSION, CURL_SSLVERSION_TLSv1_2 | CURL_SSLVERSION_MAX_TLSv1_2);
    curl_easy_setopt(h, CURLOPT_ACCEPT_ENCODING, "");
    if (insecure) {
        curl_easy_setopt(h, CURLOPT_SSL_VERIFYPEER, 0L);
        curl_easy_setopt(h, CURLOPT_SSL_VERIFYHOST, 0L);
    } else {
        curl_easy_setopt(h, CURLOPT_SSL_VERIFYPEER, 1L);
        curl_easy_setopt(h, CURLOPT_SSL_VERIFYHOST, 2L);
    }

    code = curl_easy_perform(h);
    *curlCode = code;
    if (code == 0) {
        curl_easy_getinfo(h, CURLINFO_RESPONSE_CODE, status);
    } else {
        char tmp[128];
        const char *msg = curl_easy_strerror(code);
        const char *hint = curl_code_hint(code);
        if (hint && (!msg || strcmp(msg, "Error") == 0)) msg = hint;
        snprintf(tmp, sizeof(tmp), "curl#%d: %s", code, msg ? msg : "unknown");
        *errMsg = dup_str(tmp);
    }

    if (list) curl_slist_free_all(list);
    curl_easy_cleanup(h);
    return code == 0 ? 0 : -1;
}

/* GET（弹幕 protobuf 等二进制下载）：结构同 do_post 但**不设 CURLOPT_POST**（默认 GET），
 * write_cb 无损累积任意字节；JS_NewArrayBufferCopy 承载（无 \0 截断风险）。 */
static int do_get(const char *url, const char *headersText, long timeoutMs, int insecure,
                  struct resp_buf *out, long *status, int *curlCode, char **errMsg) {
    CURL *h;
    CURL_slist *list = NULL;
    int code;

    *status = 0;
    *curlCode = 0;
    *errMsg = NULL;

    h = curl_easy_init();
    if (!h) {
        *errMsg = dup_str("curl_easy_init failed");
        return -1;
    }
    if (headersText && headersText[0]) {
        char *copy = dup_str(headersText);
        if (copy) {
            char *save = NULL;
            char *line = strtok_r(copy, "\n", &save);
            while (line) {
                size_t l = strlen(line);
                while (l && (line[l - 1] == '\r' || line[l - 1] == ' ')) line[--l] = '\0';
                if (l) list = curl_slist_append(list, line);
                line = strtok_r(NULL, "\n", &save);
            }
            free(copy);
        }
    }

    curl_easy_setopt(h, CURLOPT_URL, url);
    if (list) curl_easy_setopt(h, CURLOPT_HTTPHEADER, list);
    curl_easy_setopt(h, CURLOPT_WRITEFUNCTION, write_cb);
    curl_easy_setopt(h, CURLOPT_WRITEDATA, out);
    curl_easy_setopt(h, CURLOPT_TIMEOUT_MS, timeoutMs);
    curl_easy_setopt(h, CURLOPT_CONNECTTIMEOUT_MS, (timeoutMs > 0 && timeoutMs < 10000L) ? timeoutMs : 10000L);
    curl_easy_setopt(h, CURLOPT_FOLLOWLOCATION, 1L);
    curl_easy_setopt(h, CURLOPT_NOSIGNAL, 1L);
    curl_easy_setopt(h, CURLOPT_IPRESOLVE, CURL_IPRESOLVE_V4);
    curl_easy_setopt(h, CURLOPT_SSLVERSION, CURL_SSLVERSION_TLSv1_2 | CURL_SSLVERSION_MAX_TLSv1_2);
    curl_easy_setopt(h, CURLOPT_ACCEPT_ENCODING, "");
    if (insecure) {
        curl_easy_setopt(h, CURLOPT_SSL_VERIFYPEER, 0L);
        curl_easy_setopt(h, CURLOPT_SSL_VERIFYHOST, 0L);
    } else {
        curl_easy_setopt(h, CURLOPT_SSL_VERIFYPEER, 1L);
        curl_easy_setopt(h, CURLOPT_SSL_VERIFYHOST, 2L);
    }

    code = curl_easy_perform(h);
    *curlCode = code;
    if (code == 0) {
        curl_easy_getinfo(h, CURLINFO_RESPONSE_CODE, status);
    } else {
        char tmp[128];
        const char *msg = curl_easy_strerror(code);
        const char *hint = curl_code_hint(code);
        if (hint && (!msg || strcmp(msg, "Error") == 0)) msg = hint;
        snprintf(tmp, sizeof(tmp), "curl#%d: %s", code, msg ? msg : "unknown");
        *errMsg = dup_str(tmp);
    }

    if (list) curl_slist_free_all(list);
    curl_easy_cleanup(h);
    return code == 0 ? 0 : -1;
}

/* 证书类错误（设备无 CA 库时命中） */
static int is_cert_error(int code) {
    switch (code) {
        case 35: /* SSL connect error */
        case 51: /* peer certificate cannot be authenticated */
        case 58: /* problem with local certificate */
        case 59: /* could not use specified SSL cipher */
        case 60: /* peer certificate cannot be authenticated with known CA */
        case 66: /* SSL engine init failed */
        case 77: /* problem with the SSL CA cert (path? access rights?) */
        case 83: /* issuer check failed */
        case 90: /* OCSP response invalid */
        case 91: /* OCSP response error */
            return 1;
        default:
            return 0;
    }
}

/* ---------------- JS 绑定 ---------------- */

static JSValue build_result(JSContext *ctx, struct resp_buf *b, long status, int curlCode,
                            const char *errMsg, int insecure) {
    JSValue obj = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, obj, "status", JS_NewInt32(ctx, (int)status));
    JS_SetPropertyStr(ctx, obj, "body", JS_NewStringLen(ctx, b->data ? b->data : "", b->len));
    JS_SetPropertyStr(ctx, obj, "curlCode", JS_NewInt32(ctx, curlCode));
    JS_SetPropertyStr(ctx, obj, "insecure", JS_NewBool(ctx, insecure ? 1 : 0));
    if (errMsg) JS_SetPropertyStr(ctx, obj, "error", JS_NewString(ctx, errMsg));
    else JS_SetPropertyStr(ctx, obj, "error", JS_NULL);
    return obj;
}

/* postSync(url, headers, body, timeoutMs[, mode])
 *   mode: 0/缺省 = 先校验证书，遇证书错误自动回退（结果 insecure=true）
 *         1       = 直接跳过证书校验（诊断用）
 *         2       = 严格校验，不回退
 * 返回 { status, body, error, curlCode, insecure }
 */
static JSValue js_post_sync(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    const char *url = NULL;
    const char *headers = NULL;
    const char *body = NULL;
    size_t bodyLen = 0;
    int timeoutMs = 60000;
    int mode = 0;
    int insecure = 0;
    struct resp_buf b;
    long status = 0;
    int curlCode = 0;
    char *errMsg = NULL;
    JSValue res;

    (void)this_val;
    if (argc < 3) {
        return JS_ThrowTypeError(ctx, "httpjson.postSync(url, headers, body, timeoutMs[, mode])");
    }
    url = JS_ToCString(ctx, argv[0]);
    if (!url) return JS_EXCEPTION;
    if (!JS_IsUndefined(argv[1]) && !JS_IsNull(argv[1])) headers = JS_ToCString(ctx, argv[1]);
    body = JS_ToCStringLen(ctx, &bodyLen, argv[2]);
    if (!body) {
        JS_FreeCString(ctx, url);
        if (headers) JS_FreeCString(ctx, headers);
        return JS_EXCEPTION;
    }
    if (argc > 3) JS_ToInt32(ctx, &timeoutMs, argv[3]);
    if (timeoutMs <= 0) timeoutMs = 60000;
    if (argc > 4) JS_ToInt32(ctx, &mode, argv[4]);

    memset(&b, 0, sizeof(b));
    if (mode == 1) insecure = 1;
    do_post(url, headers ? headers : "", body, (long)bodyLen, (long)timeoutMs, insecure,
            &b, &status, &curlCode, &errMsg);

    if (errMsg && mode == 0 && is_cert_error(curlCode)) {
        /* 设备无 CA 库：按运行时同样不校验的方式重试一次，并在结果中标记 */
        if (b.data) {
            free(b.data);
            memset(&b, 0, sizeof(b));
        }
        free(errMsg);
        errMsg = NULL;
        do_post(url, headers ? headers : "", body, (long)bodyLen, (long)timeoutMs, 1,
                &b, &status, &curlCode, &errMsg);
        insecure = 1;
    }

    res = build_result(ctx, &b, status, curlCode, errMsg, insecure);

    if (b.data) free(b.data);
    if (errMsg) free(errMsg);
    JS_FreeCString(ctx, url);
    if (headers) JS_FreeCString(ctx, headers);
    JS_FreeCString(ctx, body);
    return res;
}

/* ---------------- 异步任务：后台线程发请求，JS 轮询取结果 ---------------- */

/* getBinary(url, headers, timeoutMs) -> {ok, status, len, insecure, error, buf:ArrayBuffer}
 * 二进制安全出口：弹幕 seg.so(1.2MB protobuf) 等——jsapi http 实测把 body 截成 2 字节，不可用。
 * 证书错误按 postSync 同策略回退一次（结果 insecure=true）。 */
static JSValue js_get_binary(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    const char *url = NULL;
    const char *headers = NULL;
    int timeoutMs = 30000;
    int insecure = 0;
    struct resp_buf b;
    long status = 0;
    int curlCode = 0;
    char *errMsg = NULL;
    JSValue obj;

    (void)this_val;
    if (argc < 1) return JS_ThrowTypeError(ctx, "httpjson.getBinary(url, headers, timeoutMs)");
    url = JS_ToCString(ctx, argv[0]);
    if (!url) return JS_EXCEPTION;
    if (argc > 1 && !JS_IsUndefined(argv[1]) && !JS_IsNull(argv[1])) headers = JS_ToCString(ctx, argv[1]);
    if (argc > 2) JS_ToInt32(ctx, &timeoutMs, argv[2]);
    if (timeoutMs <= 0) timeoutMs = 30000;

    memset(&b, 0, sizeof(b));
    do_get(url, headers ? headers : "", (long)timeoutMs, 0, &b, &status, &curlCode, &errMsg);
    if (errMsg && is_cert_error(curlCode)) {
        if (b.data) {
            free(b.data);
            memset(&b, 0, sizeof(b));
        }
        free(errMsg);
        errMsg = NULL;
        do_get(url, headers ? headers : "", (long)timeoutMs, 1, &b, &status, &curlCode, &errMsg);
        insecure = 1;
    }

    obj = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, obj, "status", JS_NewInt32(ctx, (int)status));
    JS_SetPropertyStr(ctx, obj, "len", JS_NewInt32(ctx, (int)b.len));
    JS_SetPropertyStr(ctx, obj, "insecure", JS_NewBool(ctx, insecure));
    if (errMsg) {
        JS_SetPropertyStr(ctx, obj, "error", JS_NewString(ctx, errMsg));
        JS_SetPropertyStr(ctx, obj, "ok", JS_NewBool(ctx, 0));
    } else {
        JS_SetPropertyStr(ctx, obj, "error", JS_NULL);
        JS_SetPropertyStr(ctx, obj, "ok", JS_NewBool(ctx, status >= 200 && status < 300));
    }
    if (b.data && b.len > 0) {
        JS_SetPropertyStr(ctx, obj, "buf", JS_NewArrayBufferCopy(ctx, (const uint8_t *)b.data, b.len));
    } else {
        JS_SetPropertyStr(ctx, obj, "buf", JS_UNDEFINED);
    }
    if (b.data) free(b.data);
    if (errMsg) free(errMsg);
    JS_FreeCString(ctx, url);
    if (headers) JS_FreeCString(ctx, headers);
    return obj;
}

struct job {
    int id;
    int state;      /* 0=进行中 1=完成 */
    int cancelled;  /* 页面已销毁/丢弃 */
    int is_get;     /* 1=GET, 0=POST */
    char *url;
    char *headers;
    char *body;
    long bodyLen;
    long timeoutMs;
    int mode;
    char *result;   /* 完成后的 JSON 字符串 */
    struct job *next;
};

static struct job *g_jobs = NULL;
static pthread_mutex_t g_mu = PTHREAD_MUTEX_INITIALIZER;
static int g_next_id = 1;

static void buf_put(struct resp_buf *b, const char *s, size_t n) {
    if (b->len + n + 1 > b->cap) {
        size_t cap = b->cap ? b->cap : 256;
        while (cap < b->len + n + 1) cap *= 2;
        char *p = (char *)realloc(b->data, cap);
        if (!p) return;
        b->data = p;
        b->cap = cap;
    }
    memcpy(b->data + b->len, s, n);
    b->len += n;
    b->data[b->len] = '\0';
}

static void buf_putc2(struct resp_buf *b, char ch) {
    buf_put(b, &ch, 1);
}

static void buf_put_int(struct resp_buf *b, long v) {
    char tmp[32];
    snprintf(tmp, sizeof(tmp), "%ld", v);
    buf_put(b, tmp, strlen(tmp));
}

/* 追加一个 JSON 字符串字面量（含转义） */
static void buf_put_json_string(struct resp_buf *b, const char *s, size_t n) {
    size_t i;
    buf_putc2(b, '"');
    for (i = 0; i < n; i++) {
        unsigned char ch = (unsigned char)s[i];
        switch (ch) {
            case '"': buf_put(b, "\\\"", 2); break;
            case '\\': buf_put(b, "\\\\", 2); break;
            case '\n': buf_put(b, "\\n", 2); break;
            case '\r': buf_put(b, "\\r", 2); break;
            case '\t': buf_put(b, "\\t", 2); break;
            default:
                if (ch < 0x20) {
                    char tmp[8];
                    snprintf(tmp, sizeof(tmp), "\\u%04x", ch);
                    buf_put(b, tmp, strlen(tmp));
                } else {
                    buf_putc2(b, (char)ch);
                }
        }
    }
    buf_putc2(b, '"');
}

static char *marshal_result(long status, int curlCode, const char *errMsg, struct resp_buf *b, int insecure) {
    struct resp_buf out;
    memset(&out, 0, sizeof(out));
    buf_put(&out, "{\"status\":", 10);
    buf_put_int(&out, status);
    buf_put(&out, ",\"curlCode\":", 12);
    buf_put_int(&out, curlCode);
    buf_put(&out, ",\"insecure\":", 12);
    buf_put_int(&out, insecure ? 1 : 0);
    buf_put(&out, ",\"error\":", 9);
    if (errMsg) buf_put_json_string(&out, errMsg, strlen(errMsg));
    else buf_put(&out, "null", 4);
    buf_put(&out, ",\"body\":", 8);
    buf_put_json_string(&out, b->data ? b->data : "", b->len);
    buf_putc2(&out, '}');
    return out.data;
}

static char *marshal_probe_result(long status, int curlCode, const char *errMsg, struct resp_buf *b, int insecure) {
    static const char hex[] = "0123456789abcdef";
    struct resp_buf out;
    size_t n = 0;
    size_t i = 0;
    memset(&out, 0, sizeof(out));
    buf_put(&out, "{\"status\":", 10);
    buf_put_int(&out, status);
    buf_put(&out, ",\"curlCode\":", 12);
    buf_put_int(&out, curlCode);
    buf_put(&out, ",\"insecure\":", 12);
    buf_put_int(&out, insecure ? 1 : 0);
    buf_put(&out, ",\"error\":", 9);
    if (errMsg) buf_put_json_string(&out, errMsg, strlen(errMsg));
    else buf_put(&out, "null", 4);
    buf_put(&out, ",\"len\":", 7);
    buf_put_int(&out, (long)(b ? b->len : 0));
    buf_put(&out, ",\"headHex\":\"", 12);
    if (b && b->data && b->len > 0) {
        n = b->len < 512 ? b->len : 512;
        for (i = 0; i < n; i++) {
            unsigned char ch = (unsigned char)b->data[i];
            char pair[2];
            pair[0] = hex[(ch >> 4) & 0x0f];
            pair[1] = hex[ch & 0x0f];
            buf_put(&out, pair, 2);
        }
    }
    buf_put(&out, "\"}", 2);
    return out.data;
}

static void *job_thread(void *arg) {
    struct job *j = (struct job *)arg;
    struct resp_buf b;
    long status = 0;
    int code = 0;
    char *err = NULL;
    int insecure = (j->mode == 1);
    char *res = NULL;

    memset(&b, 0, sizeof(b));
    if (j->is_get) {
        do_get(j->url, j->headers, j->timeoutMs, insecure, &b, &status, &code, &err);
        if (err && j->mode == 0 && is_cert_error(code)) {
            if (b.data) {
                free(b.data);
                memset(&b, 0, sizeof(b));
            }
            free(err);
            err = NULL;
            do_get(j->url, j->headers, j->timeoutMs, 1, &b, &status, &code, &err);
            insecure = 1;
        }
    } else {
        do_post(j->url, j->headers, j->body, j->bodyLen, j->timeoutMs, insecure, &b, &status, &code, &err);
        if (err && j->mode == 0 && is_cert_error(code)) {
            /* 设备无 CA 库：按运行时同样方式重试一次（结果标记 insecure） */
            if (b.data) {
                free(b.data);
                memset(&b, 0, sizeof(b));
            }
            free(err);
            err = NULL;
            do_post(j->url, j->headers, j->body, j->bodyLen, j->timeoutMs, 1, &b, &status, &code, &err);
            insecure = 1;
        }
    }
    res = (j->is_get == 2)
        ? marshal_probe_result(status, code, err, &b, insecure)
        : marshal_result(status, code, err, &b, insecure);
    if (b.data) free(b.data);
    if (err) free(err);

    pthread_mutex_lock(&g_mu);
    j->result = res;
    j->state = 1;
    if (j->cancelled) {
        /* 已被取消：直接回收，不留在队列里 */
        struct job **pp = &g_jobs;
        while (*pp && *pp != j) pp = &(*pp)->next;
        if (*pp == j) *pp = j->next;
        free(j->url);
        free(j->headers);
        free(j->body);
        free(j->result);
        free(j);
    }
    pthread_mutex_unlock(&g_mu);
    return NULL;
}

/* startPost(url, headers, body, timeoutMs) -> 任务 id（0 表示失败） */
static JSValue js_start_post(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    const char *url = NULL;
    const char *headers = NULL;
    const char *body = NULL;
    size_t bodyLen = 0;
    int timeoutMs = 60000;
    struct job *j = NULL;
    pthread_t th;

    (void)this_val;
    if (argc < 3) return JS_ThrowTypeError(ctx, "startPost(url, headers, body, timeoutMs)");
    url = JS_ToCString(ctx, argv[0]);
    if (!url) return JS_EXCEPTION;
    if (!JS_IsUndefined(argv[1]) && !JS_IsNull(argv[1])) headers = JS_ToCString(ctx, argv[1]);
    body = JS_ToCStringLen(ctx, &bodyLen, argv[2]);
    if (!body) {
        JS_FreeCString(ctx, url);
        if (headers) JS_FreeCString(ctx, headers);
        return JS_EXCEPTION;
    }
    if (argc > 3) JS_ToInt32(ctx, &timeoutMs, argv[3]);
    if (timeoutMs <= 0) timeoutMs = 60000;

    j = (struct job *)calloc(1, sizeof(struct job));
    if (!j) {
        JS_FreeCString(ctx, url);
        if (headers) JS_FreeCString(ctx, headers);
        JS_FreeCString(ctx, body);
        return JS_ThrowInternalError(ctx, "httpjson: out of memory");
    }
    j->url = dup_str(url);
    j->headers = dup_str(headers ? headers : "");
    j->body = (char *)malloc(bodyLen + 1);
    if (j->body) {
        memcpy(j->body, body, bodyLen);
        j->body[bodyLen] = '\0';
    }
    j->bodyLen = (long)bodyLen;
    j->timeoutMs = (long)timeoutMs;
    j->mode = 0;
    j->state = 0;
    j->is_get = 0;
    JS_FreeCString(ctx, url);
    if (headers) JS_FreeCString(ctx, headers);
    JS_FreeCString(ctx, body);
    if (!j->url || !j->headers || !j->body) {
        free(j->url);
        free(j->headers);
        free(j->body);
        free(j);
        return JS_ThrowInternalError(ctx, "httpjson: out of memory");
    }

    pthread_mutex_lock(&g_mu);
    j->id = g_next_id++;
    j->next = g_jobs;
    g_jobs = j;
    pthread_mutex_unlock(&g_mu);

    if (pthread_create(&th, NULL, job_thread, j) != 0) {
        struct job **pp;
        pthread_mutex_lock(&g_mu);
        pp = &g_jobs;
        while (*pp && *pp != j) pp = &(*pp)->next;
        if (*pp == j) *pp = j->next;
        pthread_mutex_unlock(&g_mu);
        free(j->url);
        free(j->headers);
        free(j->body);
        free(j);
        return JS_ThrowInternalError(ctx, "httpjson: pthread_create failed");
    }
    pthread_detach(th);
    return JS_NewInt32(ctx, j->id);
}

/* startGet(url, headers, timeoutMs) -> 任务 id（0 表示失败），后台 pthread 执行 GET */
static JSValue start_get_job(JSContext *ctx, int argc, JSValueConst *argv, int isGetKind, const char *sigName) {
    const char *url = NULL;
    const char *headers = NULL;
    int timeoutMs = 15000;
    struct job *j = NULL;
    pthread_t th;

    if (argc < 1) return JS_ThrowTypeError(ctx, "%s", sigName);
    url = JS_ToCString(ctx, argv[0]);
    if (!url) return JS_EXCEPTION;
    if (argc > 1 && !JS_IsUndefined(argv[1]) && !JS_IsNull(argv[1])) headers = JS_ToCString(ctx, argv[1]);
    if (argc > 2) JS_ToInt32(ctx, &timeoutMs, argv[2]);
    if (timeoutMs <= 0) timeoutMs = 15000;

    j = (struct job *)calloc(1, sizeof(struct job));
    if (!j) {
        JS_FreeCString(ctx, url);
        if (headers) JS_FreeCString(ctx, headers);
        return JS_ThrowInternalError(ctx, "httpjson: out of memory");
    }
    j->url = dup_str(url);
    j->headers = dup_str(headers ? headers : "");
    j->body = dup_str("");
    j->bodyLen = 0;
    j->timeoutMs = (long)timeoutMs;
    j->mode = 0;
    j->state = 0;
    j->is_get = isGetKind;
    JS_FreeCString(ctx, url);
    if (headers) JS_FreeCString(ctx, headers);
    if (!j->url || !j->headers || !j->body) {
        free(j->url);
        free(j->headers);
        free(j->body);
        free(j);
        return JS_ThrowInternalError(ctx, "httpjson: out of memory");
    }

    pthread_mutex_lock(&g_mu);
    j->id = g_next_id++;
    j->next = g_jobs;
    g_jobs = j;
    pthread_mutex_unlock(&g_mu);

    if (pthread_create(&th, NULL, job_thread, j) != 0) {
        struct job **pp;
        pthread_mutex_lock(&g_mu);
        pp = &g_jobs;
        while (*pp && *pp != j) pp = &(*pp)->next;
        if (*pp == j) *pp = j->next;
        pthread_mutex_unlock(&g_mu);
        free(j->url);
        free(j->headers);
        free(j->body);
        free(j);
        return JS_ThrowInternalError(ctx, "httpjson: pthread_create failed");
    }
    pthread_detach(th);
    return JS_NewInt32(ctx, j->id);
}

static JSValue js_start_get(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    (void)this_val;
    return start_get_job(ctx, argc, argv, 1, "startGet(url, headers, timeoutMs)");
}

static JSValue js_start_probe(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    (void)this_val;
    return start_get_job(ctx, argc, argv, 2, "startProbe(url, headers, timeoutMs)");
}

/* takeResult(id) -> 结果 JSON 字符串；未完成返回 null */
static JSValue js_take_result(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    int id = 0;
    struct job *j = NULL;
    struct job **pp = NULL;
    JSValue res;

    (void)this_val;
    if (argc < 1) return JS_NULL;
    JS_ToInt32(ctx, &id, argv[0]);
    if (id <= 0) return JS_NULL;

    pthread_mutex_lock(&g_mu);
    pp = &g_jobs;
    while (*pp && (*pp)->id != id) pp = &(*pp)->next;
    j = *pp;
    if (!j || j->state != 1) {
        pthread_mutex_unlock(&g_mu);
        return JS_NULL;
    }
    *pp = j->next;
    pthread_mutex_unlock(&g_mu);

    res = JS_NewString(ctx, j->result ? j->result : "{}");
    free(j->url);
    free(j->headers);
    free(j->body);
    free(j->result);
    free(j);
    return res;
}

/* cancelAll()：页面销毁时调用；进行中的任务标记取消，完成后自行回收 */
static JSValue js_cancel_all(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    struct job **pp = NULL;
    (void)this_val;
    (void)argc;
    (void)argv;
    pthread_mutex_lock(&g_mu);
    pp = &g_jobs;
    while (*pp) {
        struct job *j = *pp;
        if (j->state == 1) {
            *pp = j->next;
            free(j->url);
            free(j->headers);
            free(j->body);
            free(j->result);
            free(j);
        } else {
            j->cancelled = 1;
            pp = &j->next;
        }
    }
    pthread_mutex_unlock(&g_mu);
    return JS_UNDEFINED;
}

/* ---------------- A2DP 蓝牙耳机探测（无阻塞：前置短路 + posix_spawn 硬超时 + 2s TTL 缓存） ---------------- */
#define BT_APLAY_PATH "/usr/bin/bluealsa-aplay"
#define BTCTL_PATH "/usr/bin/bluetoothctl"
#define BT_MAX_DEVS 8
#define BT_CMD_TIMEOUT_MS 350
#define BT_TOTAL_BUDGET_MS 480

extern char **environ;
static char *g_bt_min_env[] = {
    (char *)"PATH=/usr/bin:/bin:/sbin:/usr/sbin",
    (char *)"LD_LIBRARY_PATH=/usr/lib:/lib",
    (char *)"HOME=/tmp",
    NULL
};

static int64_t bt_now_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (int64_t)ts.tv_sec * 1000LL + (int64_t)(ts.tv_nsec / 1000000LL);
}

static void bt_sleep_ms(int ms) {
    struct timespec ts;
    if (ms <= 0) return;
    ts.tv_sec = ms / 1000;
    ts.tv_nsec = (long)(ms % 1000) * 1000000L;
    nanosleep(&ts, NULL);
}

static int bt_proc_running(const char *name) {
    DIR *dir;
    struct dirent *ent;
    if (!name || !name[0]) return 0;
    dir = opendir("/proc");
    if (!dir) return 0;
    while ((ent = readdir(dir)) != NULL) {
        char path[64];
        char comm[64];
        int fd;
        ssize_t n;
        if (ent->d_name[0] < '0' || ent->d_name[0] > '9') continue;
        snprintf(path, sizeof(path), "/proc/%s/comm", ent->d_name);
        fd = open(path, O_RDONLY | O_CLOEXEC);
        if (fd < 0) continue;
        n = read(fd, comm, sizeof(comm) - 1);
        close(fd);
        if (n <= 0) continue;
        comm[n] = '\0';
        while (n > 0 && (comm[n - 1] == '\n' || comm[n - 1] == '\r')) comm[--n] = '\0';
        if (strcmp(comm, name) == 0) {
            closedir(dir);
            return 1;
        }
    }
    closedir(dir);
    return 0;
}

static int bt_has_hci_adapter(void) {
    DIR *dir = opendir("/sys/class/bluetooth");
    struct dirent *ent;
    int found = 0;
    if (!dir) return 0;
    while ((ent = readdir(dir)) != NULL) {
        if (strncmp(ent->d_name, "hci", 3) == 0 && ent->d_name[3] >= '0' && ent->d_name[3] <= '9') {
            found = 1;
            break;
        }
    }
    closedir(dir);
    return found;
}

static int bt_subsystem_ready(void) {
    if (!bt_has_hci_adapter()) return 0;
    if (access("/var/run/dbus/system_bus_socket", F_OK) != 0 &&
        access("/run/dbus/system_bus_socket", F_OK) != 0) {
        return 0;
    }
    if (!bt_proc_running("bluetoothd")) return 0;
    return 1;
}

static int bt_remaining_ms(int64_t deadline) {
    int64_t rem = deadline - bt_now_ms();
    if (rem <= 0) return 0;
    return (rem > BT_CMD_TIMEOUT_MS) ? BT_CMD_TIMEOUT_MS : (int)rem;
}

/* 使用 posix_spawn + 非阻塞管道 + 硬超时 + SIGKILL 执行外部命令，绝不改写 SIGCHLD。 */
static int bt_run_cmd(char *const argv[], char *out, int out_cap, int timeout_ms) {
    int pipefd[2] = {-1, -1};
    posix_spawn_file_actions_t fa;
    pid_t pid = -1;
    int rc;
    int64_t t0;
    int64_t deadline;
    char **envp;
    int total = 0;
    int timed_out = 0;

    if (!argv || !argv[0]) return -1;
    if (timeout_ms <= 0) timeout_ms = BT_CMD_TIMEOUT_MS;
    t0 = bt_now_ms();
    deadline = t0 + timeout_ms;

    envp = environ;
    if (!envp || !envp[0] || !strchr(envp[0], '=')) {
        envp = g_bt_min_env;
    }

    if (out && out_cap > 0) {
        out[0] = '\0';
        if (pipe(pipefd) != 0) {
            out = NULL;
            out_cap = 0;
        }
    }

    if (posix_spawn_file_actions_init(&fa) != 0) {
        if (pipefd[0] >= 0) close(pipefd[0]);
        if (pipefd[1] >= 0) close(pipefd[1]);
        return -1;
    }
    if (out && out_cap > 0) {
        posix_spawn_file_actions_adddup2(&fa, pipefd[1], STDOUT_FILENO);
        posix_spawn_file_actions_adddup2(&fa, pipefd[1], STDERR_FILENO);
        posix_spawn_file_actions_addclose(&fa, pipefd[0]);
        posix_spawn_file_actions_addclose(&fa, pipefd[1]);
    } else {
        posix_spawn_file_actions_addopen(&fa, STDOUT_FILENO, "/dev/null", O_WRONLY, 0);
        posix_spawn_file_actions_addopen(&fa, STDERR_FILENO, "/dev/null", O_WRONLY, 0);
        posix_spawn_file_actions_addopen(&fa, STDIN_FILENO, "/dev/null", O_RDONLY, 0);
    }

    rc = posix_spawn(&pid, argv[0], &fa, NULL, argv, envp);
    posix_spawn_file_actions_destroy(&fa);
    if (rc != 0) {
        if (pipefd[0] >= 0) close(pipefd[0]);
        if (pipefd[1] >= 0) close(pipefd[1]);
        return -1;
    }
    if (pipefd[1] >= 0) close(pipefd[1]);

    if (out && out_cap > 0) {
        int fl = fcntl(pipefd[0], F_GETFL, 0);
        if (fl >= 0) fcntl(pipefd[0], F_SETFL, fl | O_NONBLOCK);
        for (;;) {
            char tmp[256];
            ssize_t n = read(pipefd[0], tmp, sizeof(tmp));
            if (n > 0) {
                if (total < out_cap - 1) {
                    int cp = (int)n;
                    if (total + cp > out_cap - 1) cp = out_cap - 1 - total;
                    memcpy(out + total, tmp, (size_t)cp);
                    total += cp;
                }
                continue;
            }
            if (n == 0) break;
            if (errno == EAGAIN || errno == EWOULDBLOCK) {
                if (bt_now_ms() >= deadline) {
                    timed_out = 1;
                    break;
                }
                bt_sleep_ms(2);
                continue;
            }
            break;
        }
        out[total] = '\0';
        close(pipefd[0]);
    }

    if (timed_out) {
        kill(pid, SIGKILL);
        waitpid(pid, NULL, WNOHANG);
        return -1;
    }

    for (;;) {
        int status = 0;
        pid_t w = waitpid(pid, &status, WNOHANG);
        if (w == pid) {
            return WIFEXITED(status) ? WEXITSTATUS(status) : 0;
        }
        if (w < 0) {
            if (errno == EINTR) continue;
            if (errno == ECHILD) return 0; /* 宿主 SIGCHLD=SIG_IGN 已自动回收 */
            return -1;
        }
        if (bt_now_ms() >= deadline) {
            kill(pid, SIGKILL);
            waitpid(pid, NULL, WNOHANG);
            return -1;
        }
        bt_sleep_ms(2);
    }
}

static int bt_dev_is_connected_sink(const char *mac, int64_t deadline) {
    char buf[4096];
    char *argv[4];
    int timeout_ms;
    int connected = 0;
    int sink = 0;
    if (!mac || !mac[0]) return 0;
    timeout_ms = bt_remaining_ms(deadline);
    if (timeout_ms < 50) return 0;
    argv[0] = (char *)BTCTL_PATH;
    argv[1] = (char *)"info";
    argv[2] = (char *)mac;
    argv[3] = NULL;
    buf[0] = '\0';
    if (bt_run_cmd(argv, buf, (int)sizeof(buf), timeout_ms) < 0) return 0;
    if (strstr(buf, "Connected: yes")) connected = 1;
    if (strstr(buf, "Audio Sink")) sink = 1;
    return (connected && sink) ? 1 : 0;
}

static int detect_bt_pcm_bluez(char *out, int n, int64_t deadline) {
    char macs[BT_MAX_DEVS][24];
    int n_mac = 0;
    int i;
    char buf[4096];
    char *line;
    char *saveptr = NULL;
    char *argv[3];
    int timeout_ms;

    timeout_ms = bt_remaining_ms(deadline);
    if (timeout_ms < 50) return -1;
    argv[0] = (char *)BTCTL_PATH;
    argv[1] = (char *)"devices";
    argv[2] = NULL;
    buf[0] = '\0';
    if (bt_run_cmd(argv, buf, (int)sizeof(buf), timeout_ms) < 0) return -1;

    for (line = strtok_r(buf, "\r\n", &saveptr);
         line != NULL && n_mac < BT_MAX_DEVS;
         line = strtok_r(NULL, "\r\n", &saveptr)) {
        char mac[24];
        if (strncmp(line, "Device ", 7) != 0) continue;
        if (sscanf(line + 7, "%23s", mac) != 1) continue;
        if (strlen(mac) != 17 || mac[2] != ':' || mac[5] != ':') continue;
        snprintf(macs[n_mac], sizeof(macs[n_mac]), "%s", mac);
        n_mac++;
    }

    for (i = 0; i < n_mac; i++) {
        if (bt_remaining_ms(deadline) < 50) break;
        if (!bt_dev_is_connected_sink(macs[i], deadline)) continue;
        snprintf(out, (size_t)n, "bluealsa:DEV=%s,PROFILE=a2dp", macs[i]);
        return 0;
    }
    return -1;
}

static int detect_bt_pcm(char *out, int n) {
    char buf[4096];
    char *line;
    char *saveptr = NULL;
    char *argv[3];
    int64_t deadline;
    int timeout_ms;

    if (!out || n <= 0) return -1;
    out[0] = '\0';
    if (!bt_subsystem_ready()) return -1;

    deadline = bt_now_ms() + BT_TOTAL_BUDGET_MS;
    timeout_ms = bt_remaining_ms(deadline);
    if (timeout_ms >= 50 && access(BT_APLAY_PATH, X_OK) == 0) {
        argv[0] = (char *)BT_APLAY_PATH;
        argv[1] = (char *)"-L";
        argv[2] = NULL;
        buf[0] = '\0';
        if (bt_run_cmd(argv, buf, (int)sizeof(buf), timeout_ms) >= 0) {
            for (line = strtok_r(buf, "\r\n", &saveptr);
                 line != NULL;
                 line = strtok_r(NULL, "\r\n", &saveptr)) {
                char *p = strstr(line, "bluealsa:");
                if (!p) continue;
                char *end = p;
                char cand[256];
                size_t len;
                while (*end && *end != ' ' && *end != '\n' && *end != '\r' && *end != '\t') end++;
                len = (size_t)(end - p);
                if (len == 0 || len >= sizeof(cand) || (int)len >= n) continue;
                memcpy(cand, p, len);
                cand[len] = '\0';
                if (!strstr(cand, "PROFILE=a2dp") && !strstr(cand, "PROFILE=A2DP")) continue;
                memcpy(out, cand, len + 1);
                return 0;
            }
        }
    }
    if (access(BTCTL_PATH, X_OK) == 0 && detect_bt_pcm_bluez(out, n, deadline) == 0) {
        return 0;
    }
    return -1;
}

/* btStatus() —— 检测当前是否连接 A2DP 蓝牙耳机（2s TTL 缓存），返回 { ok:true, connected, pcm, mac }。 */
static JSValue js_bt_status(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    static int64_t s_last_ms = 0;
    static int s_cached_ok = 0;
    static char s_cached_pcm[128] = {0};
    static char s_cached_mac[32] = {0};
    int64_t now = bt_now_ms();
    JSValue res;
    (void)this_val;
    (void)argc;
    (void)argv;

    if (s_last_ms == 0 || (now - s_last_ms) >= 2000) {
        char pcm[128];
        char mac[32];
        int ok;
        pcm[0] = '\0';
        mac[0] = '\0';
        ok = (detect_bt_pcm(pcm, (int)sizeof(pcm)) == 0 && pcm[0] != '\0');
        if (ok) {
            const char *dev = strstr(pcm, "DEV=");
            if (dev) {
                const char *s = dev + 4;
                int k = 0;
                while (s[k] && s[k] != ',' && s[k] != ' ' && k < (int)sizeof(mac) - 1) {
                    mac[k] = s[k];
                    k++;
                }
                mac[k] = '\0';
            }
        }
        s_cached_ok = (ok && mac[0] != '\0') ? 1 : 0;
        snprintf(s_cached_pcm, sizeof(s_cached_pcm), "%s", pcm);
        snprintf(s_cached_mac, sizeof(s_cached_mac), "%s", mac);
        s_last_ms = now;
    }
    res = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, res, "ok", JS_NewBool(ctx, 1));
    JS_SetPropertyStr(ctx, res, "connected", JS_NewBool(ctx, s_cached_ok));
    JS_SetPropertyStr(ctx, res, "pcm", JS_NewString(ctx, s_cached_pcm));
    JS_SetPropertyStr(ctx, res, "mac", JS_NewString(ctx, s_cached_mac));
    return res;
}

/* ---------------- 原生后台视频下载与本地缓存文件管理 ---------------- */
#define DL_STATE_RUNNING 0
#define DL_STATE_DONE 1
#define DL_STATE_ERROR 2
#define DL_STATE_CANCELLED 3

struct dl_job {
    int id;
    int is_seg;
    char *url;       /* 单文件 URL 或换行分隔的分片 URL 列表 */
    char *headers;
    char *dest;
    char *tmp_dest;
    int state;
    int cancelled;
    long long bytes_done;
    long long bytes_total;
    int seg_done;
    int seg_total;
    long long start_ms;
    long speed_kbps;
    char error[128];
    struct dl_job *next;
};

static pthread_mutex_t g_dl_mu = PTHREAD_MUTEX_INITIALIZER;
static struct dl_job *g_dl_jobs = NULL;
static int g_dl_next_id = 1;

static long long now_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (long long)ts.tv_sec * 1000LL + (long long)(ts.tv_nsec / 1000000LL);
}

static int mkdir_p(const char *path) {
    char buf[512];
    size_t len;
    char *p;
    if (!path || !path[0]) return -1;
    len = strlen(path);
    if (len >= sizeof(buf)) return -1;
    memcpy(buf, path, len + 1);
    while (len > 1 && buf[len - 1] == '/') buf[--len] = '\0';
    for (p = buf + 1; *p; p++) {
        if (*p == '/') {
            *p = '\0';
            if (mkdir(buf, 0755) != 0 && errno != EEXIST) return -1;
            *p = '/';
        }
    }
    if (mkdir(buf, 0755) != 0 && errno != EEXIST) return -1;
    return 0;
}

static JSValue js_ensure_dir(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    const char *p;
    int rc;
    (void)this_val;
    if (argc < 1) return JS_NewBool(ctx, 0);
    p = JS_ToCString(ctx, argv[0]);
    if (!p) return JS_NewBool(ctx, 0);
    rc = mkdir_p(p);
    JS_FreeCString(ctx, p);
    return JS_NewBool(ctx, rc == 0);
}

static JSValue js_list_dir(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    const char *p;
    DIR *dir;
    struct dirent *ent;
    JSValue arr = JS_NewArray(ctx);
    uint32_t idx = 0;
    (void)this_val;
    if (argc < 1) return arr;
    p = JS_ToCString(ctx, argv[0]);
    if (!p) return arr;
    dir = opendir(p);
    JS_FreeCString(ctx, p);
    if (!dir) return arr;
    while ((ent = readdir(dir)) != NULL) {
        if (strcmp(ent->d_name, ".") == 0 || strcmp(ent->d_name, "..") == 0) continue;
        JS_SetPropertyUint32(ctx, arr, idx++, JS_NewString(ctx, ent->d_name));
    }
    closedir(dir);
    return arr;
}

static JSValue js_file_info(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    const char *p;
    struct stat st;
    JSValue res = JS_NewObject(ctx);
    (void)this_val;
    if (argc < 1) {
        JS_SetPropertyStr(ctx, res, "exists", JS_NewBool(ctx, 0));
        JS_SetPropertyStr(ctx, res, "size", JS_NewInt64(ctx, 0));
        return res;
    }
    p = JS_ToCString(ctx, argv[0]);
    if (!p) {
        JS_SetPropertyStr(ctx, res, "exists", JS_NewBool(ctx, 0));
        JS_SetPropertyStr(ctx, res, "size", JS_NewInt64(ctx, 0));
        return res;
    }
    if (stat(p, &st) == 0 && S_ISREG(st.st_mode)) {
        JS_SetPropertyStr(ctx, res, "exists", JS_NewBool(ctx, 1));
        JS_SetPropertyStr(ctx, res, "size", JS_NewInt64(ctx, (int64_t)st.st_size));
    } else {
        JS_SetPropertyStr(ctx, res, "exists", JS_NewBool(ctx, 0));
        JS_SetPropertyStr(ctx, res, "size", JS_NewInt64(ctx, 0));
    }
    JS_FreeCString(ctx, p);
    return res;
}

static JSValue js_remove_file(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    const char *p;
    char tmp[520];
    int ok = 0;
    (void)this_val;
    if (argc < 1) return JS_NewBool(ctx, 0);
    p = JS_ToCString(ctx, argv[0]);
    if (!p) return JS_NewBool(ctx, 0);
    if (unlink(p) == 0 || errno == ENOENT) ok = 1;
    snprintf(tmp, sizeof(tmp), "%s.tmp", p);
    unlink(tmp);
    JS_FreeCString(ctx, p);
    return JS_NewBool(ctx, ok);
}

struct dl_write_ctx {
    FILE *fp;
    struct dl_job *job;
    long long base_bytes;
};

static size_t dl_write_cb(char *ptr, size_t size, size_t nmemb, void *userdata) {
    struct dl_write_ctx *wc = (struct dl_write_ctx *)userdata;
    size_t n = size * nmemb;
    size_t w;
    int cancelled = 0;
    pthread_mutex_lock(&g_dl_mu);
    cancelled = wc->job->cancelled;
    pthread_mutex_unlock(&g_dl_mu);
    if (cancelled) return 0;
    w = fwrite(ptr, 1, n, wc->fp);
    if (w > 0) {
        long long elapsed;
        pthread_mutex_lock(&g_dl_mu);
        wc->job->bytes_done += (long long)w;
        elapsed = now_ms() - wc->job->start_ms;
        if (elapsed > 100) {
            wc->job->speed_kbps = (long)((wc->job->bytes_done / 1024.0) / (elapsed / 1000.0));
        }
        pthread_mutex_unlock(&g_dl_mu);
    }
    return w;
}

static int dl_xfer_cb(void *clientp, long long dltotal, long long dlnow, long long ultotal, long long ulnow) {
    struct dl_job *j = (struct dl_job *)clientp;
    int cancelled = 0;
    (void)dlnow; (void)ultotal; (void)ulnow;
    pthread_mutex_lock(&g_dl_mu);
    if (!j->is_seg && dltotal > 0) j->bytes_total = dltotal;
    cancelled = j->cancelled;
    pthread_mutex_unlock(&g_dl_mu);
    return cancelled ? 1 : 0;
}

static CURL_slist *build_hdr_list(const char *headersText) {
    CURL_slist *list = NULL;
    if (headersText && headersText[0]) {
        char *copy = dup_str(headersText);
        if (copy) {
            char *save = NULL;
            char *line = strtok_r(copy, "\n", &save);
            while (line) {
                size_t l = strlen(line);
                while (l && (line[l - 1] == '\r' || line[l - 1] == ' ')) line[--l] = '\0';
                if (l) list = curl_slist_append(list, line);
                line = strtok_r(NULL, "\n", &save);
            }
            free(copy);
        }
    }
    return list;
}

static int dl_fetch_to_fp(const char *url, const char *headersText, FILE *fp, struct dl_job *j,
                          long timeoutMs, long long resumeOffset) {
    CURL *h = curl_easy_init();
    CURL_slist *list = NULL;
    struct dl_write_ctx wc;
    int code;
    long status = 0;
    if (!h) {
        snprintf(j->error, sizeof(j->error), "curl init failed");
        return -1;
    }
    list = build_hdr_list(headersText);
    if (resumeOffset > 0) {
        char rng[96];
        snprintf(rng, sizeof(rng), "Range: bytes=%lld-", resumeOffset);
        list = curl_slist_append(list, rng);
    }
    wc.fp = fp;
    wc.job = j;
    wc.base_bytes = j->bytes_done;

    curl_easy_setopt(h, CURLOPT_URL, url);
    if (list) curl_easy_setopt(h, CURLOPT_HTTPHEADER, list);
    curl_easy_setopt(h, CURLOPT_WRITEFUNCTION, dl_write_cb);
    curl_easy_setopt(h, CURLOPT_WRITEDATA, &wc);
    curl_easy_setopt(h, CURLOPT_NOPROGRESS, 0L);
    curl_easy_setopt(h, CURLOPT_XFERINFOFUNCTION, dl_xfer_cb);
    curl_easy_setopt(h, CURLOPT_XFERINFODATA, j);
    curl_easy_setopt(h, CURLOPT_TIMEOUT_MS, timeoutMs > 0 ? timeoutMs : 0L);
    curl_easy_setopt(h, CURLOPT_CONNECTTIMEOUT_MS, 10000L);
    curl_easy_setopt(h, CURLOPT_LOW_SPEED_LIMIT, 1024L); /* < 1 KB/s */
    curl_easy_setopt(h, CURLOPT_LOW_SPEED_TIME, 30L);    /* sustained 30s */
    curl_easy_setopt(h, CURLOPT_FOLLOWLOCATION, 1L);
    curl_easy_setopt(h, CURLOPT_NOSIGNAL, 1L);
    curl_easy_setopt(h, CURLOPT_IPRESOLVE, CURL_IPRESOLVE_V4);
    curl_easy_setopt(h, CURLOPT_SSLVERSION, CURL_SSLVERSION_TLSv1_2 | CURL_SSLVERSION_MAX_TLSv1_2);
    curl_easy_setopt(h, CURLOPT_SSL_VERIFYPEER, 0L);
    curl_easy_setopt(h, CURLOPT_SSL_VERIFYHOST, 0L);

    code = curl_easy_perform(h);
    curl_easy_getinfo(h, CURLINFO_RESPONSE_CODE, &status);
    if (list) curl_slist_free_all(list);
    curl_easy_cleanup(h);

    if (j->cancelled) return -2;
    if (code != 0) {
        snprintf(j->error, sizeof(j->error), "curl %d", code);
        return -1;
    }
    if (status < 200 || status >= 400) {
        snprintf(j->error, sizeof(j->error), "HTTP %ld", status);
        return -1;
    }
    /* 若发起了 Range 断点续传但服务端忽略并返回 200，说明服务端不支持续传且重写了全文 */
    if (resumeOffset > 0 && status == 200) {
        snprintf(j->error, sizeof(j->error), "range ignored (HTTP 200)");
        return -3;
    }
    return 0;
}

static int ends_with_ci(const char *s, const char *suf) {
    size_t sl, fl;
    if (!s || !suf) return 0;
    sl = strlen(s);
    fl = strlen(suf);
    if (sl < fl) return 0;
    return strcasecmp(s + sl - fl, suf) == 0;
}

static int run_ffmpeg_remux(const char *src_path, const char *dst_path, int mode,
                            char *err_buf, size_t err_cap) {
    int err_pipe[2] = { -1, -1 };
    pid_t pid;
    int status = 0;
    char tail[256];
    size_t tail_len = 0;

    if (err_buf && err_cap > 0) err_buf[0] = '\0';
    if (pipe(err_pipe) != 0) {
        err_pipe[0] = -1;
        err_pipe[1] = -1;
    }
    pid = fork();
    if (pid < 0) {
        if (err_pipe[0] >= 0) close(err_pipe[0]);
        if (err_pipe[1] >= 0) close(err_pipe[1]);
        return -1;
    }
    if (pid == 0) {
        int devnull = open("/dev/null", O_RDWR);
        if (err_pipe[0] >= 0) close(err_pipe[0]);
        if (devnull >= 0) {
            dup2(devnull, STDIN_FILENO);
            dup2(devnull, STDOUT_FILENO);
            if (err_pipe[1] < 0) dup2(devnull, STDERR_FILENO);
            if (devnull > 2) close(devnull);
        }
        if (err_pipe[1] >= 0) {
            dup2(err_pipe[1], STDERR_FILENO);
            if (err_pipe[1] > 2) close(err_pipe[1]);
        }
        if (mode == 0) {
            char *const argv[] = {
                "ffmpeg", "-v", "error", "-y",
                "-fflags", "+genpts+igndts", "-err_detect", "ignore_err",
                "-i", (char *)src_path,
                "-c", "copy", "-bsf:a", "aac_adtstoasc",
                "-movflags", "+faststart",
                "-f", "mp4", (char *)dst_path, NULL
            };
            execvp("/bin/ffmpeg", argv);
            execvp("ffmpeg", argv);
        } else if (mode == 1) {
            char *const argv[] = {
                "ffmpeg", "-v", "error", "-y",
                "-fflags", "+genpts+igndts", "-err_detect", "ignore_err",
                "-i", (char *)src_path,
                "-c", "copy",
                "-movflags", "+faststart",
                "-f", "mp4", (char *)dst_path, NULL
            };
            execvp("/bin/ffmpeg", argv);
            execvp("ffmpeg", argv);
        } else {
            char *const argv[] = {
                "ffmpeg", "-v", "error", "-y",
                "-fflags", "+genpts+igndts", "-err_detect", "ignore_err",
                "-i", (char *)src_path,
                "-c", "copy",
                "-f", "mp4", (char *)dst_path, NULL
            };
            execvp("/bin/ffmpeg", argv);
            execvp("ffmpeg", argv);
        }
        _exit(127);
    }
    if (err_pipe[1] >= 0) close(err_pipe[1]);
    if (err_pipe[0] >= 0) {
        char buf[128];
        ssize_t n;
        while ((n = read(err_pipe[0], buf, sizeof(buf))) > 0) {
            size_t k = (size_t)n;
            if (k >= sizeof(tail) - 1) {
                memcpy(tail, buf + k - (sizeof(tail) - 1), sizeof(tail) - 1);
                tail_len = sizeof(tail) - 1;
            } else {
                if (tail_len + k > sizeof(tail) - 1) {
                    size_t drop = tail_len + k - (sizeof(tail) - 1);
                    memmove(tail, tail + drop, tail_len - drop);
                    tail_len -= drop;
                }
                memcpy(tail + tail_len, buf, k);
                tail_len += k;
            }
        }
        close(err_pipe[0]);
    }
    tail[tail_len] = '\0';
    while (tail_len > 0 && (tail[tail_len - 1] == '\n' || tail[tail_len - 1] == '\r' || tail[tail_len - 1] == ' ')) {
        tail[--tail_len] = '\0';
    }
    if (err_buf && err_cap > 0 && tail_len > 0) {
        size_t i;
        for (i = 0; i < tail_len; i++) {
            if (tail[i] == '\n' || tail[i] == '\r') tail[i] = ' ';
        }
        snprintf(err_buf, err_cap, "%s", tail);
    }
    while (waitpid(pid, &status, 0) < 0) {
        if (errno == EINTR) continue;
        if (errno == ECHILD) {
            /* 宿主 miniapp 设置了 SIGCHLD=SIG_IGN，子进程退出即被内核自动回收。
             * 绝不修改全局 SIGCHLD，改用输出文件完整性 + ftyp 魔数 + 零 stderr 校验。 */
            struct stat src_st;
            struct stat dst_st;
            unsigned char hdr[12];
            FILE *check_fp;
            size_t got;
            if (tail_len != 0) return -1;
            if (stat(dst_path, &dst_st) != 0 || dst_st.st_size <= 0) return -1;
            if (stat(src_path, &src_st) == 0 && src_st.st_size > 1024 * 1024) {
                if (dst_st.st_size < src_st.st_size / 2) return -1;
            }
            check_fp = fopen(dst_path, "rb");
            if (!check_fp) return -1;
            got = fread(hdr, 1, sizeof(hdr), check_fp);
            fclose(check_fp);
            if (got < 8 || memcmp(hdr + 4, "ftyp", 4) != 0) return -1;
            return 0;
        }
        return -1;
    }
    return (WIFEXITED(status) && WEXITSTATUS(status) == 0) ? 0 : -1;
}

static void *dl_thread(void *arg) {
    struct dl_job *j = (struct dl_job *)arg;
    FILE *fp = NULL;
    int rc = 0;

    fp = fopen(j->tmp_dest, "wb");
    if (!fp) {
        pthread_mutex_lock(&g_dl_mu);
        j->state = DL_STATE_ERROR;
        snprintf(j->error, sizeof(j->error), "open file failed");
        pthread_mutex_unlock(&g_dl_mu);
        return NULL;
    }

    if (!j->is_seg) {
        int attempt;
        long long offset = 0;
        for (attempt = 0; attempt < 3; attempt++) {
            rc = dl_fetch_to_fp(j->url, j->headers, fp, j, 0L, offset);
            if (rc == 0 || rc == -2) break;
            if (rc == -3) {
                /* 服务端忽略 Range 返回 200，重新从头覆盖下载一次 */
                fflush(fp);
                fclose(fp);
                fp = fopen(j->tmp_dest, "wb");
                if (!fp) {
                    rc = -1;
                    snprintf(j->error, sizeof(j->error), "reopen file failed");
                    break;
                }
                pthread_mutex_lock(&g_dl_mu);
                j->bytes_done = 0;
                pthread_mutex_unlock(&g_dl_mu);
                offset = 0;
                continue;
            }
            if (!j->cancelled && attempt < 2) {
                long long cur;
                fflush(fp);
                cur = (long long)ftello(fp);
                if (cur > 0) offset = cur;
            }
        }
    } else {
        char *copy = dup_str(j->url);
        if (!copy) {
            rc = -1;
            snprintf(j->error, sizeof(j->error), "oom");
        } else {
            char *save = NULL;
            char *line = strtok_r(copy, "\n", &save);
            int idx = 0;
            while (line) {
                size_t l = strlen(line);
                while (l && (line[l - 1] == '\r' || line[l - 1] == ' ')) line[--l] = '\0';
                if (l > 0) {
                    rc = dl_fetch_to_fp(line, j->headers, fp, j, 25000L, 0);
                    if (rc != 0) {
                        /* 重试一次当前分片 */
                        if (rc == -1 && !j->cancelled) {
                            rc = dl_fetch_to_fp(line, j->headers, fp, j, 25000L, 0);
                        }
                        if (rc != 0) break;
                    }
                    idx++;
                    pthread_mutex_lock(&g_dl_mu);
                    j->seg_done = idx;
                    pthread_mutex_unlock(&g_dl_mu);
                }
                line = strtok_r(NULL, "\n", &save);
            }
            free(copy);
        }
    }

    fclose(fp);

    if (!j->cancelled && rc == 0 && j->is_seg && ends_with_ci(j->dest, ".mp4")) {
        char remux_tmp[540];
        char ff_err[256];
        struct stat st;
        int remux_ok = 0;
        int mode;
        snprintf(remux_tmp, sizeof(remux_tmp), "%s.remux.mp4", j->dest);
        ff_err[0] = '\0';
        for (mode = 0; mode < 3; mode++) {
            unlink(remux_tmp);
            if (run_ffmpeg_remux(j->tmp_dest, remux_tmp, mode, ff_err, sizeof(ff_err)) == 0 &&
                stat(remux_tmp, &st) == 0 && st.st_size > 0) {
                remux_ok = 1;
                break;
            }
        }
        if (remux_ok) {
            unlink(j->tmp_dest);
            pthread_mutex_lock(&g_dl_mu);
            if (j->cancelled) {
                unlink(remux_tmp);
                j->state = DL_STATE_CANCELLED;
            } else if (rename(remux_tmp, j->dest) == 0) {
                j->bytes_done = (long long)st.st_size;
                j->bytes_total = (long long)st.st_size;
                j->state = DL_STATE_DONE;
            } else {
                unlink(remux_tmp);
                j->state = DL_STATE_ERROR;
                snprintf(j->error, sizeof(j->error), "rename failed");
            }
            pthread_mutex_unlock(&g_dl_mu);
            return NULL;
        }
        unlink(remux_tmp);
        /* 兜底：三轮 MP4 转封装均失败时，保留已下载完成的拼接 TS 流（内置播放器 tsdemux 可直播） */
        if (stat(j->tmp_dest, &st) == 0 && st.st_size > 0) {
            size_t dlen = strlen(j->dest);
            char ts_dest[540];
            if (dlen > 4) {
                snprintf(ts_dest, sizeof(ts_dest), "%.*s.ts", (int)(dlen - 4), j->dest);
            } else {
                snprintf(ts_dest, sizeof(ts_dest), "%s.ts", j->dest);
            }
            if (rename(j->tmp_dest, ts_dest) == 0) {
                char *new_dest = dup_str(ts_dest);
                pthread_mutex_lock(&g_dl_mu);
                if (new_dest) {
                    free(j->dest);
                    j->dest = new_dest;
                }
                j->bytes_done = (long long)st.st_size;
                j->bytes_total = (long long)st.st_size;
                j->error[0] = '\0';
                j->state = DL_STATE_DONE;
                pthread_mutex_unlock(&g_dl_mu);
                return NULL;
            }
        }
        unlink(j->tmp_dest);
        pthread_mutex_lock(&g_dl_mu);
        j->state = DL_STATE_ERROR;
        if (ff_err[0]) {
            snprintf(j->error, sizeof(j->error), "mp4 remux failed: %s", ff_err);
        } else {
            snprintf(j->error, sizeof(j->error), "mp4 remux failed");
        }
        pthread_mutex_unlock(&g_dl_mu);
        return NULL;
    }

    pthread_mutex_lock(&g_dl_mu);
    if (j->cancelled || rc == -2) {
        unlink(j->tmp_dest);
        j->state = DL_STATE_CANCELLED;
    } else if (rc == 0) {
        if (rename(j->tmp_dest, j->dest) == 0) {
            j->state = DL_STATE_DONE;
        } else {
            unlink(j->tmp_dest);
            j->state = DL_STATE_ERROR;
            snprintf(j->error, sizeof(j->error), "rename failed");
        }
    } else {
        unlink(j->tmp_dest);
        j->state = DL_STATE_ERROR;
    }
    pthread_mutex_unlock(&g_dl_mu);
    return NULL;
}

static JSValue start_dl_common(JSContext *ctx, int argc, JSValueConst *argv, int is_seg) {
    const char *u;
    const char *h;
    const char *d;
    struct dl_job *j;
    pthread_t th;
    int id;
    int seg_cnt = 0;
    size_t dlen;
    if (argc < 3) return JS_NewInt32(ctx, -1);
    u = JS_ToCString(ctx, argv[0]);
    h = JS_ToCString(ctx, argv[1]);
    d = JS_ToCString(ctx, argv[2]);
    if (!u || !d || !u[0] || !d[0]) {
        if (u) JS_FreeCString(ctx, u);
        if (h) JS_FreeCString(ctx, h);
        if (d) JS_FreeCString(ctx, d);
        return JS_NewInt32(ctx, -1);
    }
    j = (struct dl_job *)calloc(1, sizeof(struct dl_job));
    if (!j) {
        JS_FreeCString(ctx, u);
        if (h) JS_FreeCString(ctx, h);
        JS_FreeCString(ctx, d);
        return JS_NewInt32(ctx, -1);
    }
    j->is_seg = is_seg;
    j->url = dup_str(u);
    j->headers = dup_str(h ? h : "");
    j->dest = dup_str(d);
    dlen = strlen(d);
    j->tmp_dest = (char *)malloc(dlen + 8);
    if (j->tmp_dest) snprintf(j->tmp_dest, dlen + 8, "%s.tmp", d);
    j->state = DL_STATE_RUNNING;
    j->start_ms = now_ms();
    if (is_seg) {
        const char *p = u;
        while (*p) {
            while (*p == '\n' || *p == '\r') p++;
            if (!*p) break;
            seg_cnt++;
            while (*p && *p != '\n' && *p != '\r') p++;
        }
        j->seg_total = seg_cnt;
    }
    JS_FreeCString(ctx, u);
    if (h) JS_FreeCString(ctx, h);
    JS_FreeCString(ctx, d);

    if (!j->url || !j->dest || !j->tmp_dest) {
        free(j->url); free(j->headers); free(j->dest); free(j->tmp_dest); free(j);
        return JS_NewInt32(ctx, -1);
    }

    pthread_mutex_lock(&g_dl_mu);
    id = g_dl_next_id++;
    j->id = id;
    j->next = g_dl_jobs;
    g_dl_jobs = j;
    pthread_mutex_unlock(&g_dl_mu);

    if (pthread_create(&th, NULL, dl_thread, j) != 0) {
        pthread_mutex_lock(&g_dl_mu);
        g_dl_jobs = j->next;
        pthread_mutex_unlock(&g_dl_mu);
        free(j->url); free(j->headers); free(j->dest); free(j->tmp_dest); free(j);
        return JS_NewInt32(ctx, -1);
    }
    pthread_detach(th);
    return JS_NewInt32(ctx, id);
}

static JSValue js_start_download(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    (void)this_val;
    return start_dl_common(ctx, argc, argv, 0);
}

static JSValue js_start_seg_download(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    (void)this_val;
    return start_dl_common(ctx, argc, argv, 1);
}

static JSValue js_download_status(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    int32_t id = 0;
    struct dl_job **pp;
    struct dl_job *j;
    JSValue res = JS_NewObject(ctx);
    const char *stStr = "running";
    (void)this_val;
    if (argc < 1 || JS_ToInt32(ctx, &id, argv[0]) != 0) {
        JS_SetPropertyStr(ctx, res, "state", JS_NewString(ctx, "missing"));
        return res;
    }
    pthread_mutex_lock(&g_dl_mu);
    pp = &g_dl_jobs;
    while (*pp && (*pp)->id != id) pp = &(*pp)->next;
    j = *pp;
    if (!j) {
        pthread_mutex_unlock(&g_dl_mu);
        JS_SetPropertyStr(ctx, res, "state", JS_NewString(ctx, "missing"));
        return res;
    }
    if (j->state == DL_STATE_DONE) stStr = "done";
    else if (j->state == DL_STATE_ERROR) stStr = "error";
    else if (j->state == DL_STATE_CANCELLED) stStr = "cancelled";
    JS_SetPropertyStr(ctx, res, "state", JS_NewString(ctx, stStr));
    JS_SetPropertyStr(ctx, res, "bytesDone", JS_NewInt64(ctx, (int64_t)j->bytes_done));
    JS_SetPropertyStr(ctx, res, "bytesTotal", JS_NewInt64(ctx, (int64_t)j->bytes_total));
    JS_SetPropertyStr(ctx, res, "segDone", JS_NewInt32(ctx, j->seg_done));
    JS_SetPropertyStr(ctx, res, "segTotal", JS_NewInt32(ctx, j->seg_total));
    JS_SetPropertyStr(ctx, res, "speedKBps", JS_NewInt32(ctx, (int32_t)j->speed_kbps));
    JS_SetPropertyStr(ctx, res, "error", JS_NewString(ctx, j->error));
    JS_SetPropertyStr(ctx, res, "localPath", JS_NewString(ctx, j->dest ? j->dest : ""));
    if (j->state != DL_STATE_RUNNING) {
        *pp = j->next;
        pthread_mutex_unlock(&g_dl_mu);
        free(j->url); free(j->headers); free(j->dest); free(j->tmp_dest); free(j);
        return res;
    }
    pthread_mutex_unlock(&g_dl_mu);
    return res;
}

static JSValue js_cancel_download(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    int32_t id = 0;
    struct dl_job *j;
    (void)this_val;
    if (argc < 1 || JS_ToInt32(ctx, &id, argv[0]) != 0) return JS_NewBool(ctx, 0);
    pthread_mutex_lock(&g_dl_mu);
    j = g_dl_jobs;
    while (j && j->id != id) j = j->next;
    if (j) j->cancelled = 1;
    pthread_mutex_unlock(&g_dl_mu);
    return JS_NewBool(ctx, j != NULL);
}

static int httpjson_module_init(JSContext *ctx, JSModuleDef *m) {
    JSValue def = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, def, "postSync", JS_NewCFunction(ctx, js_post_sync, "postSync", 5));
    JS_SetPropertyStr(ctx, def, "startPost", JS_NewCFunction(ctx, js_start_post, "startPost", 4));
    JS_SetPropertyStr(ctx, def, "startGet", JS_NewCFunction(ctx, js_start_get, "startGet", 3));
    JS_SetPropertyStr(ctx, def, "startProbe", JS_NewCFunction(ctx, js_start_probe, "startProbe", 3));
    JS_SetPropertyStr(ctx, def, "takeResult", JS_NewCFunction(ctx, js_take_result, "takeResult", 1));
    JS_SetPropertyStr(ctx, def, "cancelAll", JS_NewCFunction(ctx, js_cancel_all, "cancelAll", 0));
    JS_SetPropertyStr(ctx, def, "getBinary", JS_NewCFunction(ctx, js_get_binary, "getBinary", 3));
    JS_SetPropertyStr(ctx, def, "btStatus", JS_NewCFunction(ctx, js_bt_status, "btStatus", 0));
    JS_SetPropertyStr(ctx, def, "ensureDir", JS_NewCFunction(ctx, js_ensure_dir, "ensureDir", 1));
    JS_SetPropertyStr(ctx, def, "listDir", JS_NewCFunction(ctx, js_list_dir, "listDir", 1));
    JS_SetPropertyStr(ctx, def, "fileInfo", JS_NewCFunction(ctx, js_file_info, "fileInfo", 1));
    JS_SetPropertyStr(ctx, def, "removeFile", JS_NewCFunction(ctx, js_remove_file, "removeFile", 1));
    JS_SetPropertyStr(ctx, def, "startDownload", JS_NewCFunction(ctx, js_start_download, "startDownload", 3));
    JS_SetPropertyStr(ctx, def, "startSegDownload", JS_NewCFunction(ctx, js_start_seg_download, "startSegDownload", 3));
    JS_SetPropertyStr(ctx, def, "downloadStatus", JS_NewCFunction(ctx, js_download_status, "downloadStatus", 1));
    JS_SetPropertyStr(ctx, def, "cancelDownload", JS_NewCFunction(ctx, js_cancel_download, "cancelDownload", 1));
    JS_SetModuleExport(ctx, m, "default", def);
    JS_SetModuleExport(ctx, m, "postSync", JS_NewCFunction(ctx, js_post_sync, "postSync", 5));
    JS_SetModuleExport(ctx, m, "startPost", JS_NewCFunction(ctx, js_start_post, "startPost", 4));
    JS_SetModuleExport(ctx, m, "startGet", JS_NewCFunction(ctx, js_start_get, "startGet", 3));
    JS_SetModuleExport(ctx, m, "startProbe", JS_NewCFunction(ctx, js_start_probe, "startProbe", 3));
    JS_SetModuleExport(ctx, m, "takeResult", JS_NewCFunction(ctx, js_take_result, "takeResult", 1));
    JS_SetModuleExport(ctx, m, "cancelAll", JS_NewCFunction(ctx, js_cancel_all, "cancelAll", 0));
    JS_SetModuleExport(ctx, m, "getBinary", JS_NewCFunction(ctx, js_get_binary, "getBinary", 3));
    JS_SetModuleExport(ctx, m, "btStatus", JS_NewCFunction(ctx, js_bt_status, "btStatus", 0));
    JS_SetModuleExport(ctx, m, "ensureDir", JS_NewCFunction(ctx, js_ensure_dir, "ensureDir", 1));
    JS_SetModuleExport(ctx, m, "listDir", JS_NewCFunction(ctx, js_list_dir, "listDir", 1));
    JS_SetModuleExport(ctx, m, "fileInfo", JS_NewCFunction(ctx, js_file_info, "fileInfo", 1));
    JS_SetModuleExport(ctx, m, "removeFile", JS_NewCFunction(ctx, js_remove_file, "removeFile", 1));
    JS_SetModuleExport(ctx, m, "startDownload", JS_NewCFunction(ctx, js_start_download, "startDownload", 3));
    JS_SetModuleExport(ctx, m, "startSegDownload", JS_NewCFunction(ctx, js_start_seg_download, "startSegDownload", 3));
    JS_SetModuleExport(ctx, m, "downloadStatus", JS_NewCFunction(ctx, js_download_status, "downloadStatus", 1));
    JS_SetModuleExport(ctx, m, "cancelDownload", JS_NewCFunction(ctx, js_cancel_download, "cancelDownload", 1));
    return 0;
}

static JSModuleDef *httpjson_module_load(JSContext *ctx, const char *moduleName) {
    if (strcmp(moduleName, "httpjson") == 0) {
        JSModuleDef *m = JS_NewCModule(ctx, moduleName, httpjson_module_init);
        if (!m) return NULL;
        JS_AddModuleExport(ctx, m, "default");
        JS_AddModuleExport(ctx, m, "postSync");
        JS_AddModuleExport(ctx, m, "startPost");
        JS_AddModuleExport(ctx, m, "startGet");
        JS_AddModuleExport(ctx, m, "startProbe");
        JS_AddModuleExport(ctx, m, "takeResult");
        JS_AddModuleExport(ctx, m, "cancelAll");
        JS_AddModuleExport(ctx, m, "getBinary");
        JS_AddModuleExport(ctx, m, "btStatus");
        JS_AddModuleExport(ctx, m, "ensureDir");
        JS_AddModuleExport(ctx, m, "listDir");
        JS_AddModuleExport(ctx, m, "fileInfo");
        JS_AddModuleExport(ctx, m, "removeFile");
        JS_AddModuleExport(ctx, m, "startDownload");
        JS_AddModuleExport(ctx, m, "startSegDownload");
        JS_AddModuleExport(ctx, m, "downloadStatus");
        JS_AddModuleExport(ctx, m, "cancelDownload");
        return m;
    }
    return NULL;
}


extern void registerCModuleLoader(const char *moduleName, LoadCModuleFunction loader);

JQUICK_EXPORT void custom_init_jsapis(void) {
    registerCModuleLoader("httpjson", &httpjson_module_load);
}
