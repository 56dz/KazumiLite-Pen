// 网络 adapter：优先 native libjsapi_httpjson.so (startGet / startPost 后台线程非阻塞 + TLS1.2 + 证书兜底)，
// 回退 $falcon.jsapi.http.request（GET）。
import { logWarn } from './storage.js';

function httpApi() {
  const f = typeof $falcon !== 'undefined' ? $falcon : null;
  const jsapi = f && f.jsapi;
  if (!jsapi) return null;
  if (jsapi.http && typeof jsapi.http.request === 'function') return jsapi.http;
  if (jsapi.net && typeof jsapi.net.request === 'function') return jsapi.net;
  return null;
}

export function toRuntimeHeader(headers) {
  const out = {};
  if (!headers || typeof headers !== 'object') return null;
  let n = 0;
  const keys = Object.keys(headers);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = headers[k];
    if (v != null && String(v).length > 0) {
      out[k] = String(v);
      n++;
    }
  }
  return n > 0 ? out : null;
}

export function headersToLines(headers) {
  const lines = [];
  if (!headers) return '';
  const keys = Object.keys(headers);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = headers[k];
    if (v != null && String(v).length > 0) lines.push(k + ': ' + String(v));
  }
  return lines.join('\r\n');
}

export function unwrapResponse(res) {
  if (res == null || typeof res !== 'object') return { statusCode: 0, body: null, raw: res };
  const hasError = res.error !== undefined && res.error !== 0 && res.error !== null;
  if (hasError) {
    const info = res.result !== undefined ? res.result : res.error;
    let msg = '';
    let statusCode = 0;
    if (info && typeof info === 'object') {
      msg = info.errorMessage || info.message || '';
      if (typeof info.statusCode === 'number') statusCode = info.statusCode;
    } else if (typeof info === 'string') {
      msg = info;
    }
    const m = typeof msg === 'string' ? msg.match(/resCode:(\d+)/) : null;
    if (m) statusCode = parseInt(m[1], 10);
    const body = info && info.data !== undefined ? info.data : null;
    return { statusCode: statusCode, body: body, raw: res, errorMessage: msg };
  }
  let body = null;
  if (res.result !== undefined) body = res.result;
  else if (res.data !== undefined) body = res.data;
  else if (res.body !== undefined) body = res.body;
  else if (res.text !== undefined) body = res.text;
  const statusCode =
    typeof res.statusCode === 'number' ? res.statusCode : typeof res.status === 'number' ? res.status : 200;
  return { statusCode: statusCode, body: body, raw: res };
}

export function tryParseJson(body) {
  if (typeof body !== 'string') return body;
  const t = body.replace(/^\uFEFF/, '').trim();
  if (!t) return null;
  if (t.charAt(0) !== '{' && t.charAt(0) !== '[') return body;
  try {
    return JSON.parse(t);
  } catch (e) {
    return body;
  }
}

let cachedHttpJson = null;
let probedHttpJson = false;

export async function loadHttpJson() {
  if (probedHttpJson) return cachedHttpJson;
  probedHttpJson = true;
  try {
    const m = await import('httpjson');
    const mod = m && (typeof m.startPost === 'function' ? m : m.default);
    cachedHttpJson = mod || null;
  } catch (e) {
    cachedHttpJson = null;
  }
  return cachedHttpJson;
}

function pollNativeJob(mod, id, limit) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      let raw = null;
      try {
        raw = mod.takeResult(id);
      } catch (e) {
        clearInterval(timer);
        reject(new Error('NET_NATIVE_TAKE: ' + ((e && e.message) || e)));
        return;
      }
      if (raw === null || raw === undefined) {
        if (Date.now() - t0 > limit + 2500) {
          clearInterval(timer);
          reject(new Error('NET_TIMEOUT: 请求超时(' + limit + 'ms)'));
        }
        return;
      }
      clearInterval(timer);
      try {
        const r = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!r) {
          reject(new Error('NET_NATIVE_BAD_RESULT: 空结果'));
          return;
        }
        if (!r.status && r.error) {
          reject(new Error('NET_NATIVE: ' + r.error));
          return;
        }
        resolve({
          statusCode: Number(r.status) || 0,
          body: typeof r.body === 'string' ? r.body : '',
          len: typeof r.len === 'number' ? r.len : 0,
          headHex: typeof r.headHex === 'string' ? r.headHex : '',
          errorMessage: r.error ? String(r.error) : ''
        });
      } catch (e) {
        reject(new Error('NET_NATIVE_BAD_JSON: ' + ((e && e.message) || e)));
      }
    }, 80);
  });
}

export function jsapiGet(url, opts) {
  return new Promise((resolve, reject) => {
    const api = httpApi();
    if (!api) {
      reject(new Error('NET_UNAVAILABLE: http.jsapi 不可用'));
      return;
    }
    const o = opts || {};
    let settled = false;
    let guard = 0;
    const limit = o.timeout || 15000;
    const done = (isErr, arg) => {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      if (isErr) reject(arg);
      else resolve(arg);
    };
    try {
      const options = { url: url, method: 'GET', timeout: limit };
      const header = toRuntimeHeader(o.headers);
      if (header) options.header = header;
      const ret = api.request(options, (res, err) => {
        if (err) done(true, err instanceof Error ? err : new Error(String((err && err.message) || err)));
        else done(false, unwrapResponse(res));
      });
      if (ret && typeof ret.then === 'function') {
        ret.then(
          (res) => done(false, unwrapResponse(res)),
          (e) => done(true, e instanceof Error ? e : new Error(String((e && e.message) || e)))
        );
      }
    } catch (e) {
      done(true, e instanceof Error ? e : new Error(String(e)));
      return;
    }
    guard = setTimeout(() => done(true, new Error('NET_TIMEOUT: 请求超时(' + limit + 'ms)')), limit + 500);
  });
}

function isRetryableNetError(err) {
  const msg = String((err && err.message) || err || '');
  return /curl#(?:6|7|28|52|56)\b|NET_TIMEOUT/i.test(msg);
}

export function formatFriendlyNetError(err, fallback) {
  const msg = String((err && err.message) || err || '');
  if (/curl#28\b|NET_TIMEOUT/i.test(msg)) return '网络请求超时，请检查网络后重试';
  if (/curl#6\b/i.test(msg)) return 'DNS 解析失败，请检查 Wi-Fi 连接';
  if (/curl#7\b/i.test(msg)) return '无法连接服务器，请稍后重试';
  if (/curl#(?:52|56)\b/i.test(msg)) return '网络连接中断，请重试';
  return msg || fallback || '网络请求失败';
}

function delayMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 统一 GET：优先 native startGet（不卡 JS、TLS1.2、gzip、带状态码与完整响应体），无原生模块时回退 jsapi.http
export async function httpGet(url, opts) {
  const o = opts || {};
  const limit = o.timeout || 15000;
  const retries = o.retries != null ? Math.max(0, Number(o.retries) || 0) : 1;
  const mod = await loadHttpJson();
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      if (mod && typeof mod.startGet === 'function') {
        const id = mod.startGet(url, headersToLines(o.headers), limit);
        return await pollNativeJob(mod, id, limit);
      }
      return await jsapiGet(url, o);
    } catch (e) {
      lastErr = e;
      if (attempt < retries && isRetryableNetError(e)) {
        logWarn('[net] retry(' + (attempt + 1) + ') ' + url + ' err=' + ((e && e.message) || e));
        await delayMs(400 * (attempt + 1));
        continue;
      }
      throw e;
    }
  }
  throw lastErr || new Error('NET_FAILED');
}

function bodyToHeadHex(body) {
  if (!body) return '';
  if (typeof body === 'string') {
    const n = Math.min(body.length, 512);
    let hex = '';
    for (let i = 0; i < n; i++) {
      const code = body.charCodeAt(i) & 0xff;
      hex += (code < 16 ? '0' : '') + code.toString(16);
    }
    return hex;
  }
  if (body instanceof Uint8Array || (typeof Buffer !== 'undefined' && Buffer.isBuffer(body))) {
    const n = Math.min(body.length, 512);
    let hex = '';
    for (let i = 0; i < n; i++) {
      const code = body[i] & 0xff;
      hex += (code < 16 ? '0' : '') + code.toString(16);
    }
    return hex;
  }
  return '';
}

export async function httpProbeBytes(url, opts) {
  const o = opts || {};
  const limit = o.timeout || 8000;
  const mod = await loadHttpJson();
  if (mod && typeof mod.startProbe === 'function') {
    const id = mod.startProbe(url, headersToLines(o.headers), limit);
    return await pollNativeJob(mod, id, limit);
  }
  const r = await httpGet(url, o);
  const b = r && r.body;
  const len = typeof r.len === 'number' && r.len > 0 ? r.len : (b && b.length ? b.length : 0);
  return {
    statusCode: (r && r.statusCode) || 0,
    len: len,
    headHex: (r && r.headHex) || bodyToHeadHex(b),
    body: '',
    errorMessage: (r && r.errorMessage) || ''
  };
}

export async function httpPost(url, body, opts) {
  const o = opts || {};
  const limit = o.timeout || 15000;
  const mod = await loadHttpJson();
  if (!mod || typeof mod.startPost !== 'function') {
    const api = httpApi();
    if (api) {
      return new Promise((resolve, reject) => {
        const options = { url: url, method: 'POST', data: String(body == null ? '' : body), timeout: limit };
        const header = toRuntimeHeader(o.headers);
        if (header) options.header = header;
        const ret = api.request(options, (res, err) => {
          if (err) reject(err);
          else resolve(unwrapResponse(res));
        });
        if (ret && typeof ret.then === 'function') {
          ret.then((res) => resolve(unwrapResponse(res)), reject);
        }
      });
    }
    throw new Error('NET_NATIVE_MISSING: 缺少 libjsapi_httpjson.so');
  }
  const id = mod.startPost(url, headersToLines(o.headers), String(body == null ? '' : body), limit);
  return pollNativeJob(mod, id, limit);
}

export async function httpGetJson(url, opts) {
  const r = await httpGet(url, opts);
  const data = tryParseJson(r.body);
  return { statusCode: r.statusCode, data: data, body: r.body, errorMessage: r.errorMessage };
}

export async function httpPostJson(url, payload, opts) {
  const o = Object.assign({}, opts || {});
  const hdrs = Object.assign({ 'Content-Type': 'application/json' }, o.headers || {});
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  const r = await httpPost(url, body, Object.assign({}, o, { headers: hdrs }));
  const data = tryParseJson(r.body);
  return { statusCode: r.statusCode, data: data, body: r.body, errorMessage: r.errorMessage };
}

export async function cancelNativeRequests() {
  const mod = await loadHttpJson();
  if (mod && typeof mod.cancelAll === 'function') {
    try {
      mod.cancelAll();
    } catch (e) {
      logWarn('[net] cancelAll 异常: ' + (e && e.message));
    }
  }
}
