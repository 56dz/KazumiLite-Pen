// Kazumi 全量规则引擎与纯 HTTP/JS 视频流解析器（适配无 WebView 的词典笔 Falcon 运行时）
// 对齐 Predidit/Kazumi (ApiRuleStrategy / XPathRuleStrategy / M3u8Parser / decodeVideoSource)：
//   1) 完整 API 规则引擎：GET/POST + query/form/json body + variables 抽取 + @roadNumber/@episodeNumber + 空 roadsPath
//   2) 完整 XPath 引擎：| 并集、parent::/ancestor::/following-sibling::/preceding-sibling:: 轴、or/and/not()/text()/position()/last()
//   3) 全套流提取：MacCMS encrypt 0/1/2 (%u unescape + Base64) + playerconfig/player/<from>.js、iframe 查询串解码、
//      Packer eval(p,a,c,k,e,d) 解包、#EXTM3U 内容直嗅、Master M3U8 最优码率挑选、QuickJS 沙箱执行
import { httpGet, httpGetJson, httpPost, httpPostJson, httpProbeBytes, tryParseJson } from '../net.js';
import { KEYS, getJson, setJson, logWarn } from '../storage.js';
import { executeHtmlInSandbox, decodeEmbeddedMediaUrl } from './js_sandbox.js';

export const RULES_SHOP_GITCODE = 'https://raw.gitcode.com/gh_mirrors/ka/KazumiRules/raw/main/';
export const RULES_SHOP_GITHUB = 'https://raw.githubusercontent.com/Predidit/KazumiRules/main/';

const RULE_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';

// 同步 Predidit/KazumiRules 当前全部非废弃规则，开箱即用
export const BUILTIN_RULES = [
  {
    api: '9',
    type: 'anime',
    name: 'giriGiriLove',
    version: '2.7',
    enabled: true,
    muliSources: true,
    useNativePlayer: true,
    userAgent: '',
    baseURL: 'https://ani.girigirilove.com',
    referer: 'https://ani.girigirilove.com/',
    searchMode: 'api',
    chapterMode: 'api',
    searchApiConfig: {
      request: {
        method: 'GET',
        url: 'https://m3u8.girigirilove.com/api.php/Vod/get_list',
        query: { vod_name: '@keyword', offset: '0', limit: '24' }
      },
      listPath: '$.info.rows[*]',
      namePath: '$.vod_name',
      sourcePath: '$.vod_id',
      coverPath: '$.vod_pic',
      danmakuPath: '$.vod_pic_screenshot'
    },
    chapterApiConfig: {
      request: {
        method: 'GET',
        url: 'https://m3u8.girigirilove.com/api.php/Vod/get_detail',
        query: { vod_id: '@source' }
      },
      format: 'delimited',
      roadNamesPath: '$.info.vod_play_from',
      roadEpisodesPath: '$.info.vod_play_url',
      danmakuPath: '$.info.vod_pic_screenshot',
      roadSeparator: '$$$',
      episodeSeparator: '#',
      fieldSeparator: '$',
      episodePage: {
        url: 'https://pl.girigirilove.com/addons/aplyer/atom.php',
        query: { key: '0', url: '@episodeUrl' }
      }
    }
  },
  {
    api: '5',
    type: 'anime',
    name: 'AGE',
    version: '1.6',
    enabled: true,
    muliSources: true,
    useNativePlayer: true,
    userAgent: '',
    baseURL: 'https://www.agedm.io/',
    searchURL: 'https://www.agedm.io/search?query=@keyword',
    searchMode: 'xpath',
    chapterMode: 'xpath',
    searchList: '//div[2]/div/section/div/div/div/div',
    searchName: '//div/div[2]/h5/a',
    searchResult: '//div/div[2]/h5/a',
    chapterRoads: '//div[2]/div/section/div/div[2]/div[2]/div[2]/div',
    chapterResult: '//ul/li/a',
    referer: 'https://www.agedm.io/'
  },
  {
    api: '9',
    type: 'anime',
    name: 'dalvdm',
    version: '1.2',
    enabled: true,
    muliSources: true,
    useNativePlayer: true,
    userAgent: '',
    baseURL: 'https://www.sbdl.cc/',
    searchMode: 'api',
    chapterMode: 'xpath',
    searchApiConfig: {
      request: {
        method: 'GET',
        url: 'https://www.sbdl.cc/index.php/ajax/suggest',
        query: { mid: '1', wd: '@keyword' }
      },
      listPath: '$.list[*]',
      namePath: '$.name',
      sourcePath: '$.id',
      sourceTemplate: 'https://www.sbdl.cc/index.php/vod/detail/id/@source.html'
    },
    chapterRoads: "//div[starts-with(@id, 'playlist')][contains(@class, 'lists-box')]",
    chapterResult: ".//a[contains(@href, '/index.php/vod/play/')]",
    referer: 'https://www.sbdl.cc/'
  },
  {
    api: '4',
    type: 'anime',
    name: '7sefun',
    version: '1.3',
    enabled: true,
    muliSources: true,
    useNativePlayer: true,
    userAgent: '',
    baseURL: 'https://www.7sefun.top/',
    searchURL: 'https://www.7sefun.top/vodsearch/-------------.html?wd=@keyword',
    searchMode: 'xpath',
    chapterMode: 'xpath',
    searchList: "//div[contains(@class,'video')][contains(@class,'anim')]",
    searchName: "//div[@class='video-by']",
    searchResult: "//a[@class='video-wrapper']",
    chapterRoads: "//div[contains(@class,'vod-play-list-container')]",
    chapterResult: './/a',
    referer: 'https://www.7sefun.top/'
  },
  {
    api: '5',
    type: 'anime',
    name: 'DM84',
    version: '1.5',
    enabled: true,
    muliSources: true,
    useNativePlayer: true,
    userAgent: '',
    baseURL: 'https://dm84.top/',
    searchURL: 'https://dm84.top/s----------.html?wd=@keyword',
    searchMode: 'xpath',
    chapterMode: 'xpath',
    searchList: "//ul[@class='v_list']/li",
    searchName: "//a[@class='title']",
    searchResult: "//a[@class='title']",
    chapterRoads: "//div[@id='play_list']/ul",
    chapterResult: "//a[text()='1']/parent::li/a | //a[text()='1']/parent::li/following-sibling::li/a | //a[text()='1']/parent::li/preceding-sibling::li/a | //li/a",
    referer: 'https://dm84.top/'
  },
  {
    api: '10',
    type: 'anime',
    name: 'cyfz',
    version: '1.1',
    enabled: true,
    muliSources: true,
    useNativePlayer: true,
    userAgent: '',
    baseURL: 'https://www.cyfz.org',
    searchMode: 'api',
    chapterMode: 'api',
    searchApiConfig: {
      request: {
        method: 'GET',
        url: 'https://www.cyfz.org/index.php/ajax/suggest',
        query: { mid: '1', wd: '@keyword', limit: '30' }
      },
      listPath: '$.list[*]',
      namePath: '$.name',
      sourcePath: '$.id'
    },
    chapterApiConfig: {
      request: {
        method: 'GET',
        url: 'https://www.cyfz.org/api.php/app/video_detail',
        query: { id: '@source' }
      },
      format: 'delimited',
      roadNamesPath: '$.data.vod_play_from',
      roadEpisodesPath: '$.data.vod_play_url',
      roadSeparator: '$$$',
      episodeSeparator: '#',
      fieldSeparator: '$',
      episodePage: {
        url: 'https://www.cyfz.org/vodplay/@source-@episodeNumber-@roadNumber.html',
        query: {}
      }
    },
    referer: 'https://www.cyfz.org/'
  },
  {
    api: '5',
    type: 'anime',
    name: 'Fantuan',
    version: '3.0',
    enabled: true,
    muliSources: true,
    useNativePlayer: true,
    userAgent: '',
    baseURL: 'https://acgfta.com/',
    searchURL: 'https://acgfta.com/anime/search?q=@keyword',
    searchMode: 'xpath',
    chapterMode: 'xpath',
    searchList: "//div[contains(@class,'ft-poster')]",
    searchName: '//a',
    searchResult: '//a',
    chapterRoads: "//div[contains(@class,'ft-ep-pane')]",
    chapterResult: '//a',
    referer: 'https://acgfta.com/'
  },
  {
    api: '9',
    type: 'anime',
    name: 'mgnacg',
    version: '1.2',
    enabled: true,
    muliSources: true,
    useNativePlayer: true,
    userAgent: '',
    baseURL: 'https://www.mgnacg.com/media/',
    searchMode: 'api',
    chapterMode: 'xpath',
    searchApiConfig: {
      request: {
        method: 'GET',
        url: 'https://www.mgnacg.com/index.php/ajax/suggest',
        query: { mid: '1', wd: '@keyword' }
      },
      listPath: '$.list[*]',
      namePath: '$.name',
      sourcePath: '$.id'
    },
    chapterRoads: "//ul[@class='anthology-list-play size']",
    chapterResult: './/li/a',
    referer: 'https://www.mgnacg.com/'
  },
  {
    api: '9',
    type: 'anime',
    name: 'moonci',
    version: '1.1',
    enabled: true,
    muliSources: true,
    useNativePlayer: true,
    userAgent: '',
    baseURL: 'https://www.moonci.com/',
    searchMode: 'api',
    chapterMode: 'xpath',
    searchApiConfig: {
      request: {
        method: 'GET',
        url: 'https://www.moonci.com/index.php/ajax/suggest',
        query: { mid: '1', wd: '@keyword' }
      },
      listPath: '$.list[*]',
      namePath: '$.name',
      sourcePath: '$.id',
      sourceTemplate: 'https://www.moonci.com/anime/@source.html'
    },
    chapterRoads: "//div[contains(@class, 'hl-play-source')]//ul[contains(@class, 'hl-plays-list')]",
    chapterResult: ".//a[contains(@href, '/play/')]",
    referer: 'https://www.moonci.com/'
  },
  {
    api: '10',
    type: 'anime',
    name: 'xzh',
    version: '1.0',
    enabled: true,
    muliSources: true,
    useNativePlayer: true,
    userAgent: '',
    baseURL: 'https://xzhacg.com',
    searchURL: 'https://xzhacg.com/search/@keyword/',
    searchMode: 'xpath',
    chapterMode: 'xpath',
    searchList: "//div[@class='uk-animation-slide-bottom-small']",
    searchName: '//h3',
    searchResult: '//a',
    chapterRoads: "//div[@class='episode-grid']",
    chapterResult: "//button/ancestor::html//link[@rel='canonical'] | //a",
    referer: 'https://xzhacg.com/'
  },
  {
    api: '10',
    type: 'anime',
    name: 'zakoway',
    version: '1.2',
    enabled: true,
    muliSources: false,
    useNativePlayer: true,
    userAgent: '',
    baseURL: 'https://zakoway.com',
    searchMode: 'api',
    chapterMode: 'api',
    searchApiConfig: {
      request: {
        method: 'POST',
        url: 'https://api.bgmapi.com/v0/search/subjects',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        query: { limit: 30 },
        bodyType: 'json',
        body: { keyword: '@keyword', sort: 'match', filter: { type: [2] } }
      },
      listPath: '$.data[*]',
      namePath: '$.name_cn',
      sourcePath: '$.id',
      sourceTemplate: ''
    },
    chapterApiConfig: {
      request: {
        method: 'GET',
        url: 'https://api.bgmapi.com/v0/episodes',
        headers: { Accept: 'application/json' },
        query: { subject_id: '@source', type: 0, limit: 1000 }
      },
      format: 'nested',
      roadsPath: '',
      roadNamePath: '',
      episodesPath: '$.data[*]',
      episodeNamePath: '$.sort',
      episodeUrlPath: '$.sort',
      episodePage: {
        url: 'https://zakoway.com/subject/@source',
        query: { ep: '@episodeUrl' }
      }
    },
    referer: 'https://zakoway.com/'
  }
];

export function normalizeRule(raw) {
  if (!raw || typeof raw !== 'object' || !raw.name || raw.deprecated) return null;
  return {
    api: String(raw.api || '5'),
    type: String(raw.type || 'anime'),
    name: String(raw.name),
    version: String(raw.version || '1.0'),
    enabled: raw.enabled !== false,
    muliSources: raw.muliSources !== false,
    usePost: !!raw.usePost,
    useLegacyParser: !!raw.useLegacyParser,
    useNativePlayer: raw.useNativePlayer !== false,
    userAgent: String(raw.userAgent || ''),
    baseURL: String(raw.baseURL || raw.baseUrl || ''),
    searchURL: String(raw.searchURL || ''),
    searchMode: raw.searchMode === 'api' ? 'api' : 'xpath',
    chapterMode: raw.chapterMode === 'api' ? 'api' : 'xpath',
    searchList: String(raw.searchList || ''),
    searchName: String(raw.searchName || ''),
    searchResult: String(raw.searchResult || ''),
    chapterRoads: String(raw.chapterRoads || ''),
    chapterResult: String(raw.chapterResult || ''),
    referer: String(raw.referer || ''),
    searchApiConfig: raw.searchApiConfig || null,
    chapterApiConfig: raw.chapterApiConfig || null,
    probeStatus: raw.probeStatus ? String(raw.probeStatus) : '',
    probeReason: raw.probeReason ? String(raw.probeReason) : '',
    speedKBps: typeof raw.speedKBps === 'number' && isFinite(raw.speedKBps) ? Math.max(0, Math.round(raw.speedKBps)) : 0,
    latencyMs: typeof raw.latencyMs === 'number' && isFinite(raw.latencyMs) ? Math.max(0, Math.round(raw.latencyMs)) : 0,
    speedText: raw.speedText ? String(raw.speedText) : ''
  };
}

export async function loadRules() {
  const saved = await getJson(KEYS.rules, null);
  if (Array.isArray(saved) && saved.length > 0) {
    const out = [];
    const seen = {};
    for (let i = 0; i < saved.length; i++) {
      let r = normalizeRule(saved[i]);
      if (!r || seen[r.name]) continue;
      seen[r.name] = 1;
      const fresh = BUILTIN_RULES.find((b) => b.name === r.name);
      if (fresh && fresh.version !== r.version) {
        r = normalizeRule(Object.assign({}, fresh, {
          enabled: r.enabled,
          probeStatus: r.probeStatus,
          probeReason: r.probeReason,
          speedKBps: r.speedKBps,
          latencyMs: r.latencyMs,
          speedText: r.speedText
        }));
      }
      out.push(r);
    }
    // 补充新增的内置活跃规则
    for (let i = 0; i < BUILTIN_RULES.length; i++) {
      const b = BUILTIN_RULES[i];
      if (!seen[b.name]) out.push(normalizeRule(b));
    }
    if (out.length > 0) return out;
  }
  return BUILTIN_RULES.map((r) => normalizeRule(r));
}

export function saveRules(rules) {
  const clean = (Array.isArray(rules) ? rules : []).map(normalizeRule).filter(Boolean);
  return setJson(KEYS.rules, clean);
}

export async function fetchRuleShopIndex(mirrorMode) {
  const base = mirrorMode === 'github' ? RULES_SHOP_GITHUB : RULES_SHOP_GITCODE;
  try {
    const r = await httpGetJson(base + 'index.json', { timeout: 10000 });
    if (r.statusCode >= 200 && r.statusCode < 300 && Array.isArray(r.data)) {
      return { ok: true, items: r.data, base: base };
    }
  } catch (e) { /* try fallback */ }
  const fb = mirrorMode === 'github' ? RULES_SHOP_GITCODE : RULES_SHOP_GITHUB;
  try {
    const r2 = await httpGetJson(fb + 'index.json', { timeout: 10000 });
    if (r2.statusCode >= 200 && r2.statusCode < 300 && Array.isArray(r2.data)) {
      return { ok: true, items: r2.data, base: fb };
    }
  } catch (e2) { /* fail */ }
  return { ok: false, items: [], message: '无法获取规则仓库目录' };
}

export async function fetchRuleJson(name, mirrorMode) {
  const base = mirrorMode === 'github' ? RULES_SHOP_GITHUB : RULES_SHOP_GITCODE;
  const r = await httpGetJson(base + encodeURIComponent(name) + '.json', { timeout: 10000 });
  if (r.statusCode >= 200 && r.statusCode < 300 && r.data && typeof r.data === 'object') {
    const norm = normalizeRule(r.data);
    if (norm) return { ok: true, rule: norm };
  }
  return { ok: false, message: '规则下载失败(' + r.statusCode + ')' };
}

// ---------------- URL 拼接与模板替换（对齐 Kazumi episode_url.dart） ----------------
export function resolveUrl(base, rel) {
  const s = String(rel || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) {
    const bm = /^https:\/\/([^/]+)/i.exec(String(base || '').trim());
    const sm = /^http:\/\/([^/]+)(\/.*)?$/i.exec(s);
    if (bm && sm && bm[1].toLowerCase() === sm[1].toLowerCase()) {
      return 'https://' + sm[1] + (sm[2] || '');
    }
    return s;
  }
  if (s.indexOf('//') === 0) return 'https:' + s;
  const b = String(base || '').trim();
  if (!b) return s;
  const m = /^(https?:\/\/[^/]+)(\/.*)?$/i.exec(b);
  if (!m) return s;
  const origin = m[1];
  if (s.charAt(0) === '/') return origin + s;
  const bPath = m[2] || '/';
  const dir = bPath.slice(0, bPath.lastIndexOf('/') + 1);
  return origin + dir + s;
}

export function normalizeEpisodeUrl(baseUrl, rawUrl) {
  let u = resolveUrl(baseUrl, rawUrl);
  if (!u) return '';
  u = u.replace(/[?#]$/, '');
  return u;
}

function renderTemplate(tpl, vars) {
  let s = String(tpl || '');
  if (!vars) return s;
  // 按 key 长度降序替换，防止 @episode 误替换 @episodeNumber / @episodeUrl
  const keys = Object.keys(vars).sort((a, b) => b.length - a.length);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const token = '@' + k;
    const val = vars[k] == null ? '' : String(vars[k]);
    while (s.indexOf(token) >= 0) {
      s = s.replace(token, val);
    }
  }
  return s;
}

function renderDeep(val, vars) {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.charAt(0) === '@' && vars && Object.prototype.hasOwnProperty.call(vars, trimmed.slice(1))) {
      return vars[trimmed.slice(1)];
    }
    return renderTemplate(val, vars);
  }
  if (Array.isArray(val)) return val.map((x) => renderDeep(x, vars));
  if (val && typeof val === 'object') {
    const out = {};
    const ks = Object.keys(val);
    for (let i = 0; i < ks.length; i++) out[ks[i]] = renderDeep(val[ks[i]], vars);
    return out;
  }
  return val;
}

// ---------------- 受限 JSONPath 求值（支持 $.a.b[*].c 与 $[*]） ----------------
export function evalJsonPath(doc, expr) {
  if (doc == null || typeof expr !== 'string') return [];
  const e = expr.trim();
  if (!e || e.charAt(0) !== '$') return [];
  if (e === '$') return [doc];
  const tokens = [];
  let i = 1;
  while (i < e.length) {
    if (e.charAt(i) === '.') {
      i++;
      let end = i;
      while (end < e.length && e.charAt(end) !== '.' && e.charAt(end) !== '[') end++;
      if (end > i) tokens.push({ type: 'prop', key: e.slice(i, end) });
      i = end;
    } else if (e.charAt(i) === '[') {
      const close = e.indexOf(']', i + 1);
      if (close < 0) break;
      const inner = e.slice(i + 1, close).trim();
      if (inner === '*') tokens.push({ type: 'all' });
      else if (/^\d+$/.test(inner)) tokens.push({ type: 'idx', idx: parseInt(inner, 10) });
      else tokens.push({ type: 'prop', key: inner.replace(/^['"]|['"]$/g, '') });
      i = close + 1;
    } else {
      break;
    }
  }
  let cur = [doc];
  for (let t = 0; t < tokens.length; t++) {
    const tk = tokens[t];
    const next = [];
    for (let k = 0; k < cur.length; k++) {
      const node = cur[k];
      if (node == null) continue;
      if (tk.type === 'all') {
        if (Array.isArray(node)) {
          for (let j = 0; j < node.length; j++) next.push(node[j]);
        }
      } else if (tk.type === 'idx') {
        if (Array.isArray(node) && tk.idx < node.length) next.push(node[tk.idx]);
      } else if (tk.type === 'prop') {
        if (typeof node === 'object' && !Array.isArray(node) && node[tk.key] !== undefined) {
          next.push(node[tk.key]);
        }
      }
    }
    cur = next;
  }
  return cur;
}

export function evalJsonFirst(doc, expr) {
  const arr = evalJsonPath(doc, expr);
  return arr.length > 0 ? arr[0] : null;
}

// ---------------- 增强 HTML 树解析 & 完整 XPath 子集求值 ----------------
export function decodeHtmlEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => {
      const cp = parseInt(n, 10);
      return cp > 0 && cp < 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => {
      const cp = parseInt(h, 16);
      return cp > 0 && cp < 0x10ffff ? String.fromCodePoint(cp) : '';
    });
}

const VOID_TAGS = {
  area: 1, base: 1, br: 1, col: 1, embed: 1, hr: 1, img: 1, input: 1,
  link: 1, meta: 1, param: 1, source: 1, track: 1, wbr: 1
};

export function parseHtmlTree(html) {
  const root = { tag: '#root', attrs: {}, text: '', children: [], parent: null };
  const stack = [root];
  const src = String(html || '');
  let pos = 0;
  const n = src.length;
  while (pos < n) {
    const lt = src.indexOf('<', pos);
    if (lt < 0) {
      const tail = decodeHtmlEntities(src.slice(pos));
      if (tail) stack[stack.length - 1].children.push({ tag: '#text', text: tail, attrs: {}, children: [], parent: stack[stack.length - 1] });
      break;
    }
    if (lt > pos) {
      const txt = decodeHtmlEntities(src.slice(pos, lt));
      if (txt) stack[stack.length - 1].children.push({ tag: '#text', text: txt, attrs: {}, children: [], parent: stack[stack.length - 1] });
    }
    if (src.slice(lt, lt + 4) === '<!--') {
      const endC = src.indexOf('-->', lt + 4);
      pos = endC < 0 ? n : endC + 3;
      continue;
    }
    if (src.charAt(lt + 1) === '!' || src.charAt(lt + 1) === '?') {
      const gt = src.indexOf('>', lt + 2);
      pos = gt < 0 ? n : gt + 1;
      continue;
    }
    const gt = src.indexOf('>', lt + 1);
    if (gt < 0) break;
    const rawTag = src.slice(lt + 1, gt).trim();
    pos = gt + 1;
    if (!rawTag) continue;
    if (rawTag.charAt(0) === '/') {
      const closeName = rawTag.slice(1).trim().toLowerCase();
      for (let k = stack.length - 1; k >= 1; k--) {
        if (stack[k].tag === closeName) {
          stack.length = k;
          break;
        }
      }
      continue;
    }
    const selfClose = rawTag.charAt(rawTag.length - 1) === '/';
    const body = selfClose ? rawTag.slice(0, -1).trim() : rawTag;
    const sp = body.search(/[\s/]/);
    const tagName = (sp < 0 ? body : body.slice(0, sp)).toLowerCase();
    const attrStr = sp < 0 ? '' : body.slice(sp);
    const attrs = {};
    const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      const key = am[1].toLowerCase();
      const val = am[2] !== undefined ? am[2] : am[3] !== undefined ? am[3] : am[4] !== undefined ? am[4] : '';
      attrs[key] = decodeHtmlEntities(val);
    }
    const parentEl = stack[stack.length - 1];
    const el = { tag: tagName, attrs: attrs, text: '', children: [], parent: parentEl };
    parentEl.children.push(el);
    if (tagName === 'script' || tagName === 'style') {
      if (!selfClose) {
        const endRe = new RegExp('</' + tagName + '\\s*>', 'i');
        const em = endRe.exec(src.slice(pos));
        if (em) {
          el.text = src.slice(pos, pos + em.index);
          pos += em.index + em[0].length;
        } else {
          pos = n;
        }
      }
      continue;
    }
    if (!selfClose && !VOID_TAGS[tagName]) {
      stack.push(el);
    }
  }
  return root;
}

export function nodeText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.tag === '#text') return node.text || '';
  let out = '';
  for (let i = 0; i < node.children.length; i++) {
    const ch = node.children[i];
    if (ch.tag === 'script' || ch.tag === 'style') continue;
    out += nodeText(ch);
  }
  return out.replace(/\s+/g, ' ').trim();
}

function collectDescendantsLocal(node, out) {
  if (!node || !node.children) return;
  for (let i = 0; i < node.children.length; i++) {
    const ch = node.children[i];
    out.push(ch);
    collectDescendantsLocal(ch, out);
  }
}

function isPlaceholderCover(u) {
  const s = String(u || '').trim();
  if (!s || s.indexOf('data:image') === 0) return true;
  if (/(?:spacer|loading|grey\.gif|blank\.gif|default_cover|no_?pic|avatar|logo\.png|favicon\.ico)/i.test(s)) return true;
  return false;
}

export function normalizeRuleCoverUrl(rawUrl, baseUrl) {
  const u = resolveUrl(baseUrl, rawUrl);
  if (!u || !/^https?:\/\//i.test(u) || isPlaceholderCover(u)) return '';
  if (/\.webp(?:[?#]|$)/i.test(u)) {
    const m = /^https?:\/\/([^/]+)(\/[^?#]*)?([?#].*)?$/i.exec(u);
    if (m) {
      const src = m[1] + (m[2] || '') + (m[3] || '');
      return 'https://wsrv.nl/?url=' + encodeURIComponent(src) + '&w=360&output=jpg';
    }
  }
  return u;
}

function pickImgAttr(attrs) {
  if (!attrs || typeof attrs !== 'object') return '';
  const keys = ['data-original', 'data-src', 'data-lazy-src', 'lay-src', 'data-echo', 'data-url', 'src'];
  for (let i = 0; i < keys.length; i++) {
    const v = String(attrs[keys[i]] || '').trim();
    if (v && !isPlaceholderCover(v)) return v;
  }
  return '';
}

function extractCoverFromNode(node, baseUrl) {
  if (!node || typeof node !== 'object') return '';
  const all = [node];
  collectDescendantsLocal(node, all);
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (!el || !el.attrs) continue;
    if (el.tag === 'img') {
      const raw = pickImgAttr(el.attrs);
      const u = normalizeRuleCoverUrl(raw, baseUrl);
      if (u) return u;
    }
  }
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (!el || !el.attrs) continue;
    const lazy = el.attrs['data-original'] || el.attrs['data-src'] || el.attrs['data-bg'] || '';
    if (lazy) {
      const u = normalizeRuleCoverUrl(lazy, baseUrl);
      if (u) return u;
    }
    const style = String(el.attrs.style || '');
    const bm = /background(?:-image)?\s*:\s*url\(\s*['"]?([^'")]+)['"]?\s*\)/i.exec(style);
    if (bm && bm[1]) {
      const u = normalizeRuleCoverUrl(bm[1], baseUrl);
      if (u) return u;
    }
  }
  return '';
}

const CN_SEASON_DIGITS = { '一': '1', '二': '2', '三': '3', '四': '4', '五': '5', '六': '6', '七': '7', '八': '8', '九': '9', '十': '10' };

export function normalizeAnimeTitleKey(name) {
  let s = String(name || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  s = s.replace(/[\[\(【（][^\]\)】）]*(?:无修|未删减|bd|1080p|720p|4k|简中|繁中|中字|国语|粤语|日配|生肉|熟肉|高清|全集|更新)[^\]\)】）]*[\]\)】）]/gi, '');
  s = s.replace(/第([一二三四五六七八九十])([季期部])/g, (_, d, u) => '第' + (CN_SEASON_DIGITS[d] || d) + u);
  s = s.replace(/season\s*(\d+)/gi, '第$1季');
  s = s.replace(/[\s\u3000:：!！?？·・—\-_~～,，.。/\\'"`「」『』【】\[\]\(\)（）]+/g, '');
  return s || String(name || '').trim().toLowerCase();
}

function isBetterCover(cand, cur) {
  if (!cand) return false;
  if (!cur) return true;
  const candProxied = cand.indexOf('https://wsrv.nl/') === 0;
  const curProxied = cur.indexOf('https://wsrv.nl/') === 0;
  if (!candProxied && curProxied) return true;
  return false;
}

export function mergeSearchHits(hits, rulesOrder, keyword) {
  const list = Array.isArray(hits) ? hits : [];
  const orderMap = {};
  if (Array.isArray(rulesOrder)) {
    for (let i = 0; i < rulesOrder.length; i++) {
      if (rulesOrder[i] && rulesOrder[i].name) orderMap[rulesOrder[i].name] = i;
    }
  }
  const groups = [];
  const byKey = {};
  for (let i = 0; i < list.length; i++) {
    const h = list[i];
    if (!h || !h.name || !h.src || !h.rule) continue;
    const key = normalizeAnimeTitleKey(h.name);
    if (!key) continue;
    let g = byKey[key];
    if (!g) {
      g = {
        key: key,
        id: 0,
        name: h.name,
        nameCn: h.name,
        cover: h.cover || '',
        sources: [],
        _seenSrc: {}
      };
      byKey[key] = g;
      groups.push(g);
    } else {
      if (isBetterCover(h.cover, g.cover)) g.cover = h.cover;
      if (h.name.length < g.name.length && h.name.length >= 2) {
        g.name = h.name;
        g.nameCn = h.name;
      }
    }
    const srcKey = h.ruleName + '::' + h.src;
    if (!g._seenSrc[srcKey]) {
      g._seenSrc[srcKey] = 1;
      g.sources.push({
        key: srcKey,
        label: h.ruleName,
        rule: h.rule,
        src: h.src,
        roads: null,
        speedKBps: (h.rule && h.rule.speedKBps) || 0,
        latencyMs: (h.rule && h.rule.latencyMs) || 0,
        speedText: (h.rule && h.rule.speedText) || ''
      });
    }
  }

  const kwKey = normalizeAnimeTitleKey(keyword || '');
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    delete g._seenSrc;
    g.sources.sort((a, b) => {
      const oa = orderMap[a.label] !== undefined ? orderMap[a.label] : 999;
      const ob = orderMap[b.label] !== undefined ? orderMap[b.label] : 999;
      return oa - ob;
    });
  }
  groups.sort((a, b) => {
    if (kwKey) {
      const aExact = a.key === kwKey ? 2 : (a.key.indexOf(kwKey) === 0 ? 1 : 0);
      const bExact = b.key === kwKey ? 2 : (b.key.indexOf(kwKey) === 0 ? 1 : 0);
      if (aExact !== bExact) return bExact - aExact;
    }
    if (b.sources.length !== a.sources.length) return b.sources.length - a.sources.length;
    const ac = a.cover ? 1 : 0;
    const bc = b.cover ? 1 : 0;
    if (bc !== ac) return bc - ac;
    return String(a.name).localeCompare(String(b.name));
  });
  return groups;
}

function splitTopLevel(str, delimRe) {
  const out = [];
  let quote = '';
  let paren = 0;
  let bracket = 0;
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charAt(i);
    if (quote) {
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(') { paren++; continue; }
    if (ch === ')' && paren > 0) { paren--; continue; }
    if (ch === '[') { bracket++; continue; }
    if (ch === ']' && bracket > 0) { bracket--; continue; }
    if (paren === 0 && bracket === 0) {
      delimRe.lastIndex = i;
      const m = delimRe.exec(str);
      if (m && m.index === i) {
        out.push(str.slice(start, i));
        i += m[0].length - 1;
        start = i + 1;
      }
    }
  }
  out.push(str.slice(start));
  return out;
}

function evalSinglePredicate(node, pred, siblingIndex, siblingTotal) {
  const p = pred.trim();
  if (!p) return true;

  // 支持顶层 or / and 逻辑组合
  const orParts = splitTopLevel(p, /\s+or\s+/gi);
  if (orParts.length > 1) {
    return orParts.some((part) => evalSinglePredicate(node, part, siblingIndex, siblingTotal));
  }
  const andParts = splitTopLevel(p, /\s+and\s+/gi);
  if (andParts.length > 1) {
    return andParts.every((part) => evalSinglePredicate(node, part, siblingIndex, siblingTotal));
  }

  // 支持 not(...)
  if (/^not\s*\(([\s\S]+)\)$/i.test(p)) {
    const inner = p.replace(/^not\s*\(/i, '').slice(0, -1);
    return !evalSinglePredicate(node, inner, siblingIndex, siblingTotal);
  }

  // 数字索引 / position() / last()
  if (/^\d+$/.test(p)) return siblingIndex === parseInt(p, 10);
  if (p === 'last()') return siblingIndex === siblingTotal;
  let m = /^position\(\)\s*([=<>!]+)\s*(\d+)$/.exec(p);
  if (m) {
    const v = parseInt(m[2], 10);
    if (m[1] === '=') return siblingIndex === v;
    if (m[1] === '!=') return siblingIndex !== v;
    if (m[1] === '>') return siblingIndex > v;
    if (m[1] === '>=') return siblingIndex >= v;
    if (m[1] === '<') return siblingIndex < v;
    if (m[1] === '<=') return siblingIndex <= v;
  }

  m = /^contains\(@([a-zA-Z0-9_:-]+)\s*,\s*['"]([^'"]*)['"]\)$/.exec(p);
  if (m) {
    const av = String((node.attrs && node.attrs[m[1].toLowerCase()]) || '');
    return av.indexOf(m[2]) >= 0;
  }
  m = /^starts-with\(@([a-zA-Z0-9_:-]+)\s*,\s*['"]([^'"]*)['"]\)$/.exec(p);
  if (m) {
    const av = String((node.attrs && node.attrs[m[1].toLowerCase()]) || '');
    return av.indexOf(m[2]) === 0;
  }
  m = /^@([a-zA-Z0-9_:-]+)\s*=\s*['"]([^'"]*)['"]$/.exec(p);
  if (m) {
    const av = String((node.attrs && node.attrs[m[1].toLowerCase()]) || '');
    return av === m[2];
  }
  m = /^@([a-zA-Z0-9_:-]+)\s*!=\s*['"]([^'"]*)['"]$/.exec(p);
  if (m) {
    const av = String((node.attrs && node.attrs[m[1].toLowerCase()]) || '');
    return av !== m[2];
  }
  m = /^@([a-zA-Z0-9_:-]+)$/.exec(p);
  if (m) {
    return !!(node.attrs && node.attrs[m[1].toLowerCase()] !== undefined);
  }
  m = /^(?:text\(\)|\.|normalize-space\((?:text\(\)|\.)?\))\s*=\s*['"]([^'"]*)['"]$/.exec(p);
  if (m) {
    return nodeText(node) === m[1];
  }
  m = /^contains\((?:text\(\)|\.|normalize-space\((?:text\(\)|\.)?\))\s*,\s*['"]([^'"]*)['"]\)$/.exec(p);
  if (m) {
    return nodeText(node).indexOf(m[1]) >= 0;
  }
  return true;
}

function matchPredicates(node, preds, siblingIndex, siblingTotal) {
  for (let i = 0; i < preds.length; i++) {
    if (!evalSinglePredicate(node, preds[i], siblingIndex, siblingTotal || siblingIndex)) return false;
  }
  return true;
}

function parseXPathStep(stepStr) {
  const preds = [];
  let i = 0;
  while (i < stepStr.length && stepStr.charAt(i) !== '[') i++;
  const head = stepStr.slice(0, i).trim();
  while (i < stepStr.length) {
    if (stepStr.charAt(i) === '[') {
      let depth = 1;
      let j = i + 1;
      while (j < stepStr.length && depth > 0) {
        if (stepStr.charAt(j) === '[') depth++;
        else if (stepStr.charAt(j) === ']') depth--;
        j++;
      }
      preds.push(stepStr.slice(i + 1, j - 1));
      i = j;
    } else {
      i++;
    }
  }
  let explicitAxis = '';
  let name = head;
  const axIdx = head.indexOf('::');
  if (axIdx > 0) {
    explicitAxis = head.slice(0, axIdx).trim().toLowerCase();
    name = head.slice(axIdx + 2).trim();
  }
  return { explicitAxis: explicitAxis, name: name, preds: preds };
}

function splitXPathSteps(expr) {
  let s = String(expr || '').trim();
  if (!s || s === '//') return [];
  if (s.indexOf('./') === 0) s = s.slice(1);
  if (s === '.') return [{ axis: 'self', name: '.', preds: [] }];
  const steps = [];
  let i = 0;
  while (i < s.length) {
    let axis = 'child';
    if (s.slice(i, i + 2) === '//') {
      axis = 'desc';
      i += 2;
    } else if (s.charAt(i) === '/') {
      axis = 'child';
      i += 1;
    }
    let bracket = 0;
    let quote = '';
    const start = i;
    while (i < s.length) {
      const ch = s.charAt(i);
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '[') {
        bracket++;
      } else if (ch === ']') {
        if (bracket > 0) bracket--;
      } else if (ch === '/' && bracket === 0) {
        break;
      }
      i++;
    }
    const raw = s.slice(start, i);
    if (raw) {
      const parsed = parseXPathStep(raw);
      steps.push({
        axis: parsed.explicitAxis || axis,
        name: parsed.name,
        preds: parsed.preds
      });
    }
  }
  return steps;
}

function collectDescendants(node, out) {
  for (let i = 0; i < node.children.length; i++) {
    const ch = node.children[i];
    if (ch.tag === '#text') continue;
    out.push(ch);
    collectDescendants(ch, out);
  }
}

function evalSingleXPath(rootNode, expr) {
  const steps = splitXPathSteps(expr);
  if (!steps.length) return [];
  let current = [rootNode];
  for (let s = 0; s < steps.length; s++) {
    const st = steps[s];
    if (st.axis === 'self' || st.name === '.') continue;
    if (st.name === '..' || st.axis === 'parent') {
      const wantTag = st.axis === 'parent' ? st.name.toLowerCase() : '*';
      const nextP = [];
      const seenP = new Set();
      for (let c = 0; c < current.length; c++) {
        const p = current[c] && current[c].parent;
        if (!p || p.tag === '#root') continue;
        if (wantTag !== '*' && p.tag !== wantTag) continue;
        if (matchPredicates(p, st.preds, 1, 1) && !seenP.has(p)) {
          seenP.add(p);
          nextP.push(p);
        }
      }
      current = nextP;
      continue;
    }
    if (st.axis === 'ancestor') {
      const wantTag = st.name.toLowerCase();
      const nextA = [];
      const seenA = new Set();
      for (let c = 0; c < current.length; c++) {
        let p = current[c] && current[c].parent;
        while (p && p.tag !== '#root') {
          if ((wantTag === '*' || p.tag === wantTag) && matchPredicates(p, st.preds, 1, 1) && !seenA.has(p)) {
            seenA.add(p);
            nextA.push(p);
          }
          p = p.parent;
        }
      }
      current = nextA;
      continue;
    }
    if (st.axis === 'following-sibling' || st.axis === 'preceding-sibling') {
      const wantTag = st.name.toLowerCase();
      const isFollow = st.axis === 'following-sibling';
      const nextS = [];
      const seenS = new Set();
      for (let c = 0; c < current.length; c++) {
        const node = current[c];
        const p = node && node.parent;
        if (!p || !Array.isArray(p.children)) continue;
        const pos = p.children.indexOf(node);
        if (pos < 0) continue;
        const cands = [];
        if (isFollow) {
          for (let k = pos + 1; k < p.children.length; k++) {
            const ch = p.children[k];
            if (ch.tag !== '#text' && (wantTag === '*' || ch.tag === wantTag)) cands.push(ch);
          }
        } else {
          for (let k = pos - 1; k >= 0; k--) {
            const ch = p.children[k];
            if (ch.tag !== '#text' && (wantTag === '*' || ch.tag === wantTag)) cands.push(ch);
          }
        }
        for (let k = 0; k < cands.length; k++) {
          if (matchPredicates(cands[k], st.preds, k + 1, cands.length) && !seenS.has(cands[k])) {
            seenS.add(cands[k]);
            nextS.push(cands[k]);
          }
        }
      }
      current = nextS;
      continue;
    }
    if (st.name === 'text()') {
      return current.map((n) => nodeText(n)).filter(Boolean);
    }
    if (st.name.charAt(0) === '@') {
      const attrName = st.name.slice(1).toLowerCase();
      return current.map((n) => (n.attrs && n.attrs[attrName]) || '').filter(Boolean);
    }
    const wantTag = st.name.toLowerCase();
    const next = [];
    const seen = new Set();
    for (let c = 0; c < current.length; c++) {
      const base = current[c];
      if (!base || typeof base === 'string' || !Array.isArray(base.children)) continue;
      if (st.axis === 'desc' || st.axis === 'descendant') {
        const all = [];
        collectDescendants(base, all);
        const parentMap = new Map();
        const totalMap = new Map();
        const markChildren = (p) => {
          const counts = {};
          for (let k = 0; k < p.children.length; k++) {
            const ch = p.children[k];
            if (ch.tag === '#text') continue;
            counts[ch.tag] = (counts[ch.tag] || 0) + 1;
            parentMap.set(ch, counts[ch.tag]);
          }
          for (let k = 0; k < p.children.length; k++) {
            const ch = p.children[k];
            if (ch.tag === '#text') continue;
            totalMap.set(ch, counts[ch.tag]);
            markChildren(ch);
          }
        };
        markChildren(base);
        for (let k = 0; k < all.length; k++) {
          const cand = all[k];
          if (wantTag !== '*' && cand.tag !== wantTag) continue;
          const idx = parentMap.get(cand) || 1;
          const tot = totalMap.get(cand) || idx;
          if (matchPredicates(cand, st.preds, idx, tot) && !seen.has(cand)) {
            seen.add(cand);
            next.push(cand);
          }
        }
      } else {
        const cands = [];
        for (let k = 0; k < base.children.length; k++) {
          const cand = base.children[k];
          if (cand.tag === '#text') continue;
          if (wantTag !== '*' && cand.tag !== wantTag) continue;
          cands.push(cand);
        }
        for (let k = 0; k < cands.length; k++) {
          if (matchPredicates(cands[k], st.preds, k + 1, cands.length) && !seen.has(cands[k])) {
            seen.add(cands[k]);
            next.push(cands[k]);
          }
        }
      }
    }
    current = next;
  }
  return current;
}

export function evalXPathNodes(rootNode, expr) {
  if (!rootNode || !expr) return [];
  const branches = splitTopLevel(String(expr), /\|/g);
  if (branches.length === 1) return evalSingleXPath(rootNode, branches[0]);
  const out = [];
  const seen = new Set();
  for (let i = 0; i < branches.length; i++) {
    const b = branches[i].trim();
    if (!b) continue;
    const part = evalSingleXPath(rootNode, b);
    for (let j = 0; j < part.length; j++) {
      if (!seen.has(part[j])) {
        seen.add(part[j]);
        out.push(part[j]);
      }
    }
  }
  return out;
}

function readXPathText(node, expr) {
  const res = evalXPathNodes(node, expr);
  if (!res.length) return '';
  const first = res[0];
  return typeof first === 'string' ? first.trim() : nodeText(first);
}

function readXPathHref(node, expr) {
  const res = evalXPathNodes(node, expr);
  if (!res.length) return '';
  const first = res[0];
  if (typeof first === 'string') return first.trim();
  return String((first.attrs && (first.attrs.href || first.attrs['data-url'] || first.attrs.src)) || '').trim();
}

// ---------------- 搜索 & 章节解析（对齐 Kazumi ApiRuleStrategy & XPathRuleStrategy） ----------------
function encodeFormObj(obj) {
  const parts = [];
  const ks = Object.keys(obj || {});
  for (let i = 0; i < ks.length; i++) {
    parts.push(encodeURIComponent(ks[i]) + '=' + encodeURIComponent(String(obj[ks[i]] == null ? '' : obj[ks[i]])));
  }
  return parts.join('&');
}

function buildQueryUrl(baseUrl, queryObj, vars) {
  const q = renderDeep(queryObj || {}, vars);
  const qs = encodeFormObj(q);
  if (!qs) return baseUrl;
  return baseUrl + (baseUrl.indexOf('?') >= 0 ? '&' : '?') + qs;
}

function ruleHeaders(rule) {
  const h = { 'User-Agent': (rule && rule.userAgent) || RULE_UA };
  if (rule && rule.referer) h.Referer = rule.referer;
  return h;
}

async function execApiRequest(reqCfg, vars, rule) {
  const method = String((reqCfg && reqCfg.method) || 'GET').toUpperCase();
  const baseHeaders = Object.assign({}, ruleHeaders(rule), renderDeep((reqCfg && reqCfg.headers) || {}, vars));
  const rawUrl = renderTemplate((reqCfg && reqCfg.url) || '', vars);
  const urlWithQuery = buildQueryUrl(rawUrl, reqCfg && reqCfg.query, vars);
  if (method === 'POST') {
    const bodyType = String((reqCfg && reqCfg.bodyType) || 'json').toLowerCase();
    if (bodyType === 'none') {
      const r = await httpPost(urlWithQuery, '', { headers: baseHeaders, timeout: 15000 });
      return { statusCode: r.statusCode, data: tryParseJson(r.body), body: r.body };
    }
    if (bodyType === 'form') {
      const formBody = encodeFormObj(renderDeep((reqCfg && reqCfg.body) || {}, vars));
      const hdrs = Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded' }, baseHeaders);
      const r = await httpPost(urlWithQuery, formBody, { headers: hdrs, timeout: 15000 });
      return { statusCode: r.statusCode, data: tryParseJson(r.body), body: r.body };
    }
    const bodyObj = renderDeep((reqCfg && reqCfg.body) || {}, vars);
    return httpPostJson(urlWithQuery, bodyObj, { headers: baseHeaders, timeout: 15000 });
  }
  return httpGetJson(urlWithQuery, { headers: baseHeaders, timeout: 15000 });
}

export async function searchByRule(rule, keyword) {
  const kw = String(keyword || '').trim();
  if (!rule || !kw) return { ok: false, ruleName: rule ? rule.name : '', items: [], message: '参数无效' };
  try {
    if (rule.searchMode === 'api' && rule.searchApiConfig) {
      const cfg = rule.searchApiConfig;
      const r = await execApiRequest(cfg.request, { keyword: kw }, rule);
      if (!(r.statusCode >= 200 && r.statusCode < 300) || !r.data) {
        return { ok: false, ruleName: rule.name, items: [], message: 'HTTP ' + r.statusCode };
      }
      const rows = evalJsonPath(r.data, cfg.listPath || '$.data[*]');
      const items = [];
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        let name = String(evalJsonFirst(row, cfg.namePath || '$.name') || '').trim();
        if (!name && row && typeof row === 'object') {
          name = String(row.name || row.name_cn || row.vod_name || row.title || '').trim();
        }
        const srcRaw = evalJsonFirst(row, cfg.sourcePath || '$.id');
        if (!name || srcRaw == null || srcRaw === '') continue;
        const src = cfg.sourceTemplate
          ? renderTemplate(cfg.sourceTemplate, { source: encodeURIComponent(String(srcRaw)) })
          : String(srcRaw);
        const danmakuRaw = cfg.danmakuPath ? String(evalJsonFirst(row, cfg.danmakuPath) || '') : '';
        const rawCover = (cfg.coverPath ? evalJsonFirst(row, cfg.coverPath) : '') ||
          (row && typeof row === 'object' ? (row.vod_pic || row.pic || row.cover || row.thumb || row.poster || '') : '');
        items.push({
          ruleName: rule.name,
          name: name,
          src: src,
          cover: normalizeRuleCoverUrl(rawCover, rule.baseURL),
          danmakuHint: danmakuRaw
        });
      }
      return { ok: true, ruleName: rule.name, items: items };
    }

    // XPath HTML 搜索（支持 usePost 表单 POST，与 Kazumi XPathRuleStrategy 一致）
    const renderedUrl = renderTemplate(rule.searchURL, { keyword: encodeURIComponent(kw) });
    let r;
    if (rule.usePost && renderedUrl.indexOf('?') >= 0) {
      const qIdx = renderedUrl.indexOf('?');
      const postUrl = renderedUrl.slice(0, qIdx);
      const postBody = renderedUrl.slice(qIdx + 1);
      const hdrs = Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded' }, ruleHeaders(rule));
      r = await httpPost(postUrl, postBody, { headers: hdrs, timeout: 15000 });
    } else {
      r = await httpGet(renderedUrl, { headers: ruleHeaders(rule), timeout: 15000 });
    }
    if (!(r.statusCode >= 200 && r.statusCode < 300) || !r.body) {
      return { ok: false, ruleName: rule.name, items: [], message: 'HTTP ' + r.statusCode };
    }
    const tree = parseHtmlTree(r.body);
    const nodes = evalXPathNodes(tree, rule.searchList);
    const items = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const name = readXPathText(n, rule.searchName || '.');
      const href = readXPathHref(n, rule.searchResult || '.');
      if (!name || !href) continue;
      items.push({
        ruleName: rule.name,
        name: name,
        src: resolveUrl(rule.baseURL, href),
        cover: extractCoverFromNode(n, rule.baseURL)
      });
    }
    return { ok: true, ruleName: rule.name, items: items };
  } catch (e) {
    logWarn('[rules] search ' + rule.name + ' err: ' + (e && e.message));
    return { ok: false, ruleName: rule.name, items: [], message: (e && e.message) || '搜索失败' };
  }
}

export async function fetchChaptersByRule(rule, src) {
  if (!rule || !src) return { ok: false, roads: [], message: '参数无效' };
  try {
    if (rule.chapterMode === 'api' && rule.chapterApiConfig) {
      const cfg = rule.chapterApiConfig;
      const r = await execApiRequest(cfg.request, { source: String(src) }, rule);
      if (!(r.statusCode >= 200 && r.statusCode < 300) || !r.data) {
        return { ok: false, roads: [], message: 'HTTP ' + r.statusCode };
      }
      const danmakuHint = cfg.danmakuPath ? String(evalJsonFirst(r.data, cfg.danmakuPath) || '') : '';
      const dmList = danmakuHint ? danmakuHint.split('#') : [];
      // 对齐 Kazumi ApiRuleStrategy：提取 chapterApiConfig.variables 供 episodePage 模板使用
      const extraVars = {};
      if (cfg.variables && typeof cfg.variables === 'object') {
        const vKeys = Object.keys(cfg.variables);
        for (let v = 0; v < vKeys.length; v++) {
          const val = evalJsonFirst(r.data, cfg.variables[vKeys[v]]);
          if (val != null) extraVars[vKeys[v]] = String(val);
        }
      }

      const buildEpUrl = (epVal, roadIdx, epIdx) => {
        // 如果 epVal 本身已经是直链 .m3u8/.mp4，优先直连以减少一次中间页跳转
        if (isMediaStreamUrl(epVal)) return epVal;
        if (cfg.episodePage && cfg.episodePage.url) {
          const tplVars = Object.assign({}, extraVars, {
            source: String(src),
            episodeUrl: String(epVal),
            roadIndex: String(roadIdx),
            roadNumber: String(roadIdx + 1),
            episodeIndex: String(epIdx),
            episodeNumber: String(epIdx + 1)
          });
          const baseEp = renderTemplate(cfg.episodePage.url, tplVars);
          return normalizeEpisodeUrl(rule.baseURL, buildQueryUrl(baseEp, cfg.episodePage.query, tplVars));
        }
        return normalizeEpisodeUrl(rule.baseURL, epVal);
      };

      if (cfg.format === 'delimited') {
        const namesStr = String(evalJsonFirst(r.data, cfg.roadNamesPath || '') || '');
        const epsStr = String(evalJsonFirst(r.data, cfg.roadEpisodesPath || '') || '');
        const rSep = cfg.roadSeparator || '$$$';
        const eSep = cfg.episodeSeparator || '#';
        const fSep = cfg.fieldSeparator || '$';
        const rNames = namesStr ? namesStr.split(rSep) : ['默认线路'];
        const rGroups = epsStr ? epsStr.split(rSep) : [];
        const roads = [];
        for (let i = 0; i < rGroups.length; i++) {
          const epParts = rGroups[i].split(eSep);
          const eps = [];
          for (let j = 0; j < epParts.length; j++) {
            const p = epParts[j].trim();
            if (!p) continue;
            const pair = p.split(fSep);
            const epName = (pair[0] || ('第' + (j + 1) + '集')).trim();
            const epVal = (pair[1] || pair[0] || '').trim();
            if (!epVal) continue;
            eps.push({
              name: epName,
              url: buildEpUrl(epVal, i, j),
              rawUrl: epVal,
              danmakuUrl: dmList[j] || ''
            });
          }
          if (eps.length) {
            roads.push({ name: (rNames[i] || ('线路' + (i + 1))).trim(), episodes: eps });
          }
        }
        return { ok: true, roads: roads };
      }

      // nested format（空 roadsPath 表示根文档即单线路，如 zakoway）
      const roadNodes = cfg.roadsPath ? evalJsonPath(r.data, cfg.roadsPath) : [r.data];
      const roads = [];
      for (let i = 0; i < roadNodes.length; i++) {
        const rn = roadNodes[i];
        const rName = cfg.roadNamePath ? String(evalJsonFirst(rn, cfg.roadNamePath) || '') : ('线路' + (i + 1));
        const epNodes = evalJsonPath(rn, cfg.episodesPath || '$.episodes[*]');
        const eps = [];
        for (let j = 0; j < epNodes.length; j++) {
          const en = epNodes[j];
          const rawEpName = evalJsonFirst(en, cfg.episodeNamePath || '$.title');
          const epName = rawEpName != null && String(rawEpName).trim() !== ''
            ? (/^\d+(?:\.\d+)?$/.test(String(rawEpName).trim()) ? ('第' + String(rawEpName).trim() + '集') : String(rawEpName).trim())
            : ('第' + (j + 1) + '集');
          const epVal = String(evalJsonFirst(en, cfg.episodeUrlPath || '$.url') || '').trim();
          if (!epVal) continue;
          eps.push({
            name: epName,
            url: buildEpUrl(epVal, i, j),
            rawUrl: epVal,
            danmakuUrl: ''
          });
        }
        if (eps.length) roads.push({ name: rName || ('线路' + (i + 1)), episodes: eps });
      }
      return { ok: true, roads: roads };
    }

    // XPath HTML 章节
    const detailUrl = resolveUrl(rule.baseURL, src);
    const r = await httpGet(detailUrl, { headers: ruleHeaders(rule), timeout: 15000 });
    if (!(r.statusCode >= 200 && r.statusCode < 300) || !r.body) {
      return { ok: false, roads: [], message: 'HTTP ' + r.statusCode };
    }
    const tree = parseHtmlTree(r.body);
    let roadNodes = evalXPathNodes(tree, rule.chapterRoads || '//ul');
    let usedTreeFallback = false;
    if (!roadNodes.length) {
      const altRoads = [
        "//div[contains(@id, 'playlist')]//ul",
        "//div[contains(@class, 'playlist')]//ul",
        "//ul[contains(@class, 'play') or contains(@class, 'list') or contains(@class, 'ep')]"
      ];
      for (let a = 0; a < altRoads.length && !roadNodes.length; a++) {
        roadNodes = evalXPathNodes(tree, altRoads[a]);
      }
    }
    if (!roadNodes.length) {
      roadNodes = [tree];
      usedTreeFallback = true;
    }
    const roads = [];
    for (let i = 0; i < roadNodes.length; i++) {
      const anchors = evalXPathNodes(roadNodes[i], rule.chapterResult || './/a');
      const eps = [];
      for (let j = 0; j < anchors.length; j++) {
        const a = anchors[j];
        const href = typeof a === 'string' ? a : (a.attrs && (a.attrs.href || a.attrs['data-url'])) || '';
        const name = typeof a === 'string' ? ('第' + (j + 1) + '集') : (nodeText(a) || ('第' + (j + 1) + '集'));
        if (!href || href.charAt(0) === '#' || href.indexOf('javascript:') === 0) continue;
        if (usedTreeFallback && !/(?:\/play\/|\/vod\/play|\/ep\/|\/watch\/|\/v\/)/i.test(href)) continue;
        eps.push({ name: name, url: normalizeEpisodeUrl(rule.baseURL, href), danmakuUrl: '' });
      }
      if (eps.length) roads.push({ name: '线路 ' + (roads.length + 1), episodes: eps });
    }
    logWarn('[rules] chapters ' + rule.name + ' url=' + detailUrl + ' http=' + r.statusCode + ' roads=' + roads.length);
    return { ok: true, roads: roads };
  } catch (e) {
    logWarn('[rules] chapters ' + rule.name + ' err: ' + (e && e.message));
    return { ok: false, roads: [], message: (e && e.message) || '选集解析失败' };
  }
}

// ---------------- 纯 HTTP / JS 视频流提取（对齐 Kazumi 全部解析与解包策略） ----------------
const DIRECT_MEDIA_RE = /^https?:\/\/[^\s"'<>?#]+\.(?:m3u8|mp4|flv|mkv|webm)(?:[?#][^\s"'<>]*)?$/i;

function decodeBase64Ascii(str) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  let out = '';
  let i = 0;
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, '');
  while (i < s.length) {
    const e1 = chars.indexOf(s.charAt(i++));
    const e2 = chars.indexOf(s.charAt(i++));
    const e3 = chars.indexOf(s.charAt(i++));
    const e4 = chars.indexOf(s.charAt(i++));
    const c1 = (e1 << 2) | (e2 >> 4);
    const c2 = ((e2 & 15) << 4) | (e3 >> 2);
    const c3 = ((e3 & 3) << 6) | e4;
    out += String.fromCharCode(c1);
    if (e3 !== 64 && e3 >= 0) out += String.fromCharCode(c2);
    if (e4 !== 64 && e4 >= 0) out += String.fromCharCode(c3);
  }
  return out;
}

// 兼容 JS unescape(%uXXXX / %XX)
function jsUnescape(str) {
  const s = String(str || '')
    .replace(/%u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/%([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  try { return decodeURIComponent(s); } catch (e) { return s; }
}

function unescapeJsUrl(s) {
  return String(s || '')
    .replace(/\\u002f/gi, '/')
    .replace(/\\u003a/gi, ':')
    .replace(/\\u003f/gi, '?')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u003d/gi, '=')
    .replace(/\\\//g, '/')
    .trim();
}

function isMediaStreamUrl(u) {
  return /^https?:\/\/[^\s"'<>?#]+\.(?:m3u8|mp4|flv|mkv|webm)(?:[?#][^\s"'<>]*)?$/i.test(u);
}

// 解包常见 Dean Edwards eval(function(p,a,c,k,e,d)...) 混淆脚本
export function unpackPacker(src) {
  const s = String(src || '');
  const m = /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('([\s\S]*?)',\s*(\d+),\s*(\d+),\s*'([\s\S]*?)'\.split\('\|'\)/i.exec(s);
  if (!m) return '';
  const payload = m[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\');
  const radix = parseInt(m[2], 10) || 36;
  const count = parseInt(m[3], 10) || 0;
  const dict = m[4].split('|');
  const toBase = (n) => {
    const first = n < radix ? '' : toBase(Math.floor(n / radix));
    const rem = n % radix;
    return first + (rem > 35 ? String.fromCharCode(rem + 29) : rem.toString(36));
  };
  const map = {};
  for (let i = count - 1; i >= 0; i--) {
    const key = toBase(i);
    map[key] = dict[i] || key;
  }
  return payload.replace(/\b\w+\b/g, (w) => (Object.prototype.hasOwnProperty.call(map, w) ? map[w] : w));
}

export function extractMediaFromHtml(html, baseUrl) {
  const rawSrc = String(html || '');
  // 若页面本身就是 M3U8 文本
  if (/^\s*#EXTM3U/i.test(rawSrc) && baseUrl) {
    return { url: baseUrl, kind: 'extm3u' };
  }

  // 解包 Packer 混淆后拼接进扫描源
  const unpacked = unpackPacker(rawSrc);
  const combined = unpacked ? (rawSrc + '\n' + unpacked) : rawSrc;
  const src = combined.replace(/\\u002f/gi, '/').replace(/\\u003a/gi, ':');
  let maccmsHint = null;

  // 1) MacCMS player_aaaa / player_data（完整 encrypt 0 / 1 / 2 解码）
  const pa = /player_(?:aaaa|data)\s*=\s*(\{[\s\S]*?\})\s*(?:;|<\/script>)/i.exec(combined);
  if (pa) {
    try {
      const obj = JSON.parse(pa[1]);
      let u = String(obj.url || '');
      if (obj.encrypt === 1 || obj.encrypt === '1') {
        u = jsUnescape(u);
      } else if (obj.encrypt === 2 || obj.encrypt === '2') {
        u = jsUnescape(decodeBase64Ascii(u));
      }
      u = unescapeJsUrl(u);
      if (isMediaStreamUrl(u)) return { url: u, kind: 'player_aaaa' };
      const emb = decodeEmbeddedMediaUrl(u);
      if (emb) return { url: emb, kind: 'player_aaaa_embedded' };
      if (/^https?:\/\/[^\s"'<>]+$/i.test(u)) return { iframes: [u], kind: 'player_aaaa_url' };
      if (u && obj.from) maccmsHint = { from: String(obj.from), url: u };
    } catch (e) { /* continue */ }
  }

  // 2) 直接或转义嵌入在 HTML/JS/JSON 里的 m3u8 / mp4 / flv URL（仅匹配路径部分，若含查询串内嵌则解包）
  const mediaMatches = src.match(/https?:(?:\\\/\\\/|\/\/)[^\s"'<>\\?#]+\.(?:m3u8|mp4|flv)(?:[^\s"'<>\\]*)/gi);
  if (mediaMatches && mediaMatches.length) {
    for (let i = 0; i < mediaMatches.length; i++) {
      const cand = unescapeJsUrl(mediaMatches[i]);
      if (!/logo|poster|preview|thumb|ad\.mp4|avatar|banner/i.test(cand)) {
        const unwrapped = decodeEmbeddedMediaUrl(cand);
        return { url: unwrapped || cand, kind: 'regex' };
      }
    }
  }

  // 3) 扫描脚本中的 Base64 编码 URL ("aHR0cHM6..." / "aHR0cDov...")
  const b64Matches = combined.match(/aHR0c(?:HM6|Dov)[A-Za-z0-9+/_=-]{12,}/g);
  if (b64Matches && b64Matches.length) {
    for (let i = 0; i < b64Matches.length; i++) {
      try {
        const dec = unescapeJsUrl(decodeBase64Ascii(b64Matches[i]));
        if (isMediaStreamUrl(dec)) return { url: dec, kind: 'base64' };
      } catch (e) { /* skip */ }
    }
  }

  // 4) JS 变量赋值 / <video> / <source>
  const jsVar = /(?:playurl|videoUrl|vurl|realUrl|mediaUrl|streamUrl|src|file)\s*[:=]\s*["']((?:https?:)?\/\/[^"'?#]+\.(?:m3u8|mp4|flv)[^"']*)["']/i.exec(src);
  if (jsVar && jsVar[1]) {
    const resolved = resolveUrl(baseUrl, jsVar[1]);
    return { url: decodeEmbeddedMediaUrl(resolved) || resolved, kind: 'js_var' };
  }
  const vm = /<(?:video|source)[^>]+src=["']([^"']+)["']/i.exec(src);
  if (vm && vm[1]) {
    const vu = resolveUrl(baseUrl, vm[1]);
    if (/^https?:\/\//i.test(vu)) return { url: vu, kind: 'video_tag' };
  }

  // 5) 收集所有非广告 <iframe>（并先尝试 decodeVideoSource 查询串直提）
  const iframes = [];
  const ifRe = /<iframe[^>]+src=["']([^"']+)["']/gi;
  let im;
  while ((im = ifRe.exec(combined)) !== null) {
    const iu = resolveUrl(baseUrl, im[1]);
    const emb = decodeEmbeddedMediaUrl(iu);
    if (emb) return { url: emb, kind: 'iframe_query' };
    if (/^https?:\/\//i.test(iu) && !/about:blank|doubleclick|googlesyndication|baidu\.com/i.test(iu)) {
      if (iframes.indexOf(iu) < 0) iframes.push(iu);
    }
  }
  if (iframes.length || maccmsHint) {
    return { iframes: iframes, iframe: iframes[0] || '', maccms: maccmsHint, kind: 'iframe' };
  }
  return null;
}

// 对齐 Kazumi M3u8Parser：解析 Master Playlist，挑选最高码率/分辨率变体并统计时长
export function selectBestM3u8Variant(m3u8Text, baseUrl) {
  const lines = String(m3u8Text || '').split(/\r?\n/);
  let bestUrl = '';
  let bestScore = -1;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i].trim();
    if (ln.indexOf('#EXT-X-STREAM-INF:') === 0) {
      let bw = 0;
      let resScore = 0;
      const bm = /BANDWIDTH=(\d+)/i.exec(ln);
      if (bm) bw = parseInt(bm[1], 10) || 0;
      const rm = /RESOLUTION=(\d+)x(\d+)/i.exec(ln);
      if (rm) resScore = (parseInt(rm[1], 10) || 0) * (parseInt(rm[2], 10) || 0);
      const score = bw > 0 ? bw : resScore;
      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j].trim();
        if (!next || next.charAt(0) === '#') continue;
        if (score >= bestScore) {
          bestScore = score;
          bestUrl = resolveUrl(baseUrl, next);
        }
        i = j;
        break;
      }
    }
  }
  return bestUrl;
}

export async function probeM3u8DurationMs(m3u8Url, headers) {
  try {
    const r = await httpGet(m3u8Url, { headers: headers, timeout: 6000 });
    if (!(r.statusCode >= 200 && r.statusCode < 300) || !r.body) return 0;
    const text = String(r.body);
    if (text.indexOf('#EXT-X-STREAM-INF') >= 0) {
      const best = selectBestM3u8Variant(text, m3u8Url);
      if (best) return probeM3u8DurationMs(best, headers);
      return 0;
    }
    let sec = 0;
    const re = /#EXTINF:\s*([\d.]+)/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const v = parseFloat(m[1]);
      if (isFinite(v) && v > 0) sec += v;
    }
    return sec > 0 ? Math.round(sec * 1000) : 0;
  } catch (e) {
    return 0;
  }
}

async function resolveFromMaccmsPlayer(maccms, pageUrl, hdrs) {
  if (!maccms || !maccms.from || !maccms.url) return null;
  const reqHdrs = Object.assign({}, hdrs, { Referer: pageUrl });
  // 1) 查 /static/js/playerconfig.js 中的 MacPlayerConfig.player_list[from].parse
  try {
    const cfgUrl = resolveUrl(pageUrl, '/static/js/playerconfig.js');
    const cr = await httpGet(cfgUrl, { headers: reqHdrs, timeout: 6000 });
    if (cr && cr.statusCode >= 200 && cr.statusCode < 300 && cr.body) {
      const txt = String(cr.body);
      const escFrom = maccms.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const fm = new RegExp('"' + escFrom + '"\\s*:\\s*\\{[^}]*"parse"\\s*:\\s*"([^"]+)"', 'i').exec(txt);
      let parseBase = fm && fm[1] ? unescapeJsUrl(fm[1]) : '';
      if (!parseBase) {
        const gm = /"parse"\s*:\s*"([^"]+)"/i.exec(txt);
        if (gm && gm[1]) parseBase = unescapeJsUrl(gm[1]);
      }
      if (parseBase) {
        return resolveUrl(pageUrl, parseBase) + encodeURIComponent(maccms.url);
      }
    }
  } catch (e) { /* continue */ }
  // 2) 回退查 /static/player/<from>.js（兼容 ?url=、&url= 以及 MacPlayer.Id / PlayFrom / PlayUrl 拼接）
  try {
    const jsUrl = resolveUrl(pageUrl, '/static/player/' + encodeURIComponent(maccms.from) + '.js');
    const r = await httpGet(jsUrl, { headers: reqHdrs, timeout: 6000 });
    if (!(r.statusCode >= 200 && r.statusCode < 300) || !r.body) return null;
    const built = buildMaccmsPlayerScriptUrl(String(r.body), maccms, pageUrl);
    if (built) return built;
    return null;
  } catch (e) {
    return null;
  }
}

export function buildMaccmsPlayerScriptUrl(jsBody, maccms, pageUrl) {
  if (!jsBody || !maccms || !maccms.url) return null;
  const body = String(jsBody);
  const srcMatch = /src\s*=\s*"([^"]+)"|src\s*=\s*'([^']+)'/i.exec(body);
  if (srcMatch) {
    let raw = srcMatch[1] || srcMatch[2] || '';
    if (raw.indexOf('MacPlayer.PlayUrl') >= 0) {
      raw = raw
        .replace(/['"]\s*\+\s*MacPlayer\.Id\s*\+\s*['"]/g, encodeURIComponent(String(maccms.id || '')))
        .replace(/['"]\s*\+\s*MacPlayer\.PlayFrom\s*\+\s*['"]/g, encodeURIComponent(String(maccms.from || '')))
        .replace(/['"]\s*\+\s*MacPlayer\.PlayUrl(?:\s*\+[\s\S]*)?$/g, encodeURIComponent(String(maccms.url)));
      if (raw && raw.indexOf("'") < 0 && raw.indexOf('"') < 0) {
        return resolveUrl(pageUrl, raw);
      }
    }
  }
  const m = /src\s*=\s*["']([^"']+[?&]url=)["']|["'](https?:\/\/[^"']+[?&]url=)["']/i.exec(body);
  const parserBase = (m && (m[1] || m[2])) || '';
  if (!parserBase) return null;
  return resolveUrl(pageUrl, parserBase) + encodeURIComponent(maccms.url);
}

async function followMediaExtract(url, refUrl, hdrs, ua, depth, visited) {
  if (!url || depth > 4 || visited[url]) return null;
  visited[url] = true;

  // 先检查 URL 自身是否已包含可直提的查询串视频地址
  const directEmbedded = decodeEmbeddedMediaUrl(url);
  if (directEmbedded) {
    return { ok: true, url: directEmbedded, referer: refUrl || url, userAgent: ua, durationMs: 0 };
  }

  const reqHdrs = Object.assign({}, hdrs);
  if (refUrl) reqHdrs.Referer = refUrl;
  const r = await httpGet(url, { headers: reqHdrs, timeout: 10000 });
  if (!(r.statusCode >= 200 && r.statusCode < 300) || !r.body) {
    return { httpError: r.statusCode };
  }
  const bodyStr = String(r.body);

  // 若响应本身直接是 M3U8 列表（例如无扩展名 API 播放接口）
  if (/^\s*#EXTM3U/i.test(bodyStr)) {
    const best = bodyStr.indexOf('#EXT-X-STREAM-INF') >= 0 ? selectBestM3u8Variant(bodyStr, url) : '';
    return { ok: true, url: best || url, referer: refUrl || url, userAgent: ua, durationMs: 0 };
  }

  // 若响应本身是 JSON（常见于 dp.php / api.php / atom.php 解析接口返回 { url / data.url }）
  const maybeJson = tryParseJson(bodyStr);
  if (maybeJson && typeof maybeJson === 'object') {
    const cand = maybeJson.url || (maybeJson.data && (maybeJson.data.url || maybeJson.data.playurl)) || maybeJson.playurl || '';
    if (typeof cand === 'string' && /^https?:\/\//i.test(cand)) {
      return { ok: true, url: cand, referer: refUrl || url, userAgent: ua, durationMs: 0 };
    }
  }

  const hit = extractMediaFromHtml(bodyStr, url);
  if (hit && hit.url) {
    return { ok: true, url: hit.url, referer: refUrl || url, userAgent: ua, durationMs: 0 };
  }
  if (hit && hit.parseError) {
    return { parseError: hit.parseError };
  }
  const nextUrls = (hit && Array.isArray(hit.iframes)) ? hit.iframes.slice(0, 3) : (hit && hit.iframe ? [hit.iframe] : []);
  if (hit && hit.maccms) {
    const macUrl = await resolveFromMaccmsPlayer(hit.maccms, url, reqHdrs);
    if (macUrl) {
      const idx = nextUrls.indexOf(macUrl);
      if (idx >= 0) nextUrls.splice(idx, 1);
      nextUrls.unshift(macUrl);
    }
  }
  let lastParseErr = '';
  for (let i = 0; i < nextUrls.length; i++) {
    const sub = await followMediaExtract(nextUrls[i], url, hdrs, ua, depth + 1, visited);
    if (sub && sub.ok) return sub;
    if (sub && sub.parseError) {
      lastParseErr = sub.parseError;
      if (i === 0 && hit && hit.maccms) return { parseError: lastParseErr };
    }
  }
  if (lastParseErr) return { parseError: lastParseErr };

  if (/<script\b/i.test(bodyStr)) {
    const sb = await executeHtmlInSandbox(bodyStr, url, { userAgent: ua, referer: refUrl || url, headers: hdrs });
    if (sb && sb.ok && sb.url) {
      return { ok: true, url: sb.url, referer: refUrl || url, userAgent: ua, durationMs: 0 };
    }
    if (sb && Array.isArray(sb.iframes)) {
      for (let i = 0; i < Math.min(2, sb.iframes.length); i++) {
        const sub2 = await followMediaExtract(sb.iframes[i], url, hdrs, ua, depth + 1, visited);
        if (sub2 && sub2.ok) return sub2;
      }
    }
  }
  return null;
}

export async function resolveEpisodeStream(rule, epUrl) {
  const raw = String(epUrl || '').trim();
  if (!raw) return { ok: false, message: '集数地址为空' };
  const hdrs = ruleHeaders(rule || {});
  const referer = (rule && (rule.referer || rule.baseURL)) || '';
  const ua = (rule && rule.userAgent) || RULE_UA;

  if (DIRECT_MEDIA_RE.test(raw)) {
    return { ok: true, url: raw, referer: referer, userAgent: ua, durationMs: 0 };
  }

  try {
    const res = await followMediaExtract(raw, referer, hdrs, ua, 0, {});
    if (res && res.ok) return res;
    if (res && res.parseError) {
      return { ok: false, message: res.parseError };
    }
    if (res && res.httpError) {
      return { ok: false, message: '播放页请求失败 HTTP ' + res.httpError };
    }
    return { ok: false, message: '暂未提取到可用视频流（可尝试切换线路或换源）' };
  } catch (e) {
    return { ok: false, message: (e && e.message) || '流解析异常' };
  }
}

export function formatSpeedText(kbps) {
  const v = Number(kbps) || 0;
  if (v <= 0) return '';
  if (v >= 1024) return (v / 1024).toFixed(1) + ' MB/s';
  return Math.round(v) + ' KB/s';
}

export function inspectMediaHeadHex(headHex) {
  const hex = String(headHex || '').trim().toLowerCase();
  if (!hex || hex.length < 4) {
    return { valid: false, kind: 'empty', reason: '空响应或无有效媒体头' };
  }
  const bytes = [];
  for (let i = 0; i + 1 < hex.length; i += 2) {
    const v = parseInt(hex.slice(i, i + 2), 16);
    if (!isNaN(v)) bytes.push(v);
  }
  if (!bytes.length) {
    return { valid: false, kind: 'empty', reason: '空响应或无有效媒体头' };
  }
  // 伪装图片分片检测：部分 CDN 在 TS 前拼接 1x1 PNG/JPG/GIF/WEBP 头，导致系统播放器渲染白屏正方形
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return { valid: false, kind: 'png', reason: '图片伪装流(PNG)，播放器不支持' };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { valid: false, kind: 'jpeg', reason: '图片伪装流(JPG)，播放器不支持' };
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61) {
    return { valid: false, kind: 'gif', reason: '图片伪装流(GIF)，播放器不支持' };
  }
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return { valid: false, kind: 'webp', reason: '图片伪装流(WEBP)，播放器不支持' };
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d && bytes[0] !== 0x47) {
    return { valid: false, kind: 'bmp', reason: '图片伪装流(BMP)，播放器不支持' };
  }
  // 文本/网页/JSON 错误页检测
  let off = 0;
  while (off < bytes.length && (bytes[off] === 0x20 || bytes[off] === 0x09 || bytes[off] === 0x0a || bytes[off] === 0x0d)) off++;
  if (off < bytes.length) {
    const ch = bytes[off];
    if (ch === 0x3c || ch === 0x7b || ch === 0x5b) {
      let ascii = '';
      for (let i = off; i < Math.min(bytes.length, off + 24); i++) {
        ascii += String.fromCharCode(bytes[i]);
      }
      const low = ascii.toLowerCase();
      if (low.indexOf('<!doc') === 0 || low.indexOf('<html') === 0 || low.indexOf('<head') === 0 ||
          low.indexOf('<body') === 0 || low.indexOf('<script') === 0 || low.indexOf('<svg') === 0 ||
          low.indexOf('<?xml') === 0 || ch === 0x7b || ch === 0x5b) {
        return { valid: false, kind: 'text', reason: '返回非视频内容(网页/JSON)' };
      }
    }
  }
  // 标准 MPEG-TS 同步字节 0x47
  if (bytes[0] === 0x47 && (bytes.length < 377 || (bytes[188] === 0x47 && bytes[376] === 0x47))) {
    return { valid: true, kind: 'ts', reason: '' };
  }
  // ID3 前缀（HLS 音频/带 ID3 的 TS）
  if (bytes.length >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    return { valid: true, kind: 'id3', reason: '' };
  }
  // MP4 / fMP4 / M4S box
  if (bytes.length >= 8) {
    const box = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
    if (box === 'ftyp' || box === 'moof' || box === 'styp' || box === 'sidx' ||
        box === 'moov' || box === 'mdat' || box === 'free' || box === 'wide') {
      return { valid: true, kind: 'mp4', reason: '' };
    }
  }
  // FLV / MKV / ADTS
  if (bytes.length >= 4 && bytes[0] === 0x46 && bytes[1] === 0x4c && bytes[2] === 0x56 && bytes[3] === 0x01) {
    return { valid: true, kind: 'flv', reason: '' };
  }
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { valid: true, kind: 'mkv', reason: '' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] === 0xf1 || bytes[1] === 0xf9)) {
    return { valid: true, kind: 'aac', reason: '' };
  }
  return { valid: true, kind: 'unknown', reason: '' };
}

export async function measureStreamSpeed(streamUrl, headers) {
  const url = String(streamUrl || '').trim();
  if (!url) return { ok: false, speedKBps: 0, latencyMs: 0, speedText: '' };
  const hdrs = Object.assign({}, headers || {});
  try {
    let targetUrl = url;
    let m3u8Latency = 0;
    if (/\.m3u8(?:$|\?)/i.test(url)) {
      const t0 = Date.now();
      const r = await httpGet(url, { headers: hdrs, timeout: 5000, retries: 0 });
      m3u8Latency = Math.max(1, Date.now() - t0);
      if (!(r.statusCode >= 200 && r.statusCode < 300) || !r.body) {
        return { ok: false, speedKBps: 0, latencyMs: m3u8Latency, speedText: '' };
      }
      let text = String(r.body);
      let base = url;
      if (text.indexOf('#EXT-X-STREAM-INF') >= 0) {
        const best = selectBestM3u8Variant(text, url);
        if (best) {
          base = best;
          const r2 = await httpGet(base, { headers: hdrs, timeout: 5000, retries: 0 });
          if (r2.statusCode >= 200 && r2.statusCode < 300 && r2.body) {
            text = String(r2.body);
          }
        }
      }
      const segLines = text.split(/\r?\n/);
      let segUrl = '';
      for (let i = 0; i < segLines.length; i++) {
        const ln = segLines[i].trim();
        if (ln && ln.charAt(0) !== '#') {
          segUrl = resolveUrl(base, ln);
          break;
        }
      }
      if (!segUrl) {
        const fallbackKBps = Math.max(10, Math.round(64 / (m3u8Latency / 1000)));
        return { ok: true, speedKBps: fallbackKBps, latencyMs: m3u8Latency, speedText: formatSpeedText(fallbackKBps) };
      }
      targetUrl = segUrl;
    }

    const rangeHdrs = Object.assign({}, hdrs, { Range: 'bytes=0-32767' });
    const t1 = Date.now();
    try {
      const sr = await httpProbeBytes(targetUrl, { headers: rangeHdrs, timeout: 7500, retries: 0 });
      const elapsed = Math.max(1, Date.now() - t1);
      if (!(sr.statusCode >= 200 && sr.statusCode < 300)) {
        return { ok: false, speedKBps: 0, latencyMs: elapsed, speedText: '', reason: 'HTTP ' + sr.statusCode };
      }
      if (sr.headHex) {
        const sig = inspectMediaHeadHex(sr.headHex);
        if (!sig.valid) {
          return { ok: false, speedKBps: 0, latencyMs: elapsed, speedText: '', reason: sig.reason, mediaKind: sig.kind };
        }
      }
      const bodyLen = typeof sr.len === 'number' && sr.len > 0 ? sr.len : 0;
      const estBytes = bodyLen > 0 ? bodyLen : 32768;
      const speedKBps = Math.max(1, Math.round((estBytes / 1024) / (elapsed / 1000)));
      return { ok: true, speedKBps: speedKBps, latencyMs: elapsed, speedText: formatSpeedText(speedKBps) };
    } catch (segErr) {
      const elapsed = Math.max(1, Date.now() - t1);
      const msg = String((segErr && segErr.message) || segErr || '');
      if (/BAD_JSON/i.test(msg)) {
        const speedKBps = Math.max(1, Math.round(32 / (elapsed / 1000)));
        return { ok: true, speedKBps: speedKBps, latencyMs: elapsed, speedText: formatSpeedText(speedKBps) };
      }
      if (m3u8Latency > 0) {
        const fallbackKBps = Math.max(10, Math.round(64 / (m3u8Latency / 1000)));
        return { ok: true, speedKBps: fallbackKBps, latencyMs: m3u8Latency, speedText: formatSpeedText(fallbackKBps) };
      }
      return { ok: false, speedKBps: 0, latencyMs: elapsed, speedText: '', reason: '分片测速失败' };
    }
  } catch (e) {
    return { ok: false, speedKBps: 0, latencyMs: 0, speedText: '' };
  }
}

export async function probeRuleAvailability(rule, keyword) {
  if (!rule) return { ok: false, available: false, reason: '规则为空', speedKBps: 0, latencyMs: 0, speedText: '' };
  const kw = keyword || '葬送的芙莉莲';
  const withTimeout = (promise, ms, fallback) => Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms))
  ]);
  const task = (async () => {
    const tSearch = Date.now();
    let sr = await searchByRule(rule, kw);
    if (!sr || !sr.ok || !sr.items || !sr.items.length) {
      sr = await searchByRule(rule, kw);
    }
    const searchLatency = Math.max(1, Date.now() - tSearch);
    if (!sr || !sr.ok || !sr.items || !sr.items.length) {
      return { ok: true, available: false, reason: (sr && sr.message) || '搜索无结果', speedKBps: 0, latencyMs: 0, speedText: '' };
    }
    const ch = await fetchChaptersByRule(rule, sr.items[0].src);
    if (!ch || !ch.ok || !ch.roads || !ch.roads.length) {
      return { ok: true, available: false, reason: (ch && ch.message) || '章节解析失败', speedKBps: 0, latencyMs: 0, speedText: '' };
    }
    const maxRoads = Math.min(2, ch.roads.length);
    let resolvedStream = null;
    for (let r = 0; r < maxRoads; r++) {
      const ep = ch.roads[r] && ch.roads[r].episodes && ch.roads[r].episodes[0];
      if (!ep || !ep.url) continue;
      const st = await withTimeout(resolveEpisodeStream(rule, ep.url), 38000, { ok: false, url: '', timedOut: true })
        .catch(() => ({ ok: false, url: '' }));
      if (st && st.ok && st.url) {
        resolvedStream = st;
        break;
      }
    }
    if (resolvedStream && resolvedStream.ok && resolvedStream.url) {
      const spd = await measureStreamSpeed(resolvedStream.url, {
        'User-Agent': resolvedStream.userAgent || RULE_UA,
        Referer: resolvedStream.referer || ''
      });
      const speedKBps = (spd && spd.speedKBps) || 0;
      const latencyMs = (spd && spd.latencyMs) || searchLatency;
      const speedText = spd && spd.speedText ? spd.speedText : '';
      const parts = ['可用'];
      if (speedText) parts.push(speedText);
      if (latencyMs > 0) parts.push(latencyMs + 'ms');
      return {
        ok: true,
        available: true,
        reason: parts.join(' · '),
        url: resolvedStream.url,
        speedKBps: speedKBps,
        latencyMs: latencyMs,
        speedText: speedText
      };
    }
    return { ok: true, available: false, reason: '暂不支持解析', speedKBps: 0, latencyMs: 0, speedText: '' };
  })();
  const timeout = new Promise((resolve) => {
    setTimeout(() => resolve({ ok: true, available: false, reason: '检测超时', speedKBps: 0, latencyMs: 0, speedText: '' }), 80000);
  });
  try {
    return await Promise.race([task, timeout]);
  } catch (e) {
    return { ok: true, available: false, reason: (e && e.message) || '检测异常', speedKBps: 0, latencyMs: 0, speedText: '' };
  }
}

export function computeStreamQualityScore(item) {
  if (!item || typeof item !== 'object') return 0;
  const avail = item.available !== undefined ? !!item.available : (item.enabled !== false && (item.speedKBps > 0 || item.latencyMs > 0));
  if (!avail) return 0;
  const bw = Math.max(0, Number(item.speedKBps) || 0);
  const lat = Number(item.latencyMs) > 0 ? Number(item.latencyMs) : 3000;
  // 带宽占 60 分（对数曲线，3 MB/s 满分），延迟占 40 分（3000ms 为 0 分，越低越高）
  const bwScore = bw > 0
    ? Math.min(60, Math.round(60 * Math.log(1 + bw / 100) / Math.log(1 + 3000 / 100)))
    : 0;
  const latScore = Math.max(0, Math.min(40, Math.round(40 * (1 - Math.min(lat, 3000) / 3000))));
  return bwScore + latScore;
}

export function sortSourcesByQuality(sources) {
  const out = Array.isArray(sources) ? sources.slice() : [];
  out.sort((a, b) => {
    const aa = a && a.available ? 1 : 0;
    const ba = b && b.available ? 1 : 0;
    if (aa !== ba) return ba - aa;
    const aq = (a && a.qualityScore) || computeStreamQualityScore(a);
    const bq = (b && b.qualityScore) || computeStreamQualityScore(b);
    if (bq !== aq) return bq - aq;
    const as = (a && a.speedKBps) || 0;
    const bs = (b && b.speedKBps) || 0;
    if (bs !== as) return bs - as;
    const al = (a && a.latencyMs > 0) ? a.latencyMs : 999999;
    const bl = (b && b.latencyMs > 0) ? b.latencyMs : 999999;
    return al - bl;
  });
  return out;
}

export async function probeAnimeSourceStream(source, opts) {
  const o = opts || {};
  const isCancelled = typeof o.isCancelled === 'function' ? o.isCancelled : () => false;
  if (!source || !source.rule || !source.src) {
    return Object.assign({}, source || {}, {
      available: false,
      probeStatus: 'fail',
      probeReason: '源信息无效',
      speedKBps: 0,
      latencyMs: 0,
      speedText: '',
      qualityScore: 0,
      bestRoadIdx: 0
    });
  }
  const withTimeout = (promise, ms, fallback) => Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms))
  ]);
  const task = (async () => {
    if (isCancelled()) return null;
    const t0 = Date.now();
    let roads = Array.isArray(source.roads) && source.roads.length ? source.roads : null;
    if (!roads) {
      const ch = await withTimeout(fetchChaptersByRule(source.rule, source.src), 14000, { ok: false, roads: [], message: '获取选集超时' });
      if (isCancelled()) return null;
      if (!ch || !ch.ok || !Array.isArray(ch.roads) || !ch.roads.length) {
        return Object.assign({}, source, {
          roads: [],
          available: false,
          probeStatus: 'fail',
          probeReason: (ch && ch.message) || '无选集',
          speedKBps: 0,
          latencyMs: 0,
          speedText: '',
          qualityScore: 0,
          bestRoadIdx: 0
        });
      }
      roads = ch.roads;
    }
    const maxRoads = Math.min(3, roads.length);
    let resolvedStream = null;
    let bestRoadIdx = 0;
    let bestSpeed = null;
    let lastFailReason = '';
    for (let r = 0; r < maxRoads; r++) {
      if (isCancelled()) return null;
      const ep = roads[r] && roads[r].episodes && roads[r].episodes[0];
      if (!ep || !ep.url) continue;
      const st = await withTimeout(resolveEpisodeStream(source.rule, ep.url), 10000, { ok: false, url: '', timedOut: true })
        .catch(() => ({ ok: false, url: '' }));
      if (!st || !st.ok || !st.url) {
        if (st && st.message) lastFailReason = st.message;
        continue;
      }
      const spd = await withTimeout(measureStreamSpeed(st.url, {
        'User-Agent': st.userAgent || RULE_UA,
        Referer: st.referer || ''
      }), 10000, { ok: false, speedKBps: 0, latencyMs: Math.max(1, Date.now() - t0), speedText: '', reason: '测速超时' });
      if (isCancelled()) return null;
      if (spd && spd.ok) {
        resolvedStream = st;
        bestRoadIdx = r;
        bestSpeed = spd;
        break;
      }
      lastFailReason = (spd && spd.reason) || '流不可用';
    }
    if (isCancelled()) return null;
    if (!resolvedStream || !bestSpeed || !bestSpeed.ok) {
      return Object.assign({}, source, {
        roads: roads,
        available: false,
        probeStatus: 'fail',
        probeReason: lastFailReason || '流不可用',
        speedKBps: 0,
        latencyMs: 0,
        speedText: '',
        qualityScore: 0,
        bestRoadIdx: 0
      });
    }
    const speedKBps = bestSpeed.speedKBps || 0;
    const latencyMs = bestSpeed.latencyMs || Math.max(1, Date.now() - t0);
    const speedText = bestSpeed.speedText || formatSpeedText(speedKBps);
    const qualityScore = computeStreamQualityScore({ available: true, speedKBps: speedKBps, latencyMs: latencyMs });
    const parts = [];
    if (speedText) parts.push(speedText);
    if (latencyMs > 0) parts.push(latencyMs + 'ms');
    return Object.assign({}, source, {
      roads: roads,
      available: true,
      probeStatus: 'ok',
      probeReason: parts.length ? parts.join(' · ') : '可用',
      speedKBps: speedKBps,
      latencyMs: latencyMs,
      speedText: speedText,
      qualityScore: qualityScore,
      bestRoadIdx: bestRoadIdx
    });
  })();
  const timeoutFallback = Object.assign({}, source, {
    available: false,
    probeStatus: 'fail',
    probeReason: '测速超时',
    speedKBps: 0,
    latencyMs: 0,
    speedText: '',
    qualityScore: 0,
    bestRoadIdx: 0
  });
  try {
    return await withTimeout(task, 35000, timeoutFallback);
  } catch (e) {
    return Object.assign({}, source, {
      available: false,
      probeStatus: 'fail',
      probeReason: '测速异常',
      speedKBps: 0,
      latencyMs: 0,
      speedText: '',
      qualityScore: 0,
      bestRoadIdx: 0
    });
  }
}

export async function probeAnimeSources(sources, opts) {
  const list = Array.isArray(sources) ? sources.slice() : [];
  const o = opts || {};
  const onProgress = typeof o.onProgress === 'function' ? o.onProgress : null;
  const isCancelled = typeof o.isCancelled === 'function' ? o.isCancelled : () => false;
  const limit = Math.max(1, Math.min(4, Number(o.concurrency) || 3));
  const out = new Array(list.length);
  let idx = 0;
  let doneCount = 0;
  let availCount = 0;

  async function worker() {
    while (idx < list.length) {
      if (isCancelled()) return;
      const i = idx++;
      const res = await probeAnimeSourceStream(list[i], { isCancelled: isCancelled });
      if (isCancelled() || !res) return;
      out[i] = res;
      if (res.available) availCount++;
      doneCount++;
      if (onProgress) {
        try { onProgress(doneCount, list.length, res); } catch (e) {}
      }
    }
  }

  const workers = [];
  for (let w = 0; w < Math.min(limit, list.length); w++) workers.push(worker());
  await Promise.all(workers);
  if (isCancelled()) return { cancelled: true, sources: [], availableCount: 0, totalCount: list.length };
  const valid = out.filter(Boolean);
  const sorted = sortSourcesByQuality(valid);
  return { cancelled: false, sources: sorted, availableCount: availCount, totalCount: sorted.length };
}

export function sortRulesByPerformance(rules) {
  const out = Array.isArray(rules) ? rules.slice() : [];
  out.sort((a, b) => {
    const ae = a && a.enabled !== false ? 1 : 0;
    const be = b && b.enabled !== false ? 1 : 0;
    if (ae !== be) return be - ae;
    const aq = computeStreamQualityScore(a);
    const bq = computeStreamQualityScore(b);
    if (bq !== aq) return bq - aq;
    const as = (a && a.speedKBps) || 0;
    const bs = (b && b.speedKBps) || 0;
    if (bs !== as) return bs - as;
    const al = (a && a.latencyMs > 0) ? a.latencyMs : 999999;
    const bl = (b && b.latencyMs > 0) ? b.latencyMs : 999999;
    return al - bl;
  });
  return out;
}

export async function probeAllRulesAvailability(rules, opts) {
  const list = Array.isArray(rules) ? rules : [];
  const o = opts || {};
  const kw = o.keyword || '葬送的芙莉莲';
  const onProgress = typeof o.onProgress === 'function' ? o.onProgress : null;
  const out = list.slice();
  const limit = 2;
  let idx = 0;
  let doneCount = 0;
  let availCount = 0;

  async function worker() {
    while (idx < out.length) {
      const i = idx++;
      const rule = out[i];
      const res = await probeRuleAvailability(rule, kw);
      const avail = !!(res && res.available);
      if (avail) availCount++;
      out[i] = Object.assign({}, rule, {
        enabled: avail,
        probeStatus: avail ? 'ok' : 'fail',
        probeReason: (res && res.reason) || (avail ? '可用' : '不可用'),
        speedKBps: (res && res.speedKBps) || 0,
        latencyMs: (res && res.latencyMs) || 0,
        speedText: (res && res.speedText) || ''
      });
      logWarn('[probe] ' + rule.name + ' avail=' + avail + ' speed=' + out[i].speedKBps + ' lat=' + out[i].latencyMs + ' reason=' + out[i].probeReason);
      doneCount++;
      if (onProgress) {
        try { onProgress(doneCount, out.length, out[i]); } catch (e) {}
      }
    }
  }

  const workers = [];
  for (let w = 0; w < Math.min(limit, out.length); w++) workers.push(worker());
  await Promise.all(workers);
  const sorted = sortRulesByPerformance(out);
  return { rules: sorted, availableCount: availCount, totalCount: sorted.length };
}
