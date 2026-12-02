// Kazumi 规则引擎与纯 HTTP 视频流提取器（适配无 WebView 的 X6 Pro Falcon 运行时）
// 支持 KazumiRules 的 api(JSONPath) 与 xpath(HTML) 双模式、在线规则商店同步（GitCode 镜像 / GitHub），
// 以及从播放页 HTML / API / player_aaaa / iframe 中提取可直连 ffmpeg+MPP 硬解的 .mp4 / .m3u8 地址。
import { httpGet, httpGetJson, httpPostJson } from '../net.js';
import { KEYS, getJson, setJson, logWarn } from '../storage.js';

export const RULES_SHOP_GITCODE = 'https://raw.gitcode.com/gh_mirrors/ka/KazumiRules/raw/main/';
export const RULES_SHOP_GITHUB = 'https://raw.githubusercontent.com/Predidit/KazumiRules/main/';

const RULE_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';

// 预置已实测可用的核心规则（源自 Predidit/KazumiRules，用户无需联网更新即可开箱搜索播放）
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
      fieldSeparator: '$'
    }
  },
  {
    api: '5',
    type: 'anime',
    name: 'MXdm',
    version: '2.4',
    enabled: true,
    muliSources: true,
    useNativePlayer: true,
    userAgent: '',
    baseURL: 'https://www.dcc3.com',
    searchURL: 'https://www.dcc3.com/search/?wd=@keyword',
    searchMode: 'xpath',
    chapterMode: 'xpath',
    searchList: "//div[contains(@class, 'search')]/ul/li",
    searchName: '//h3/a',
    searchResult: '//h3/a',
    chapterRoads: "//div[@class='playlist']/div[@class='row']/ul",
    chapterResult: '//li/a',
    referer: 'https://www.dcc3.com/'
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
    searchList: "//div[contains(@class,'module-card-item')]",
    searchName: ".//a[contains(@class,'module-card-item-title')]",
    searchResult: ".//a[contains(@class,'module-card-item-title')]",
    chapterRoads: "//div[contains(@class,'module-play-list-content')]",
    chapterResult: './/a',
    referer: 'https://www.7sefun.top/'
  },
  {
    api: '9',
    type: 'anime',
    name: 'TvTFun',
    version: '1.3',
    enabled: false,
    muliSources: true,
    useNativePlayer: true,
    userAgent: '',
    baseURL: 'https://www.tvtfun.net',
    searchMode: 'api',
    chapterMode: 'xpath',
    searchApiConfig: {
      request: {
        method: 'GET',
        url: 'https://www.tvtfun.net/api/client/anime',
        query: { keyword: '@keyword', page: '1', pageSize: '24' }
      },
      listPath: '$.data.items[*]',
      namePath: '$.name',
      sourcePath: '$.slug',
      sourceTemplate: 'https://www.tvtfun.net/watch/@source/1'
    },
    chapterRoads: "//ol[contains(@class,'tvt-watch-episodes')]",
    chapterResult: '//li/a',
    referer: 'https://www.tvtfun.net/'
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
    chapterApiConfig: raw.chapterApiConfig || null
  };
}

export async function loadRules() {
  const saved = await getJson(KEYS.rules, null);
  if (Array.isArray(saved) && saved.length > 0) {
    const out = [];
    for (let i = 0; i < saved.length; i++) {
      const r = normalizeRule(saved[i]);
      if (r) out.push(r);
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

// ---------------- URL 拼接与模板替换 ----------------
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

function renderTemplate(tpl, vars) {
  let s = String(tpl || '');
  if (!vars) return s;
  const keys = Object.keys(vars);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const token = '@' + k;
    while (s.indexOf(token) >= 0) {
      s = s.replace(token, vars[k] == null ? '' : String(vars[k]));
    }
  }
  return s;
}

function renderDeep(val, vars) {
  if (typeof val === 'string') return renderTemplate(val, vars);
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
  if (!doc || typeof expr !== 'string') return [];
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

// ---------------- 轻量 HTML 树解析 & XPath 子集求值（纯 ES2020） ----------------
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
  const root = { tag: '#root', attrs: {}, text: '', children: [] };
  const stack = [root];
  const src = String(html || '');
  let pos = 0;
  const n = src.length;
  while (pos < n) {
    const lt = src.indexOf('<', pos);
    if (lt < 0) {
      const tail = decodeHtmlEntities(src.slice(pos));
      if (tail) stack[stack.length - 1].children.push({ tag: '#text', text: tail, attrs: {}, children: [] });
      break;
    }
    if (lt > pos) {
      const txt = decodeHtmlEntities(src.slice(pos, lt));
      if (txt) stack[stack.length - 1].children.push({ tag: '#text', text: txt, attrs: {}, children: [] });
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
    const el = { tag: tagName, attrs: attrs, text: '', children: [] };
    stack[stack.length - 1].children.push(el);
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

function matchPredicates(node, preds, siblingIndex) {
  for (let i = 0; i < preds.length; i++) {
    const p = preds[i].trim();
    if (!p) continue;
    if (/^\d+$/.test(p)) {
      if (siblingIndex !== parseInt(p, 10)) return false;
      continue;
    }
    let m = /^contains\(@([a-zA-Z0-9_-]+)\s*,\s*['"]([^'"]*)['"]\)$/.exec(p);
    if (m) {
      const av = String((node.attrs && node.attrs[m[1].toLowerCase()]) || '');
      if (av.indexOf(m[2]) < 0) return false;
      continue;
    }
    m = /^starts-with\(@([a-zA-Z0-9_-]+)\s*,\s*['"]([^'"]*)['"]\)$/.exec(p);
    if (m) {
      const av = String((node.attrs && node.attrs[m[1].toLowerCase()]) || '');
      if (av.indexOf(m[2]) !== 0) return false;
      continue;
    }
    m = /^@([a-zA-Z0-9_-]+)\s*=\s*['"]([^'"]*)['"]$/.exec(p);
    if (m) {
      const av = String((node.attrs && node.attrs[m[1].toLowerCase()]) || '');
      if (av !== m[2]) return false;
      continue;
    }
    m = /^@([a-zA-Z0-9_-]+)$/.exec(p);
    if (m) {
      if (!node.attrs || node.attrs[m[1].toLowerCase()] === undefined) return false;
      continue;
    }
    m = /^contains\(text\(\)\s*,\s*['"]([^'"]*)['"]\)$/.exec(p);
    if (m) {
      if (nodeText(node).indexOf(m[1]) < 0) return false;
      continue;
    }
  }
  return true;
}

function parseXPathStep(stepStr) {
  const preds = [];
  let i = 0;
  while (i < stepStr.length && stepStr.charAt(i) !== '[') i++;
  const name = stepStr.slice(0, i).trim();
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
  return { name: name, preds: preds };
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
      steps.push({ axis: axis, name: parsed.name, preds: parsed.preds });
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

export function evalXPathNodes(rootNode, expr) {
  if (!rootNode || !expr) return [];
  const steps = splitXPathSteps(expr);
  if (!steps.length) return [];
  // 注意：若子查询对单个元素传入 '//h3/a'，需要从 rootNode 子树找起
  let current = [rootNode];
  for (let s = 0; s < steps.length; s++) {
    const st = steps[s];
    if (st.axis === 'self' || st.name === '.') continue;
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
      if (st.axis === 'desc') {
        // 保持同一父节点下的兄弟计数语义
        const all = [];
        collectDescendants(base, all);
        // 计算每个元素在自己父元素同标签兄弟中的位置（1-based）
        const parentMap = new Map();
        const markChildren = (p) => {
          const counts = {};
          for (let k = 0; k < p.children.length; k++) {
            const ch = p.children[k];
            if (ch.tag === '#text') continue;
            counts[ch.tag] = (counts[ch.tag] || 0) + 1;
            parentMap.set(ch, counts[ch.tag]);
            markChildren(ch);
          }
        };
        markChildren(base);
        for (let k = 0; k < all.length; k++) {
          const cand = all[k];
          if (wantTag !== '*' && cand.tag !== wantTag) continue;
          const idx = parentMap.get(cand) || 1;
          if (matchPredicates(cand, st.preds, idx) && !seen.has(cand)) {
            seen.add(cand);
            next.push(cand);
          }
        }
      } else {
        let sibIdx = 0;
        for (let k = 0; k < base.children.length; k++) {
          const cand = base.children[k];
          if (cand.tag === '#text') continue;
          if (wantTag !== '*' && cand.tag !== wantTag) continue;
          sibIdx++;
          if (matchPredicates(cand, st.preds, sibIdx) && !seen.has(cand)) {
            seen.add(cand);
            next.push(cand);
          }
        }
      }
    }
    current = next;
  }
  return current;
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
  return String((first.attrs && (first.attrs.href || first.attrs['data-url'])) || '').trim();
}

// ---------------- 搜索 & 章节解析 ----------------
function buildQueryUrl(baseUrl, queryObj, vars) {
  const q = renderDeep(queryObj || {}, vars);
  const parts = [];
  const ks = Object.keys(q);
  for (let i = 0; i < ks.length; i++) {
    parts.push(encodeURIComponent(ks[i]) + '=' + encodeURIComponent(String(q[ks[i]] == null ? '' : q[ks[i]])));
  }
  if (!parts.length) return baseUrl;
  return baseUrl + (baseUrl.indexOf('?') >= 0 ? '&' : '?') + parts.join('&');
}

function ruleHeaders(rule) {
  const h = { 'User-Agent': rule.userAgent || RULE_UA };
  if (rule.referer) h.Referer = rule.referer;
  return h;
}

async function execApiRequest(reqCfg, vars, rule) {
  const method = String((reqCfg && reqCfg.method) || 'GET').toUpperCase();
  const baseHeaders = Object.assign({}, ruleHeaders(rule), renderDeep(reqCfg.headers || {}, vars));
  const rawUrl = renderTemplate(reqCfg.url || '', vars);
  if (method === 'POST') {
    const bodyObj = renderDeep(reqCfg.body || {}, vars);
    return httpPostJson(rawUrl, bodyObj, { headers: baseHeaders, timeout: 10000 });
  }
  const url = buildQueryUrl(rawUrl, reqCfg.query, vars);
  return httpGetJson(url, { headers: baseHeaders, timeout: 10000 });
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
        const name = String(evalJsonFirst(row, cfg.namePath || '$.name') || '').trim();
        const srcRaw = evalJsonFirst(row, cfg.sourcePath || '$.id');
        if (!name || srcRaw == null || srcRaw === '') continue;
        const src = cfg.sourceTemplate
          ? renderTemplate(cfg.sourceTemplate, { source: String(srcRaw) })
          : String(srcRaw);
        const danmakuRaw = cfg.danmakuPath ? String(evalJsonFirst(row, cfg.danmakuPath) || '') : '';
        items.push({
          ruleName: rule.name,
          name: name,
          src: src,
          danmakuHint: danmakuRaw
        });
      }
      return { ok: true, ruleName: rule.name, items: items };
    }

    // XPath HTML 搜索
    const url = renderTemplate(rule.searchURL, { keyword: encodeURIComponent(kw) });
    const r = await httpGet(url, { headers: ruleHeaders(rule), timeout: 15000 });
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
        src: resolveUrl(rule.baseURL, href)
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
            const epUrl = (pair[1] || pair[0] || '').trim();
            if (!epUrl) continue;
            const finalUrl = cfg.episodePage && cfg.episodePage.url
              ? buildQueryUrl(cfg.episodePage.url, cfg.episodePage.query, { source: src, episodeUrl: epUrl })
              : resolveUrl(rule.baseURL, epUrl);
            eps.push({
              name: epName,
              url: finalUrl,
              rawUrl: epUrl,
              danmakuUrl: dmList[j] || ''
            });
          }
          if (eps.length) {
            roads.push({ name: (rNames[i] || ('线路' + (i + 1))).trim(), episodes: eps });
          }
        }
        return { ok: true, roads: roads };
      }

      // nested format
      const roadNodes = evalJsonPath(r.data, cfg.roadsPath || '$');
      const roads = [];
      for (let i = 0; i < roadNodes.length; i++) {
        const rn = roadNodes[i];
        const rName = cfg.roadNamePath ? String(evalJsonFirst(rn, cfg.roadNamePath) || '') : ('线路' + (i + 1));
        const epNodes = evalJsonPath(rn, cfg.episodesPath || '$.episodes[*]');
        const eps = [];
        for (let j = 0; j < epNodes.length; j++) {
          const en = epNodes[j];
          const epName = String(evalJsonFirst(en, cfg.episodeNamePath || '$.title') || ('第' + (j + 1) + '集'));
          const epVal = String(evalJsonFirst(en, cfg.episodeUrlPath || '$.url') || '');
          if (!epVal) continue;
          const finalUrl = cfg.episodePage && cfg.episodePage.url
            ? buildQueryUrl(renderTemplate(cfg.episodePage.url, { source: src, episodeUrl: epVal }), cfg.episodePage.query, { source: src, episodeUrl: epVal })
            : resolveUrl(rule.baseURL, epVal);
          eps.push({ name: epName, url: finalUrl, rawUrl: epVal, danmakuUrl: '' });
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
        const href = typeof a === 'string' ? a : (a.attrs && a.attrs.href) || '';
        const name = typeof a === 'string' ? ('第' + (j + 1) + '集') : (nodeText(a) || ('第' + (j + 1) + '集'));
        if (!href || href.charAt(0) === '#' || href.indexOf('javascript:') === 0) continue;
        if (usedTreeFallback && !/(?:\/play\/|\/vod\/play|\/ep\/|\/watch\/|\/v\/)/i.test(href)) continue;
        eps.push({ name: name, url: resolveUrl(rule.baseURL, href), danmakuUrl: '' });
      }
      if (eps.length) roads.push({ name: '线路 ' + (roads.length + 1), episodes: eps });
    }
    logWarn('[rules] chapters ' + rule.name + ' url=' + detailUrl + ' http=' + r.statusCode + ' len=' + r.body.length + ' roadNodes=' + roadNodes.length + ' roads=' + roads.length);
    return { ok: true, roads: roads };
  } catch (e) {
    logWarn('[rules] chapters ' + rule.name + ' err: ' + (e && e.message));
    return { ok: false, roads: [], message: (e && e.message) || '选集解析失败' };
  }
}

// ---------------- 纯 HTTP / JS 视频流提取（无需 WebView） ----------------
const DIRECT_MEDIA_RE = /^https?:\/\/[^\s"'<>]+\.(?:m3u8|mp4|flv|mkv|webm)(?:[?#][^\s"'<>]*)?$/i;

function decodeBase64Ascii(str) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  let out = '';
  let i = 0;
  const s = String(str || '').replace(/[^A-Za-z0-9+/=]/g, '');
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

export function extractMediaFromHtml(html, baseUrl) {
  const src = String(html || '');
  // 1) MacCMS player_aaaa
  const pa = /player_aaaa\s*=\s*(\{[\s\S]*?\})\s*(?:;|<\/script>)/i.exec(src);
  if (pa) {
    try {
      const obj = JSON.parse(pa[1]);
      let u = String(obj.url || '');
      if (obj.encrypt === 1 || obj.encrypt === '1') {
        try { u = decodeURIComponent(u); } catch (e) { /* keep */ }
      } else if (obj.encrypt === 2 || obj.encrypt === '2') {
        try { u = decodeURIComponent(decodeBase64Ascii(u)); } catch (e) { /* keep */ }
      }
      u = u.replace(/\\\//g, '/').trim();
      if (/^https?:\/\/[^\s"'<>]+\.(?:m3u8|mp4|flv)/i.test(u)) {
        return { url: u, kind: 'player_aaaa' };
      }
    } catch (e) { /* continue */ }
  }
  // 2) 直接嵌入在 HTML/JS 里的 m3u8 / mp4 URL
  const mediaMatches = src.match(/https?:(?:\\\/\\\/|\/\/)[^\s"'<>\\]+\.(?:m3u8|mp4)(?:[^\s"'<>\\]*)/gi);
  if (mediaMatches && mediaMatches.length) {
    for (let i = 0; i < mediaMatches.length; i++) {
      const cand = mediaMatches[i].replace(/\\\//g, '/');
      if (!/logo|poster|preview|thumb|ad\.mp4/i.test(cand)) {
        return { url: cand, kind: 'regex' };
      }
    }
  }
  // 3) <video> / <source>
  const vm = /<(?:video|source)[^>]+src=["']([^"']+)["']/i.exec(src);
  if (vm && vm[1]) {
    const vu = resolveUrl(baseUrl, vm[1]);
    if (/^https?:\/\//i.test(vu)) return { url: vu, kind: 'video_tag' };
  }
  // 4) <iframe> 嵌套播放器页（供上层单跳跟踪）
  const im = /<iframe[^>]+src=["']([^"']+)["']/i.exec(src);
  if (im && im[1]) {
    return { iframe: resolveUrl(baseUrl, im[1]), kind: 'iframe' };
  }
  return null;
}

// 解析 m3u8 时长（毫秒）：若遇到 master playlist 自动追一层变体并累计 #EXTINF
export async function probeM3u8DurationMs(m3u8Url, headers) {
  try {
    const r = await httpGet(m3u8Url, { headers: headers, timeout: 6000 });
    if (!(r.statusCode >= 200 && r.statusCode < 300) || !r.body) return 0;
    const text = String(r.body);
    if (text.indexOf('#EXT-X-STREAM-INF') >= 0) {
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i].trim();
        if (ln && ln.charAt(0) !== '#') {
          return probeM3u8DurationMs(resolveUrl(m3u8Url, ln), headers);
        }
      }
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

export async function resolveEpisodeStream(rule, epUrl) {
  const raw = String(epUrl || '').trim();
  if (!raw) return { ok: false, message: '集数地址为空' };
  const hdrs = ruleHeaders(rule || {});
  const referer = (rule && (rule.referer || rule.baseURL)) || '';
  const ua = (rule && rule.userAgent) || RULE_UA;

  if (DIRECT_MEDIA_RE.test(raw)) {
    const dur = /\.m3u8(?:$|\?)/i.test(raw) ? await probeM3u8DurationMs(raw, hdrs) : 0;
    return { ok: true, url: raw, referer: referer, userAgent: ua, durationMs: dur };
  }

  try {
    const r = await httpGet(raw, { headers: hdrs, timeout: 10000 });
    if (!(r.statusCode >= 200 && r.statusCode < 300) || !r.body) {
      return { ok: false, message: '播放页请求失败 HTTP ' + r.statusCode };
    }
    const hit = extractMediaFromHtml(r.body, raw);
    if (hit && hit.url) {
      const dur = /\.m3u8(?:$|\?)/i.test(hit.url) ? await probeM3u8DurationMs(hit.url, hdrs) : 0;
      return { ok: true, url: hit.url, referer: referer || raw, userAgent: ua, durationMs: dur };
    }
    if (hit && hit.iframe) {
      const r2 = await httpGet(hit.iframe, { headers: Object.assign({}, hdrs, { Referer: raw }), timeout: 10000 });
      if (r2.statusCode >= 200 && r2.statusCode < 300 && r2.body) {
        const hit2 = extractMediaFromHtml(r2.body, hit.iframe);
        if (hit2 && hit2.url) {
          const dur = /\.m3u8(?:$|\?)/i.test(hit2.url) ? await probeM3u8DurationMs(hit2.url, hdrs) : 0;
          return { ok: true, url: hit2.url, referer: hit.iframe, userAgent: ua, durationMs: dur };
        }
      }
    }
    return { ok: false, message: '该源需要浏览器 JS 解析，暂未提取到直链（请尝试换源）' };
  } catch (e) {
    return { ok: false, message: (e && e.message) || '流解析异常' };
  }
}
