// QuickJS 轻量浏览器 JS 沙箱（适配无 WebView 的词典笔 Falcon 运行时）
// 在 QuickJS 中模拟 window / document / location / URL / URLSearchParams / navigator /
// atob / btoa / XMLHttpRequest / fetch / Artplayer / DPlayer / Hls / XGPlayer / flvjs /
// mpegts / video / iframe 等基础环境，执行播放页与解析 iframe 中的加密/混淆脚本，
// 捕获真实 .m3u8 / .mp4 视频流地址及 #EXTM3U 响应内容（对齐 Kazumi blobParser）。
import { httpGet, httpPost } from '../net.js';
import { logWarn } from '../storage.js';

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const SKIP_SCRIPT_RE = /(?:jquery(?:\.min)?\.js|artplayer|hls\.min|hls\.js|dplayer|flv\.min|mpegts|dash\.all|video\.min|plyr|bootstrap|hm\.baidu|cnzz|googletagmanager|google-analytics|clarity\.ms|ads\.js)/i;
const MEDIA_URL_RE = /^https?:\/\/[^"'<>\\\s?#]+\.(?:m3u8|mp4|flv|webm|mpd)(?:$|\?|#)/i;
const MEDIA_SCAN_RE = /https?:\/\/[^"'<>\\\s?#]+\.(?:m3u8|mp4|flv|mpd)(?:\?[^"'<>\\\s]*)?/gi;
const SCRIPT_CACHE = {};
const SCRIPT_CACHE_KEYS = [];
const SCRIPT_INFLIGHT = {};
let CACHED_CRYPTO_JS = null;

function evalCryptoJsOnce(code) {
  if (CACHED_CRYPTO_JS) return CACHED_CRYPTO_JS;
  if (!code) return null;
  try {
    const g = {};
    const fn = new Function(
      'window', 'self', 'globalThis',
      code + '\n;return (typeof CryptoJS !== "undefined" ? CryptoJS : (window.CryptoJS || self.CryptoJS || null));'
    );
    CACHED_CRYPTO_JS = fn.call(g, g, g, g) || g.CryptoJS || null;
  } catch (e) {
    CACHED_CRYPTO_JS = null;
  }
  return CACHED_CRYPTO_JS;
}

function getCachedScript(url) {
  return Object.prototype.hasOwnProperty.call(SCRIPT_CACHE, url) ? SCRIPT_CACHE[url] : '';
}

function putCachedScript(url, body) {
  if (!url || !body) return;
  if (!Object.prototype.hasOwnProperty.call(SCRIPT_CACHE, url)) {
    SCRIPT_CACHE_KEYS.push(url);
    if (SCRIPT_CACHE_KEYS.length > 16) {
      const oldest = SCRIPT_CACHE_KEYS.shift();
      delete SCRIPT_CACHE[oldest];
    }
  }
  SCRIPT_CACHE[url] = body;
}

async function fetchScriptWithCache(url, headers) {
  const cached = getCachedScript(url);
  if (cached) return cached;
  if (Object.prototype.hasOwnProperty.call(SCRIPT_INFLIGHT, url)) {
    return SCRIPT_INFLIGHT[url];
  }
  const p = (async () => {
    try {
      let r = await httpGet(url, { headers: headers, timeout: 12000 });
      if (!r || !(r.statusCode >= 200 && r.statusCode < 300) || !r.body) {
        r = await httpGet(url, { headers: headers, timeout: 12000 });
      }
      if (r && r.statusCode >= 200 && r.statusCode < 300 && typeof r.body === 'string' && r.body.length > 0 && r.body.length < 1600000) {
        putCachedScript(url, r.body);
        return r.body;
      }
    } catch (e) { /* 忽略单个外链失败 */ }
    return '';
  })();
  SCRIPT_INFLIGHT[url] = p;
  try {
    return await p;
  } finally {
    if (SCRIPT_INFLIGHT[url] === p) delete SCRIPT_INFLIGHT[url];
  }
}

export function polyfillAtob(str) {
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/').replace(/[\r\n\s=]+/g, '');
  let out = '';
  let buf = 0;
  let bits = 0;
  for (let i = 0; i < s.length; i++) {
    const v = B64_CHARS.indexOf(s.charAt(i));
    if (v < 0) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((buf >> bits) & 0xff);
    }
  }
  return out;
}

export function polyfillBtoa(str) {
  const s = String(str || '');
  let out = '';
  for (let i = 0; i < s.length; i += 3) {
    const a = s.charCodeAt(i) & 0xff;
    const hasB = i + 1 < s.length;
    const hasC = i + 2 < s.length;
    const b = hasB ? (s.charCodeAt(i + 1) & 0xff) : 0;
    const c = hasC ? (s.charCodeAt(i + 2) & 0xff) : 0;
    out += B64_CHARS.charAt(a >> 2);
    out += B64_CHARS.charAt(((a & 3) << 4) | (b >> 4));
    out += hasB ? B64_CHARS.charAt(((b & 15) << 2) | (c >> 6)) : '=';
    out += hasC ? B64_CHARS.charAt(c & 63) : '=';
  }
  return out;
}

export function parseUrlParts(rawUrl) {
  const s = String(rawUrl || '');
  const m = /^(https?:)\/\/([^/?#]+)(\/[^?#]*)?(\?[^#]*)?(#.*)?$/i.exec(s);
  if (!m) {
    return {
      href: s, protocol: 'https:', host: '', hostname: '', port: '',
      pathname: '/', search: '', hash: '', origin: ''
    };
  }
  const protocol = m[1].toLowerCase();
  const host = m[2];
  const hp = host.split(':');
  return {
    href: s,
    protocol: protocol,
    host: host,
    hostname: hp[0] || '',
    port: hp[1] || '',
    pathname: m[3] || '/',
    search: m[4] || '',
    hash: m[5] || '',
    origin: protocol + '//' + host
  };
}

function resolveAbsUrl(baseUrl, rel) {
  const r = String(rel || '').trim();
  if (!r) return '';
  if (/^https?:\/\//i.test(r)) return r;
  const p = parseUrlParts(baseUrl);
  if (r.indexOf('//') === 0) return (p.protocol || 'https:') + r;
  if (!p.origin) return r;
  if (r.charAt(0) === '/') return p.origin + r;
  const dir = p.pathname.replace(/\/[^/]*$/, '/');
  return p.origin + dir + r;
}

function isPlayableMediaUrl(u) {
  const s = String(u || '').trim();
  if (!MEDIA_URL_RE.test(s)) return false;
  if (/\.(?:jpg|jpeg|png|gif|webp|svg|css|js|ico|woff2?|ttf)(?:$|\?)/i.test(s)) return false;
  return true;
}

// 参照 Kazumi decodeVideoSource：从 iframe / 跳转 URL 的查询参数中提取内嵌流地址
export function decodeEmbeddedMediaUrl(rawUrl) {
  let s = String(rawUrl || '').trim();
  if (!s) return '';
  if (isPlayableMediaUrl(s)) return s;
  for (let round = 0; round < 2; round++) {
    try {
      const dec = decodeURIComponent(s);
      if (dec === s) break;
      s = dec;
    } catch (e) {
      break;
    }
    const m = /(?:^|[?&])(?:url|v|vid|play|src|link|stream|m3u8)=(https?:\/\/[^&#\s]+)/i.exec(s);
    if (m && m[1] && isPlayableMediaUrl(m[1])) return m[1];
  }
  const qm = /[?&](?:url|v|vid|play|src|link|stream|m3u8)=([^&#\s]+)/i.exec(String(rawUrl || ''));
  if (qm && qm[1]) {
    let val = qm[1];
    try { val = decodeURIComponent(val); } catch (e) {}
    if (isPlayableMediaUrl(val)) return val;
    if (/^aHR0c/i.test(val)) {
      const b = polyfillAtob(val);
      if (isPlayableMediaUrl(b)) return b;
    }
  }
  return '';
}

function makeURLSearchParams(init) {
  const pairs = [];
  const raw = String(init || '').replace(/^\?/, '');
  if (raw) {
    const parts = raw.split('&');
    for (let i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      const eq = parts[i].indexOf('=');
      const k = eq >= 0 ? parts[i].slice(0, eq) : parts[i];
      const v = eq >= 0 ? parts[i].slice(eq + 1) : '';
      try {
        pairs.push([decodeURIComponent(k.replace(/\+/g, ' ')), decodeURIComponent(v.replace(/\+/g, ' '))]);
      } catch (e) {
        pairs.push([k, v]);
      }
    }
  }
  return {
    get(k) {
      for (let i = 0; i < pairs.length; i++) if (pairs[i][0] === k) return pairs[i][1];
      return null;
    },
    getAll(k) { return pairs.filter((p) => p[0] === k).map((p) => p[1]); },
    has(k) { return pairs.some((p) => p[0] === k); },
    set(k, v) {
      let set = false;
      for (let i = pairs.length - 1; i >= 0; i--) {
        if (pairs[i][0] === k) {
          if (!set) { pairs[i][1] = String(v); set = true; }
          else pairs.splice(i, 1);
        }
      }
      if (!set) pairs.push([String(k), String(v)]);
    },
    append(k, v) { pairs.push([String(k), String(v)]); },
    toString() {
      return pairs.map((p) => encodeURIComponent(p[0]) + '=' + encodeURIComponent(p[1])).join('&');
    }
  };
}

function MockURL(input, base) {
  const abs = base ? resolveAbsUrl(String(base), String(input)) : String(input || '');
  const parts = parseUrlParts(abs);
  Object.assign(this, parts);
  this.searchParams = makeURLSearchParams(parts.search);
}
MockURL.prototype.toString = function () { return this.href; };
MockURL.createObjectURL = function () { return 'blob:sandbox/0'; };
MockURL.revokeObjectURL = function () {};

function parseAttrs(attrStr) {
  const attrs = {};
  const re = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(attrStr || '')) !== null) {
    attrs[m[1].toLowerCase()] = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : ''));
  }
  return attrs;
}

function parseStaticElements(html) {
  const list = [];
  const re = /<(meta|div|span|video|source|iframe|input|a|head|body)\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(html || '')) !== null) {
    list.push({ tag: m[1].toLowerCase(), attrs: parseAttrs(m[2]) });
  }
  return list;
}

function parseScripts(html, pageUrl) {
  const scripts = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html || '')) !== null) {
    const attrs = parseAttrs(m[1]);
    if (attrs.src) {
      scripts.push({ type: 'external', src: resolveAbsUrl(pageUrl, attrs.src) });
    } else if (m[2] && m[2].trim()) {
      scripts.push({ type: 'inline', code: m[2] });
    }
  }
  return scripts;
}

function createBrowserSandbox(html, pageUrl, opts) {
  const o = opts || {};
  const ua = o.userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';
  const reqHeaders = Object.assign({ 'User-Agent': ua }, o.headers || {});
  if (pageUrl) reqHeaders.Referer = pageUrl;

  const loc = parseUrlParts(pageUrl);
  const captured = { urls: [], iframes: [], dynamicScripts: [], pendingAsync: 0 };
  const timers = [];

  function captureUrl(raw, fromPlayer) {
    const u = resolveAbsUrl(pageUrl, raw);
    if (!u || !/^https?:\/\//i.test(u)) return;
    if (/\.(?:jpg|jpeg|png|gif|webp|svg|css|js|ico|woff2?|ttf)(?:$|\?)/i.test(u)) return;
    const embedded = decodeEmbeddedMediaUrl(u);
    if (embedded && embedded !== u) {
      if (captured.urls.indexOf(embedded) < 0) captured.urls.push(embedded);
    }
    if (fromPlayer) {
      if (/\/dmku\/|guanggao|baidu\.com|about:blank/i.test(u)) return;
      if (captured.urls.indexOf(u) < 0) captured.urls.push(u);
      return;
    }
    if (isPlayableMediaUrl(u)) {
      if (captured.urls.indexOf(u) < 0) captured.urls.push(u);
    }
  }

  function scanTextForMedia(txt) {
    const s = String(txt || '').replace(/\\\//g, '/');
    let m;
    MEDIA_SCAN_RE.lastIndex = 0;
    while ((m = MEDIA_SCAN_RE.exec(s)) !== null) captureUrl(m[0]);
    const ifr = /<iframe[^>]+src=["']([^"']+)["']/gi;
    while ((m = ifr.exec(s)) !== null) {
      const iu = resolveAbsUrl(pageUrl, m[1]);
      const emb = decodeEmbeddedMediaUrl(iu);
      if (emb) captureUrl(emb, true);
      if (/^https?:\/\//i.test(iu) && captured.iframes.indexOf(iu) < 0) captured.iframes.push(iu);
    }
  }

  function scanObjectForMedia(obj, depth, fromPlayer) {
    if (!obj || depth > 5) return;
    if (typeof obj === 'string') { captureUrl(obj, fromPlayer); return; }
    if (typeof obj !== 'object') return;
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) scanObjectForMedia(obj[i], depth + 1, fromPlayer);
      return;
    }
    const keys = Object.keys(obj);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const v = obj[k];
      if (fromPlayer && /^(?:url|src|file|source|playurl|videoUrl|stream)$/i.test(k) && typeof v === 'string') {
        captureUrl(v, true);
      } else {
        scanObjectForMedia(v, depth + 1, fromPlayer && /^(?:video|media|source|sources|quality|data|config|playlist)$/i.test(k));
      }
    }
  }

  function makeEl(tag, initAttrs) {
    const attrs = Object.assign({}, initAttrs || {});
    let _src = attrs.src || '';
    let _innerHTML = '';
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      id: attrs.id || '',
      name: attrs.name || '',
      content: attrs.content || '',
      className: attrs.class || '',
      style: {},
      children: [],
      childNodes: [],
      firstChild: null,
      lastChild: null,
      parentNode: null,
      ownerDocument: null,
      onload: null,
      onerror: null,
      classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
      dataset: {},
      cloneNode() { return makeEl(tag, attrs); },
      getAttribute(k) { return attrs[String(k || '').toLowerCase()] || ''; },
      removeAttribute(k) { delete attrs[String(k || '').toLowerCase()]; },
      setAttribute(k, v) {
        const lk = String(k || '').toLowerCase();
        attrs[lk] = String(v == null ? '' : v);
        if (lk === 'id') el.id = attrs[lk];
        if (lk === 'src') el.src = attrs[lk];
        if (lk === 'href') el.href = attrs[lk];
      },
      appendChild(ch) {
        if (!ch) return ch;
        ch.parentNode = el;
        el.children.push(ch);
        el.childNodes.push(ch);
        if (!el.firstChild) el.firstChild = ch;
        el.lastChild = ch;
        if (ch.tagName === 'SCRIPT' && ch.src) {
          const su = resolveAbsUrl(pageUrl, ch.src);
          if (SKIP_SCRIPT_RE.test(su)) {
            if (typeof ch.onload === 'function') {
              const t = setTimeout(() => { try { ch.onload(); } catch (e) {} }, 10);
              timers.push(t);
            }
          } else if (su) {
            captured.dynamicScripts.push({ src: su, el: ch });
          }
        }
        return ch;
      },
      removeChild(ch) { return ch; },
      insertBefore(ch) { return el.appendChild(ch); },
      addEventListener() {},
      removeEventListener() {},
      play() { return Promise.resolve(); },
      pause() {},
      load() {},
      canPlayType(t) { return /mpegurl|mp4|h264/i.test(String(t || '')) ? 'probably' : ''; },
      querySelector(sel) { return doc.querySelector(sel); },
      querySelectorAll(sel) { return doc.querySelectorAll(sel); },
      getElementsByTagName(t) { return doc.getElementsByTagName(t); }
    };
    Object.defineProperty(el, 'src', {
      get() { return _src; },
      set(v) {
        _src = String(v == null ? '' : v);
        attrs.src = _src;
        if (el.tagName === 'VIDEO' || el.tagName === 'SOURCE') captureUrl(_src, true);
        else if (el.tagName === 'IFRAME') {
          const iu = resolveAbsUrl(pageUrl, _src);
          const emb = decodeEmbeddedMediaUrl(iu);
          if (emb) captureUrl(emb, true);
          else if (isPlayableMediaUrl(iu)) captureUrl(iu);
          else if (/^https?:\/\//i.test(iu) && captured.iframes.indexOf(iu) < 0) captured.iframes.push(iu);
        }
      }
    });
    Object.defineProperty(el, 'innerHTML', {
      get() { return _innerHTML; },
      set(v) { _innerHTML = String(v == null ? '' : v); scanTextForMedia(_innerHTML); }
    });
    return el;
  }

  const staticEls = parseStaticElements(html).map((it) => makeEl(it.tag, it.attrs));
  const headEl = staticEls.find((e) => e.tagName === 'HEAD') || makeEl('head');
  const bodyEl = staticEls.find((e) => e.tagName === 'BODY') || makeEl('body');
  const docEl = makeEl('html');

  const doc = {
    domain: loc.hostname,
    URL: pageUrl,
    documentURI: pageUrl,
    referrer: o.referer || pageUrl,
    cookie: '',
    title: '',
    readyState: 'complete',
    head: headEl,
    body: bodyEl,
    documentElement: docEl,
    getElementById(id) {
      const hit = staticEls.find((e) => e.id === String(id));
      return hit || makeEl('div', { id: String(id || '') });
    },
    getElementsByTagName(tag) {
      const ut = String(tag || '').toUpperCase();
      if (ut === 'HEAD') return [headEl];
      if (ut === 'BODY') return [bodyEl];
      const hits = staticEls.filter((e) => e.tagName === ut);
      return hits.length ? hits : [];
    },
    getElementsByClassName(cls) {
      const c = String(cls || '');
      return staticEls.filter((e) => e.className.indexOf(c) >= 0);
    },
    querySelector(sel) {
      const s = String(sel || '').trim();
      if (s.charAt(0) === '#') return doc.getElementById(s.slice(1));
      if (s.charAt(0) === '.') return doc.getElementsByClassName(s.slice(1))[0] || makeEl('div');
      const hits = doc.getElementsByTagName(s);
      return hits[0] || makeEl(s || 'div');
    },
    querySelectorAll(sel) {
      const s = String(sel || '').trim();
      if (s.charAt(0) === '#') return [doc.getElementById(s.slice(1))];
      if (s.charAt(0) === '.') return doc.getElementsByClassName(s.slice(1));
      return doc.getElementsByTagName(s);
    },
    createElement(tag) {
      const el = makeEl(tag);
      el.ownerDocument = doc;
      staticEls.push(el);
      return el;
    },
    createElementNS(ns, tag) { return doc.createElement(tag); },
    createTextNode(t) { return { nodeType: 3, nodeValue: String(t || '') }; },
    createComment(t) { return { nodeType: 8, nodeValue: String(t || '') }; },
    createDocumentFragment() { return makeEl('#document-fragment'); },
    write(s) { scanTextForMedia(s); },
    writeln(s) { scanTextForMedia(s); },
    addEventListener(ev, fn) {
      if ((ev === 'DOMContentLoaded' || ev === 'load') && typeof fn === 'function') {
        timers.push(setTimeout(() => { try { fn(); } catch (e) {} }, 5));
      }
    },
    removeEventListener() {}
  };

  for (let i = 0; i < staticEls.length; i++) staticEls[i].ownerDocument = doc;
  headEl.ownerDocument = doc;
  bodyEl.ownerDocument = doc;
  docEl.ownerDocument = doc;

  async function doNet(method, url, body, extraHdrs) {
    const abs = resolveAbsUrl(pageUrl, url);
    captureUrl(abs);
    const hdrs = Object.assign({}, reqHeaders, extraHdrs || {});
    const isPost = String(method || 'GET').toUpperCase() === 'POST';
    try {
      const tNet = Date.now();
      const r = isPost
        ? await httpPost(abs, body == null ? '' : body, { headers: hdrs, timeout: 15000 })
        : await httpGet(abs, { headers: hdrs, timeout: 15000 });
      const text = typeof r.body === 'string' ? r.body : (r.body != null ? JSON.stringify(r.body) : '');
      // 对齐 Kazumi blobParser：若接口响应内容本身就是 #EXTM3U 播放列表，即使 URL 不带 .m3u8 也视为有效 HLS 流
      if (r.statusCode >= 200 && r.statusCode < 300 && /^\s*#EXTM3U/i.test(text)) {
        captureUrl(abs, true);
      }
      if (isPost) {
        logWarn('[sandbox] POST ' + abs.slice(0, 56) + ' -> ' + (r.statusCode || 0) + ' in ' + (Date.now() - tNet) + 'ms');
      }
      scanTextForMedia(text);
      return { status: r.statusCode || 200, text: text };
    } catch (e) {
      return { status: 0, text: '' };
    }
  }

  function MockXHR() {
    this.readyState = 0;
    this.status = 0;
    this.responseText = '';
    this.response = '';
    this._method = 'GET';
    this._url = '';
    this._headers = {};
    this.onreadystatechange = null;
    this.onload = null;
    this.onerror = null;
  }
  MockXHR.prototype.open = function (m, u) { this._method = m || 'GET'; this._url = u || ''; this.readyState = 1; };
  MockXHR.prototype.setRequestHeader = function (k, v) { this._headers[k] = v; };
  MockXHR.prototype.getAllResponseHeaders = function () { return ''; };
  MockXHR.prototype.getResponseHeader = function () { return null; };
  MockXHR.prototype.send = function (body) {
    const self = this;
    captured.pendingAsync++;
    doNet(self._method, self._url, body, self._headers).then((res) => {
      captured.pendingAsync = Math.max(0, captured.pendingAsync - 1);
      self.status = res.status;
      self.responseText = res.text;
      self.response = res.text;
      self.readyState = 4;
      try { if (typeof self.onreadystatechange === 'function') self.onreadystatechange(); } catch (e) {}
      try { if (typeof self.onload === 'function') self.onload(); } catch (e) {}
    }).catch(() => {
      captured.pendingAsync = Math.max(0, captured.pendingAsync - 1);
      try { if (typeof self.onerror === 'function') self.onerror(); } catch (e) {}
    });
  };

  function mockFetch(url, init) {
    const opt = init || {};
    captured.pendingAsync++;
    return doNet(opt.method || 'GET', url, opt.body, opt.headers).then((res) => {
      captured.pendingAsync = Math.max(0, captured.pendingAsync - 1);
      return {
        ok: res.status >= 200 && res.status < 300,
        status: res.status,
        text: () => Promise.resolve(res.text),
        json: () => Promise.resolve(JSON.parse(res.text || '{}'))
      };
    });
  }

  function MockPlayer(cfg) {
    scanObjectForMedia(cfg, 0, true);
    return {
      on() { return this; }, off() { return this; }, once() { return this; },
      play() {}, pause() {}, destroy() {}, load() {}, attachMediaElement() {},
      switchUrl(u) { captureUrl(u, true); },
      switchVideo(v) { scanObjectForMedia(v, 0, true); },
      src(u) { scanObjectForMedia(u, 0, true); return this; },
      video: makeEl('video')
    };
  }
  function MockHls() {}
  MockHls.isSupported = () => true;
  MockHls.Events = { MANIFEST_PARSED: 'hlsManifestParsed', ERROR: 'hlsError' };
  MockHls.prototype.loadSource = function (u) { captureUrl(u, true); };
  MockHls.prototype.attachMedia = function () {};
  MockHls.prototype.on = function () {};
  MockHls.prototype.destroy = function () {};

  const mockFlv = {
    isSupported: () => true,
    createPlayer(cfg) { return MockPlayer(cfg); }
  };
  function MockObserver() {}
  MockObserver.prototype.observe = function () {};
  MockObserver.prototype.disconnect = function () {};
  MockObserver.prototype.unobserve = function () {};

  function makeJqObj(sel) {
    const obj = {
      length: 1,
      html(v) { if (v !== undefined) scanTextForMedia(v); return obj; },
      append(v) { if (v !== undefined) scanTextForMedia(v); return obj; },
      prepend(v) { if (v !== undefined) scanTextForMedia(v); return obj; },
      text() { return ''; },
      attr(k, v) { if (k === 'src' && v !== undefined) captureUrl(v); return v === undefined ? '' : obj; },
      prop(k, v) { if (k === 'src' && v !== undefined) captureUrl(v); return v === undefined ? '' : obj; },
      css() { return obj; },
      show() { return obj; },
      hide() { return obj; },
      remove() { return obj; },
      empty() { return obj; },
      addClass() { return obj; },
      removeClass() { return obj; },
      on() { return obj; },
      off() { return obj; },
      click() { return obj; },
      ready(fn) { if (typeof fn === 'function') win.setTimeout(fn, 5); return obj; },
      find() { return obj; },
      each() { return obj; },
      eq() { return obj; },
      0: typeof sel === 'object' && sel ? sel : makeEl('div')
    };
    return obj;
  }
  function encodeForm(data) {
    if (typeof data === 'string') return data;
    if (!data || typeof data !== 'object') return '';
    return Object.keys(data).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(data[k] == null ? '' : String(data[k]))).join('&');
  }
  function mockJQuery(sel) {
    if (typeof sel === 'function') { win.setTimeout(sel, 5); return makeJqObj(); }
    return makeJqObj(sel);
  }
  mockJQuery.ajax = function (opts) {
    const o = typeof opts === 'string' ? { url: opts } : (opts || {});
    const method = String(o.type || o.method || 'GET').toUpperCase();
    const hdrs = Object.assign({}, o.headers || {});
    let url = o.url || '';
    let body = '';
    if (method === 'POST') {
      body = encodeForm(o.data);
      if (!hdrs['Content-Type'] && !hdrs['content-type']) {
        hdrs['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
      }
    } else if (o.data && typeof o.data === 'object') {
      const qs = encodeForm(o.data);
      if (qs) url += (url.indexOf('?') >= 0 ? '&' : '?') + qs;
    }
    captured.pendingAsync++;
    const p = doNet(method, url, body, hdrs).then((res) => {
      captured.pendingAsync = Math.max(0, captured.pendingAsync - 1);
      let parsed = res.text;
      if (o.dataType === 'json' || /^\s*[\[{]/.test(res.text)) {
        try { parsed = JSON.parse(res.text); } catch (e) {}
      }
      scanObjectForMedia(parsed, 0, true);
      if (typeof o.success === 'function') { try { o.success(parsed, 'success', { status: res.status }); } catch (e) { if (win.__onErr) win.__onErr('ajax_ok', e); } }
      if (typeof o.complete === 'function') { try { o.complete({ status: res.status }, 'success'); } catch (e) {} }
      return parsed;
    }).catch((err) => {
      captured.pendingAsync = Math.max(0, captured.pendingAsync - 1);
      if (typeof o.error === 'function') { try { o.error(err); } catch (e) {} }
    });
    const jqxhr = {
      done(fn) { if (typeof fn === 'function') p.then((d) => { try { fn(d); } catch (e) {} }); return jqxhr; },
      success(fn) { return jqxhr.done(fn); },
      fail(fn) { if (typeof fn === 'function') p.catch((e) => { try { fn(e); } catch (e2) {} }); return jqxhr; },
      error(fn) { return jqxhr.fail(fn); },
      always(fn) { if (typeof fn === 'function') p.then(() => { try { fn(); } catch (e) {} }, () => { try { fn(); } catch (e) {} }); return jqxhr; },
      complete(fn) { return jqxhr.always(fn); },
      then(fn, rej) { return p.then(fn, rej); }
    };
    return jqxhr;
  };
  mockJQuery.post = function (url, data, cb, dataType) {
    if (typeof data === 'function') { dataType = cb; cb = data; data = null; }
    return mockJQuery.ajax({ url: url, type: 'POST', data: data, success: cb, dataType: dataType });
  };
  mockJQuery.get = function (url, data, cb, dataType) {
    if (typeof data === 'function') { dataType = cb; cb = data; data = null; }
    return mockJQuery.ajax({ url: url, type: 'GET', data: data, success: cb, dataType: dataType });
  };
  mockJQuery.getJSON = function (url, data, cb) {
    if (typeof data === 'function') { cb = data; data = null; }
    return mockJQuery.ajax({ url: url, type: 'GET', data: data, success: cb, dataType: 'json' });
  };
  mockJQuery.fn = {};
  mockJQuery.ajaxSettings = { timeout: 10000 };
  mockJQuery.ajaxSetup = function (o) { Object.assign(mockJQuery.ajaxSettings, o || {}); };

  const win = {
    document: doc,
    location: loc,
    URL: MockURL,
    URLSearchParams: function (init) { return makeURLSearchParams(init); },
    history: { pushState() {}, replaceState() {}, back() {}, forward() {} },
    getComputedStyle() { return {}; },
    performance: { now: () => Date.now() },
    requestAnimationFrame(fn) { return win.setTimeout(fn, 16); },
    cancelAnimationFrame(t) { clearTimeout(t); },
    MutationObserver: MockObserver,
    ResizeObserver: MockObserver,
    IntersectionObserver: MockObserver,
    $: mockJQuery,
    jQuery: mockJQuery,
    navigator: { userAgent: ua, platform: 'Win32', language: 'zh-CN', languages: ['zh-CN'] },
    screen: { width: 1920, height: 1080, availWidth: 1920, availHeight: 1080 },
    innerWidth: 1280,
    innerHeight: 720,
    atob: polyfillAtob,
    btoa: polyfillBtoa,
    setTimeout(fn, ms) {
      const t = setTimeout(() => { try { if (typeof fn === 'function') fn(); } catch (e) {} }, Math.min(Number(ms) || 0, 800));
      timers.push(t);
      return t;
    },
    clearTimeout(t) { clearTimeout(t); },
    setInterval() { return 0; },
    clearInterval() {},
    XMLHttpRequest: MockXHR,
    fetch: mockFetch,
    Artplayer: MockPlayer,
    DPlayer: MockPlayer,
    Hls: MockHls,
    Player: MockPlayer,
    XGPlayer: MockPlayer,
    MuiPlayer: MockPlayer,
    TCPlayer: MockPlayer,
    LePlayer: MockPlayer,
    flvjs: mockFlv,
    mpegts: mockFlv,
    videojs: MockPlayer,
    jwplayer: () => ({ setup(c) { scanObjectForMedia(c, 0, true); return this; }, on() { return this; } }),
    Aliplayer: MockPlayer,
    Plyr: MockPlayer,
    ckplayer: MockPlayer,
    localStorage: { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } },
    sessionStorage: { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } },
    console: { log() {}, warn() {}, error() {}, info() {} },
    alert() {},
    confirm() { return true; },
    addEventListener(ev, fn) {
      if (ev === 'load' && typeof fn === 'function') {
        timers.push(setTimeout(() => { try { fn(); } catch (e) {} }, 10));
      }
    },
    removeEventListener() {}
  };
  win.window = win;
  win.self = win;
  win.top = win;
  win.parent = win;
  win.globalThis = win;
  win.module = undefined;
  win.exports = undefined;
  win.define = undefined;

  function cleanup() {
    for (let i = 0; i < timers.length; i++) clearTimeout(timers[i]);
    timers.length = 0;
  }

  return { win: win, captured: captured, cleanup: cleanup, reqHeaders: reqHeaders };
}

export async function executeHtmlInSandbox(html, pageUrl, opts) {
  const rawHtml = String(html || '');
  if (!rawHtml) return { ok: false, urls: [], iframes: [] };
  const sb = createBrowserSandbox(rawHtml, pageUrl, opts);
  const scripts = parseScripts(rawHtml, pageUrl);
  const blocks = [];
  let extCount = 0;

  for (let i = 0; i < scripts.length; i++) {
    const sc = scripts[i];
    if (sc.type === 'inline') {
      blocks.push(sc.code);
    } else if (sc.src && !SKIP_SCRIPT_RE.test(sc.src) && extCount < 8) {
      extCount++;
      if (/crypto-js/i.test(sc.src)) {
        if (!CACHED_CRYPTO_JS) {
          const cjBody = await fetchScriptWithCache(sc.src, sb.reqHeaders);
          if (cjBody) evalCryptoJsOnce(cjBody);
        }
        if (CACHED_CRYPTO_JS) {
          sb.win.CryptoJS = CACHED_CRYPTO_JS;
          continue;
        }
      }
      const body = await fetchScriptWithCache(sc.src, sb.reqHeaders);
      if (body) blocks.push(body);
    }
  }

  const SB_PARAM_NAMES = [
    'window', 'self', 'top', 'parent', 'frames',
    'document', 'location', 'URL', 'URLSearchParams', 'navigator', 'screen', 'history',
    'performance', 'requestAnimationFrame', 'cancelAnimationFrame',
    'MutationObserver', 'ResizeObserver', 'IntersectionObserver',
    'localStorage', 'sessionStorage', 'getComputedStyle',
    'innerWidth', 'innerHeight', 'atob', 'btoa',
    'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
    'XMLHttpRequest', 'fetch', '$', 'jQuery',
    'Artplayer', 'DPlayer', 'Hls', 'Player', 'XGPlayer', 'MuiPlayer', 'TCPlayer', 'LePlayer',
    'flvjs', 'mpegts', 'videojs', 'jwplayer', 'Aliplayer', 'Plyr', 'ckplayer',
    'CryptoJS', 'console', '__onErr'
  ];
  const runInFastScope = (code) => {
    const args = SB_PARAM_NAMES.map((k) => sb.win[k]);
    const fn = new Function(...SB_PARAM_NAMES, code);
    return fn.apply(sb.win, args);
  };

  if (blocks.length) {
    const errs = [];
    sb.win.__onErr = (opts && typeof opts.onError === 'function') ? opts.onError : function (idx, err) {
      if (errs.length < 4) errs.push(idx + ':' + ((err && err.message) || String(err)));
    };
    const joined = blocks.map((b, idx) => 'try {\n' + b + '\n} catch (__e) { __onErr(' + idx + ', __e); }\n').join('\n');
    try {
      runInFastScope(joined);
    } catch (e) {
      sb.win.__onErr('join', e);
      for (let i = 0; i < blocks.length; i++) {
        try {
          runInFastScope(blocks[i]);
        } catch (e2) { sb.win.__onErr(i, e2); }
      }
    }
    sb._errs = errs;
  }

  const waitStart = Date.now();
  while (Date.now() - waitStart < 15500) {
    if (sb.captured.urls.length > 0) break;
    if (sb.captured.dynamicScripts.length > 0) {
      const ds = sb.captured.dynamicScripts.shift();
      try {
        const r = await httpGet(ds.src, { headers: sb.reqHeaders, timeout: 5000 });
        if (r && r.statusCode >= 200 && r.statusCode < 300 && typeof r.body === 'string' && r.body.length < 600000) {
          runInFastScope(r.body);
          if (ds.el && typeof ds.el.onload === 'function') ds.el.onload();
        }
      } catch (e) { /* 忽略 */ }
      continue;
    }
    if (sb.captured.pendingAsync <= 0 && Date.now() - waitStart >= 250) break;
    await new Promise((resolve) => setTimeout(resolve, 60));
  }

  sb.cleanup();
  if (!sb.captured.urls.length) {
    logWarn('[sandbox] miss url=' + String(pageUrl || '').slice(0, 72) + ' blocks=' + blocks.length + ' pend=' + sb.captured.pendingAsync + ' errs=' + (sb._errs ? sb._errs.join('; ') : ''));
  }
  return {
    ok: sb.captured.urls.length > 0,
    url: sb.captured.urls[0] || '',
    urls: sb.captured.urls.slice(),
    iframes: sb.captured.iframes.slice()
  };
}
