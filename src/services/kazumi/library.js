// 本地收藏（追番）、观看历史、搜索历史与设置持久化（参照 Kazumi CollectType / HistoryModule）
import { KEYS, getJson, setJson } from '../storage.js';
import { normalizeAnimeTitleKey } from './rules.js';

export const COLLECT_TYPES = [
  { id: 'watching', label: '在看' },
  { id: 'wish', label: '想看' },
  { id: 'watched', label: '看过' },
  { id: 'on_hold', label: '搁置' },
  { id: 'dropped', label: '抛弃' }
];

export const DEFAULT_SETTINGS = {
  version: 2,
  themeColor: 'green',
  themeMode: 'oled',
  frostLevel: 'standard',
  bangumiAccel: 'mirror',
  rulesMirror: 'gitcode',
  imageAccel: 'mirror'
};

export function normalizeSettings(raw) {
  const base = Object.assign({}, DEFAULT_SETTINGS);
  if (!raw || typeof raw !== 'object') return base;
  if (typeof raw.themeColor === 'string' && raw.themeColor) base.themeColor = raw.themeColor;
  if (raw.themeMode === 'light' || raw.themeMode === 'oled' || raw.themeMode === 'dark') base.themeMode = raw.themeMode;
  if (raw.frostLevel === 'light' || raw.frostLevel === 'standard' || raw.frostLevel === 'deep') base.frostLevel = raw.frostLevel;
  if (raw.bangumiAccel === 'direct' || raw.bangumiAccel === 'mirror') base.bangumiAccel = raw.bangumiAccel;
  if (raw.rulesMirror === 'github' || raw.rulesMirror === 'gitcode') base.rulesMirror = raw.rulesMirror;
  if (raw.imageAccel === 'direct' || raw.imageAccel === 'mirror') base.imageAccel = raw.imageAccel;
  return base;
}

export async function loadSettings() {
  return normalizeSettings(await getJson(KEYS.settings, null));
}

export function saveSettings(s) {
  return setJson(KEYS.settings, normalizeSettings(s));
}

// ---- 追番收藏（全部记录，不设上限；支持 Bangumi 番剧与规则直搜番剧） ----
function buildCollectMatchers(collects) {
  const ids = {};
  const keys = {};
  const titles = {};
  const cols = Array.isArray(collects) ? collects : [];
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    if (!c) continue;
    const sid = Number(c.subjectId || c.id) || 0;
    if (sid > 0) ids[sid] = 1;
    const ak = String(c.animeKey || '') || animeProgressKey(c);
    if (ak) keys[ak] = 1;
    const tk = normalizeAnimeTitleKey(c.nameCn || c.name || '');
    if (tk) titles[tk] = 1;
  }
  return (item) => {
    if (!item || typeof item !== 'object') return false;
    const sid = Number(item.subjectId || item.id) || 0;
    if (sid > 0 && ids[sid]) return true;
    const ak = String(item.animeKey || '') || animeProgressKey(item);
    if (ak && keys[ak]) return true;
    const tk = normalizeAnimeTitleKey(item.nameCn || item.name || '');
    return !!(tk && titles[tk]);
  };
}

export function isSameAnime(a, b) {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const aid = Number(a.subjectId || a.id) || 0;
  const bid = Number(b.subjectId || b.id) || 0;
  if (aid > 0 && bid > 0 && aid === bid) return true;
  const ak = String(a.animeKey || '') || animeProgressKey(a);
  const bk = String(b.animeKey || '') || animeProgressKey(b);
  if (ak && bk && ak === bk) return true;
  const at = normalizeAnimeTitleKey(a.nameCn || a.name || '');
  const bt = normalizeAnimeTitleKey(b.nameCn || b.name || '');
  return !!(at && bt && at === bt);
}

export function normalizeCollects(raw) {
  const arr = Array.isArray(raw) ? raw : [];
  const out = [];
  const seenKeys = {};
  const seenIds = {};
  const seenTitles = {};
  for (let i = 0; i < arr.length; i++) {
    const it = arr[i];
    if (!it || typeof it !== 'object') continue;
    const sid = Number(it.id || it.subjectId) || 0;
    const name = String(it.name || it.nameCn || '').trim();
    const nameCn = String(it.nameCn || it.name || '').trim();
    const aKey = String(it.animeKey || '') || animeProgressKey({ id: sid, name: name, nameCn: nameCn, key: it.key });
    if (!aKey) continue;
    const tk = normalizeAnimeTitleKey(nameCn || name);
    if (seenKeys[aKey] || (sid > 0 && seenIds[sid]) || (tk && seenTitles[tk])) continue;
    seenKeys[aKey] = 1;
    if (sid > 0) seenIds[sid] = 1;
    if (tk) seenTitles[tk] = 1;
    out.push({
      animeKey: aKey,
      id: sid,
      name: name,
      nameCn: nameCn || name,
      cover: String(it.cover || ''),
      score: Number(it.score) || 0,
      airDate: String(it.airDate || ''),
      collectType: String(it.collectType || 'watching'),
      at: Number(it.at) || 0
    });
  }
  return out;
}

export function findCollect(list, anime) {
  if (!anime || !Array.isArray(list) || !list.length) return null;
  for (let i = 0; i < list.length; i++) {
    if (isSameAnime(list[i], anime)) return list[i];
  }
  return null;
}

export function upsertCollect(list, anime, collectType) {
  const base = normalizeCollects(list);
  if (!anime || typeof anime !== 'object') return base;
  const aKey = String(anime.animeKey || '') || animeProgressKey(anime);
  if (!aKey) return base;
  const prev = findCollect(base, anime);
  const filtered = base.filter((x) => !isSameAnime(x, anime));
  if (!collectType || collectType === 'none') return filtered;
  const sid = Number(anime.id || anime.subjectId) || (prev && prev.id) || 0;
  const name = String(anime.name || anime.nameCn || (prev && prev.name) || '').trim();
  const nameCn = String(anime.nameCn || anime.name || (prev && prev.nameCn) || name).trim();
  const nextKey = sid > 0 ? ('bgm:' + sid) : aKey;
  return [
    {
      animeKey: nextKey,
      id: sid,
      name: name,
      nameCn: nameCn,
      cover: String(anime.cover || (prev && prev.cover) || ''),
      score: Number(anime.score) || (prev && prev.score) || 0,
      airDate: String(anime.airDate || (prev && prev.airDate) || ''),
      collectType: collectType,
      at: Date.now()
    }
  ].concat(filtered);
}

export async function loadCollects() {
  return normalizeCollects(await getJson(KEYS.collects, []));
}

export function saveCollects(list) {
  return setJson(KEYS.collects, normalizeCollects(list));
}

// ---- 观看历史与播放进度（保留全部「在看」追番 + 最近观看的 10 部番） ----
export const RECENT_HISTORY_LIMIT = 10;
export const MAX_EPISODE_MARKS = 16;
export const RESUME_MIN_MS = 3000;
export const RESUME_END_MARGIN_MS = 5000;

export function animeProgressKey(anime) {
  if (!anime || typeof anime !== 'object') return '';
  const sid = Number(anime.subjectId || anime.id) || 0;
  if (sid > 0) return 'bgm:' + sid;
  const titleKey = normalizeAnimeTitleKey(anime.nameCn || anime.name || '');
  if (titleKey) return 'title:' + titleKey;
  if (anime.key) return String(anime.key);
  return '';
}

function normalizeEpisodeMap(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const entries = [];
  const ks = Object.keys(raw);
  for (let i = 0; i < ks.length; i++) {
    const k = String(ks[i]);
    const v = raw[k];
    if (!v || typeof v !== 'object') continue;
    entries.push({
      k: k,
      positionMs: Math.max(0, Number(v.positionMs) || 0),
      durationMs: Math.max(0, Number(v.durationMs) || 0),
      epName: String(v.epName || ''),
      at: Number(v.at) || 0
    });
  }
  entries.sort((a, b) => b.at - a.at);
  const out = {};
  for (let i = 0; i < entries.length && i < MAX_EPISODE_MARKS; i++) {
    const e = entries[i];
    out[e.k] = {
      positionMs: e.positionMs,
      durationMs: e.durationMs,
      epName: e.epName,
      at: e.at
    };
  }
  return out;
}

export function normalizeHistory(raw) {
  const arr = Array.isArray(raw) ? raw : [];
  const out = [];
  const seen = {};
  for (let i = 0; i < arr.length; i++) {
    const it = arr[i];
    if (!it) continue;
    const animeKey = String(it.animeKey || '') || animeProgressKey(it) || String(it.key || '');
    if (!animeKey || seen[animeKey]) continue;
    seen[animeKey] = 1;
    const epIdx = Math.max(0, Number(it.epIdx) || 0);
    const posMs = Math.max(0, Number(it.positionMs) || 0);
    const durMs = Math.max(0, Number(it.durationMs) || 0);
    const at = Number(it.at) || 0;
    const episodes = normalizeEpisodeMap(it.episodes);
    const epKey = String(epIdx);
    if (!episodes[epKey] && (posMs > 0 || it.epName)) {
      episodes[epKey] = {
        positionMs: posMs,
        durationMs: durMs,
        epName: String(it.epName || ''),
        at: at
      };
    }
    out.push({
      key: String(it.key || animeKey),
      animeKey: animeKey,
      subjectId: Number(it.subjectId) || 0,
      name: String(it.name || ''),
      nameCn: String(it.nameCn || it.name || ''),
      cover: String(it.cover || ''),
      ruleName: String(it.ruleName || ''),
      sourceSrc: String(it.sourceSrc || ''),
      roadIdx: Number(it.roadIdx) || 0,
      epIdx: epIdx,
      epName: String(it.epName || ''),
      epUrl: String(it.epUrl || ''),
      positionMs: posMs,
      durationMs: durMs,
      episodes: episodes,
      at: at
    });
  }
  out.sort((a, b) => (b.at || 0) - (a.at || 0));
  return out;
}

export function pruneHistory(list, collects) {
  const base = normalizeHistory(list);
  const isCollected = buildCollectMatchers(collects);
  const out = [];
  let recentCount = 0;
  for (let i = 0; i < base.length; i++) {
    const it = base[i];
    if (isCollected(it)) {
      out.push(it);
    } else if (recentCount < RECENT_HISTORY_LIMIT) {
      out.push(it);
      recentCount += 1;
    }
  }
  return out;
}

export function isResumablePosition(positionMs, durationMs) {
  const pos = Math.max(0, Number(positionMs) || 0);
  const dur = Math.max(0, Number(durationMs) || 0);
  if (pos < RESUME_MIN_MS) return false;
  if (dur > 0 && pos >= dur - RESUME_END_MARGIN_MS) return false;
  return true;
}

export function pushHistory(list, entry, collects) {
  const base = normalizeHistory(list);
  if (!entry) return pruneHistory(base, collects);
  const aKey = String(entry.animeKey || '') || animeProgressKey(entry) || String(entry.key || '');
  if (!aKey) return pruneHistory(base, collects);
  const now = Date.now();
  const prev = base.find((x) => x.animeKey === aKey) || null;
  const epIdx = Math.max(0, Number(entry.epIdx) || 0);
  const posMs = Math.max(0, Number(entry.positionMs) || 0);
  const durMs = Math.max(0, Number(entry.durationMs) || 0);
  const episodes = Object.assign({}, prev && prev.episodes ? prev.episodes : {});
  episodes[String(epIdx)] = {
    positionMs: posMs,
    durationMs: durMs,
    epName: String(entry.epName || ''),
    at: now
  };
  const merged = Object.assign({}, prev || {}, entry, {
    key: aKey,
    animeKey: aKey,
    subjectId: Number(entry.subjectId) || (prev && prev.subjectId) || 0,
    cover: entry.cover || (prev && prev.cover) || '',
    epIdx: epIdx,
    positionMs: posMs,
    durationMs: durMs,
    episodes: normalizeEpisodeMap(episodes),
    at: now
  });
  const rest = base.filter((x) => x.animeKey !== aKey);
  return pruneHistory([merged].concat(rest), collects);
}

export function findAnimeHistory(list, anime) {
  if (!anime || !Array.isArray(list) || !list.length) return null;
  const sid = Number(anime.subjectId || anime.id) || 0;
  const titleKey = normalizeAnimeTitleKey(anime.nameCn || anime.name || '');
  if (sid > 0) {
    const byId = list.find((x) => x && Number(x.subjectId) === sid);
    if (byId) return byId;
  }
  if (titleKey) {
    const byTitle = list.find((x) => x && normalizeAnimeTitleKey(x.nameCn || x.name || '') === titleKey);
    if (byTitle) return byTitle;
  }
  return null;
}

export function findEpisodeResumeMs(list, anime, epIdx) {
  const h = findAnimeHistory(list, anime);
  if (!h) return 0;
  const idx = Math.max(0, Number(epIdx) || 0);
  const epRec = h.episodes && h.episodes[String(idx)];
  if (epRec && isResumablePosition(epRec.positionMs, epRec.durationMs)) {
    return epRec.positionMs;
  }
  if (Number(h.epIdx) === idx && isResumablePosition(h.positionMs, h.durationMs)) {
    return h.positionMs;
  }
  return 0;
}

export async function loadHistory() {
  return normalizeHistory(await getJson(KEYS.history, []));
}

export function saveHistory(list, collects) {
  const pruned = collects !== undefined ? pruneHistory(list, collects) : normalizeHistory(list);
  return setJson(KEYS.history, pruned);
}

// ---- 单部番剧可用流、测速与剧集选集缓存（保留全部追番列表 + 最近 10 部，与观看历史一致） ----
export const RECENT_STREAM_CACHE_LIMIT = RECENT_HISTORY_LIMIT;
export const CHAPTER_CACHE_TTL_MS = 6 * 3600 * 1000;

function normalizeCachedRoads(rawRoads) {
  if (!Array.isArray(rawRoads) || !rawRoads.length) return [];
  const out = [];
  for (let i = 0; i < rawRoads.length; i++) {
    const rd = rawRoads[i];
    if (!rd || typeof rd !== 'object') continue;
    const rawEps = Array.isArray(rd.episodes) ? rd.episodes : [];
    const eps = [];
    for (let j = 0; j < rawEps.length; j++) {
      const ep = rawEps[j];
      if (!ep || typeof ep !== 'object') continue;
      const u = String(ep.url || '').trim();
      if (!u) continue;
      eps.push({
        name: String(ep.name || ('第' + (j + 1) + '集')),
        url: u
      });
    }
    if (eps.length) {
      out.push({
        name: String(rd.name || ('线路' + (out.length + 1))),
        episodes: eps
      });
    }
  }
  return out;
}

function normalizeCachedSource(s) {
  if (!s || typeof s !== 'object') return null;
  const ruleName = String(s.ruleName || s.label || '').trim();
  const src = String(s.src || '').trim();
  if (!ruleName || !src) return null;
  return {
    ruleName: ruleName,
    src: src,
    title: String(s.title || ''),
    available: !!s.available,
    speedKBps: Math.max(0, Number(s.speedKBps) || 0),
    latencyMs: Math.max(0, Number(s.latencyMs) || 0),
    speedText: String(s.speedText || ''),
    qualityScore: Math.max(0, Number(s.qualityScore) || 0),
    bestRoadIdx: Math.max(0, Number(s.bestRoadIdx) || 0),
    probeStatus: String(s.probeStatus || (s.available ? 'ok' : 'fail')),
    probeReason: String(s.probeReason || ''),
    chaptersAt: Math.max(0, Number(s.chaptersAt) || 0),
    roads: normalizeCachedRoads(s.roads)
  };
}

export function normalizeAnimeStreamCache(raw) {
  const arr = Array.isArray(raw) ? raw : [];
  const out = [];
  const seen = {};
  for (let i = 0; i < arr.length; i++) {
    const it = arr[i];
    if (!it || typeof it !== 'object') continue;
    const animeKey = String(it.animeKey || '') || animeProgressKey(it);
    if (!animeKey || seen[animeKey]) continue;
    const sources = [];
    const rawSrcs = Array.isArray(it.sources) ? it.sources : [];
    for (let j = 0; j < rawSrcs.length; j++) {
      const ns = normalizeCachedSource(rawSrcs[j]);
      if (ns) sources.push(ns);
    }
    if (!sources.length) continue;
    seen[animeKey] = 1;
    out.push({
      animeKey: animeKey,
      subjectId: Number(it.subjectId || it.id) || 0,
      name: String(it.name || ''),
      nameCn: String(it.nameCn || it.name || ''),
      sources: sources,
      at: Number(it.at) || 0
    });
  }
  out.sort((a, b) => (b.at || 0) - (a.at || 0));
  return out;
}

export function pruneAnimeStreamCache(list, collects) {
  const base = normalizeAnimeStreamCache(list);
  const isCollected = buildCollectMatchers(collects);
  const out = [];
  let recentCount = 0;
  for (let i = 0; i < base.length; i++) {
    const it = base[i];
    if (isCollected(it)) {
      out.push(it);
    } else if (recentCount < RECENT_STREAM_CACHE_LIMIT) {
      out.push(it);
      recentCount += 1;
    }
  }
  return out;
}

export function pushAnimeStreamCache(list, entry, collects) {
  const base = normalizeAnimeStreamCache(list);
  if (!entry || typeof entry !== 'object') return pruneAnimeStreamCache(base, collects);
  const aKey = String(entry.animeKey || '') || animeProgressKey(entry);
  if (!aKey) return pruneAnimeStreamCache(base, collects);
  const rawSrcs = Array.isArray(entry.sources) ? entry.sources : [];
  const sources = [];
  for (let i = 0; i < rawSrcs.length; i++) {
    const ns = normalizeCachedSource(rawSrcs[i]);
    if (ns) sources.push(ns);
  }
  if (!sources.length) return pruneAnimeStreamCache(base, collects);
  const now = Number(entry.at) || Date.now();
  const rec = {
    animeKey: aKey,
    subjectId: Number(entry.subjectId || entry.id) || 0,
    name: String(entry.name || entry.nameCn || ''),
    nameCn: String(entry.nameCn || entry.name || ''),
    sources: sources,
    at: now
  };
  const rest = base.filter((x) => !isSameAnime(x, rec));
  return pruneAnimeStreamCache([rec].concat(rest), collects);
}

export function findAnimeStreamCache(list, anime) {
  if (!anime || !Array.isArray(list) || !list.length) return null;
  for (let i = 0; i < list.length; i++) {
    if (isSameAnime(list[i], anime)) return list[i];
  }
  return null;
}

export async function loadAnimeStreamCache() {
  return normalizeAnimeStreamCache(await getJson(KEYS.animeStreamCache, []));
}

export function saveAnimeStreamCache(list, collects) {
  const pruned = collects !== undefined ? pruneAnimeStreamCache(list, collects) : normalizeAnimeStreamCache(list);
  return setJson(KEYS.animeStreamCache, pruned);
}

// ---- 搜索历史 ----
export function pushSearchHistory(list, kw) {
  const s = String(kw || '').trim();
  if (!s) return Array.isArray(list) ? list : [];
  const arr = (Array.isArray(list) ? list : []).filter((x) => x !== s);
  return [s].concat(arr).slice(0, 12);
}

export async function loadSearchHistory() {
  const arr = await getJson(KEYS.searchHistory, []);
  return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x) : [];
}

export function saveSearchHistory(list) {
  return setJson(KEYS.searchHistory, Array.isArray(list) ? list.slice(0, 12) : []);
}

export function formatTimeAgo(at, now) {
  const t = Number(at) || 0;
  if (!t) return '';
  const d = new Date(t);
  const n = new Date(Number(now) || Date.now());
  const p2 = (x) => (x < 10 ? '0' + x : String(x));
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, n)) return p2(d.getHours()) + ':' + p2(d.getMinutes());
  const y = new Date(n.getTime() - 86400000);
  if (sameDay(d, y)) return '昨天';
  return p2(d.getMonth() + 1) + '-' + p2(d.getDate());
}
