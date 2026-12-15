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

#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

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
#define CURLINFO_RESPONSE_CODE 0x200002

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
    res = marshal_result(status, code, err, &b, insecure);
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
static JSValue js_start_get(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    const char *url = NULL;
    const char *headers = NULL;
    int timeoutMs = 15000;
    struct job *j = NULL;
    pthread_t th;

    (void)this_val;
    if (argc < 1) return JS_ThrowTypeError(ctx, "startGet(url, headers, timeoutMs)");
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
    j->is_get = 1;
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

/* ---------------- A2DP 蓝牙耳机探测（参照 BiliNext player.c + jsapi_player2.c） ---------------- */
#define BT_LIST_CMD "/usr/bin/bluealsa-aplay -L 2>/dev/null"
#define BTCTL_PATH "/usr/bin/bluetoothctl"
#define BT_MAX_DEVS 8

static int bt_dev_is_connected_sink(const char *mac) {
    char cmd[192];
    char line[256];
    FILE *fp;
    int connected = 0;
    int sink = 0;
    if (!mac || !mac[0]) return 0;
    snprintf(cmd, sizeof(cmd), "%s info '%s' 2>/dev/null", BTCTL_PATH, mac);
    fp = popen(cmd, "r");
    if (!fp) return 0;
    while (fgets(line, sizeof(line), fp)) {
        if (strstr(line, "Connected: yes")) connected = 1;
        else if (strstr(line, "Audio Sink")) sink = 1;
    }
    pclose(fp);
    return (connected && sink) ? 1 : 0;
}

static int detect_bt_pcm_bluez(char *out, int n) {
    char macs[BT_MAX_DEVS][24];
    int n_mac = 0;
    int i;
    char cmd[192];
    char line[256];
    FILE *fp;

    snprintf(cmd, sizeof(cmd), "%s devices 2>/dev/null", BTCTL_PATH);
    fp = popen(cmd, "r");
    if (!fp) return -1;
    while (fgets(line, sizeof(line), fp) && n_mac < BT_MAX_DEVS) {
        char mac[24];
        if (strncmp(line, "Device ", 7) != 0) continue;
        if (sscanf(line + 7, "%23s", mac) != 1) continue;
        if (strlen(mac) != 17 || mac[2] != ':' || mac[5] != ':') continue;
        snprintf(macs[n_mac], sizeof(macs[n_mac]), "%s", mac);
        n_mac++;
    }
    pclose(fp);

    for (i = 0; i < n_mac; i++) {
        if (!bt_dev_is_connected_sink(macs[i])) continue;
        snprintf(out, (size_t)n, "bluealsa:DEV=%s,PROFILE=a2dp", macs[i]);
        return 0;
    }
    return -1;
}

static int detect_bt_pcm(char *out, int n) {
    FILE *fp;
    char line[256];
    if (!out || n <= 0) return -1;
    out[0] = '\0';
    fp = popen(BT_LIST_CMD, "r");
    if (fp) {
        while (fgets(line, sizeof(line), fp)) {
            char *p = strstr(line, "bluealsa:");
            if (p) {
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
                pclose(fp);
                return 0;
            }
        }
        pclose(fp);
    }
    if (detect_bt_pcm_bluez(out, n) == 0) {
        return 0;
    }
    return -1;
}

/* btStatus() —— 检测当前是否连接 A2DP 蓝牙耳机，返回 { ok:true, connected, pcm, mac }。 */
static JSValue js_bt_status(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    char pcm[128];
    char mac[32];
    int ok;
    JSValue res;
    (void)this_val;
    (void)argc;
    (void)argv;

    pcm[0] = '\0';
    mac[0] = '\0';
    ok = (detect_bt_pcm(pcm, (int)sizeof(pcm)) == 0 && pcm[0] != '\0');
    if (ok) {
        const char *dev = strstr(pcm, "DEV=");
        if (dev) {
            const char *s = dev + 4;
            int n = 0;
            while (s[n] && s[n] != ',' && s[n] != ' ' && n < (int)sizeof(mac) - 1) {
                mac[n] = s[n];
                n++;
            }
            mac[n] = '\0';
        }
    }
    res = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, res, "ok", JS_NewBool(ctx, 1));
    JS_SetPropertyStr(ctx, res, "connected", JS_NewBool(ctx, ok && mac[0] != '\0'));
    JS_SetPropertyStr(ctx, res, "pcm", JS_NewString(ctx, pcm));
    JS_SetPropertyStr(ctx, res, "mac", JS_NewString(ctx, mac));
    return res;
}

static int httpjson_module_init(JSContext *ctx, JSModuleDef *m) {
    JSValue def = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, def, "postSync", JS_NewCFunction(ctx, js_post_sync, "postSync", 5));
    JS_SetPropertyStr(ctx, def, "startPost", JS_NewCFunction(ctx, js_start_post, "startPost", 4));
    JS_SetPropertyStr(ctx, def, "startGet", JS_NewCFunction(ctx, js_start_get, "startGet", 3));
    JS_SetPropertyStr(ctx, def, "takeResult", JS_NewCFunction(ctx, js_take_result, "takeResult", 1));
    JS_SetPropertyStr(ctx, def, "cancelAll", JS_NewCFunction(ctx, js_cancel_all, "cancelAll", 0));
    JS_SetPropertyStr(ctx, def, "getBinary", JS_NewCFunction(ctx, js_get_binary, "getBinary", 3));
    JS_SetPropertyStr(ctx, def, "btStatus", JS_NewCFunction(ctx, js_bt_status, "btStatus", 0));
    JS_SetModuleExport(ctx, m, "default", def);
    JS_SetModuleExport(ctx, m, "postSync", JS_NewCFunction(ctx, js_post_sync, "postSync", 5));
    JS_SetModuleExport(ctx, m, "startPost", JS_NewCFunction(ctx, js_start_post, "startPost", 4));
    JS_SetModuleExport(ctx, m, "startGet", JS_NewCFunction(ctx, js_start_get, "startGet", 3));
    JS_SetModuleExport(ctx, m, "takeResult", JS_NewCFunction(ctx, js_take_result, "takeResult", 1));
    JS_SetModuleExport(ctx, m, "cancelAll", JS_NewCFunction(ctx, js_cancel_all, "cancelAll", 0));
    JS_SetModuleExport(ctx, m, "getBinary", JS_NewCFunction(ctx, js_get_binary, "getBinary", 3));
    JS_SetModuleExport(ctx, m, "btStatus", JS_NewCFunction(ctx, js_bt_status, "btStatus", 0));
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
        JS_AddModuleExport(ctx, m, "takeResult");
        JS_AddModuleExport(ctx, m, "cancelAll");
        JS_AddModuleExport(ctx, m, "getBinary");
        JS_AddModuleExport(ctx, m, "btStatus");
        return m;
    }
    return NULL;
}


extern void registerCModuleLoader(const char *moduleName, LoadCModuleFunction loader);

JQUICK_EXPORT void custom_init_jsapis(void) {
    registerCModuleLoader("httpjson", &httpjson_module_load);
}
