// 页面与接口数据本地缓存（时间表 / 推荐番剧 / 番剧详情），支持 TTL 与离线兜底
import { KEYS, getJson, setJson } from '../storage.js';

export const CALENDAR_TTL_MS = 6 * 3600 * 1000;
export const POPULAR_TTL_MS = 6 * 3600 * 1000;
export const DETAIL_TTL_MS = 7 * 24 * 3600 * 1000;
export const MAX_CALENDAR_CACHE = 4;
export const MAX_POPULAR_CACHE = 8;
export const MAX_DETAIL_CACHE = 40;

function emptyStore() {
  return { version: 1, calendars: {}, popular: {}, details: {} };
}

export function normalizeDataCache(raw) {
  if (!raw || typeof raw !== 'object') return emptyStore();
  return {
    version: 1,
    calendars: raw.calendars && typeof raw.calendars === 'object' ? raw.calendars : {},
    popular: raw.popular && typeof raw.popular === 'object' ? raw.popular : {},
    details: raw.details && typeof raw.details === 'object' ? raw.details : {}
  };
}

function pruneMapByAt(map, maxCount) {
  const keys = Object.keys(map || {});
  if (keys.length <= maxCount) return map;
  keys.sort((a, b) => ((map[b] && map[b].at) || 0) - ((map[a] && map[a].at) || 0));
  const out = {};
  for (let i = 0; i < maxCount; i++) {
    out[keys[i]] = map[keys[i]];
  }
  return out;
}

export async function loadDataCache() {
  return normalizeDataCache(await getJson(KEYS.dataCache, null));
}

export function saveDataCache(store) {
  const norm = normalizeDataCache(store);
  norm.calendars = pruneMapByAt(norm.calendars, MAX_CALENDAR_CACHE);
  norm.popular = pruneMapByAt(norm.popular, MAX_POPULAR_CACHE);
  norm.details = pruneMapByAt(norm.details, MAX_DETAIL_CACHE);
  return setJson(KEYS.dataCache, norm);
}

export function getCalendarFromCache(store, seasonKey, nowMs) {
  const norm = normalizeDataCache(store);
  const k = String(seasonKey || 'current');
  const rec = norm.calendars[k];
  if (!rec || !Array.isArray(rec.days)) return null;
  const now = Number(nowMs) || Date.now();
  const expired = now - (Number(rec.at) || 0) > CALENDAR_TTL_MS;
  return { days: rec.days, at: rec.at || 0, expired: expired };
}

export function setCalendarInCache(store, seasonKey, days, nowMs) {
  const norm = normalizeDataCache(store);
  const k = String(seasonKey || 'current');
  if (!Array.isArray(days)) return norm;
  const next = Object.assign({}, norm, {
    calendars: Object.assign({}, norm.calendars, {
      [k]: { days: days, at: Number(nowMs) || Date.now() }
    })
  });
  next.calendars = pruneMapByAt(next.calendars, MAX_CALENDAR_CACHE);
  return next;
}

export function getPopularFromCache(store, tagKey, nowMs) {
  const norm = normalizeDataCache(store);
  const k = String(tagKey || '__all__');
  const rec = norm.popular[k];
  if (!rec || !Array.isArray(rec.items)) return null;
  const now = Number(nowMs) || Date.now();
  const expired = now - (Number(rec.at) || 0) > POPULAR_TTL_MS;
  return { items: rec.items, noMore: !!rec.noMore, at: rec.at || 0, expired: expired };
}

export function setPopularInCache(store, tagKey, items, noMore, nowMs) {
  const norm = normalizeDataCache(store);
  const k = String(tagKey || '__all__');
  if (!Array.isArray(items)) return norm;
  const next = Object.assign({}, norm, {
    popular: Object.assign({}, norm.popular, {
      [k]: { items: items, noMore: !!noMore, at: Number(nowMs) || Date.now() }
    })
  });
  next.popular = pruneMapByAt(next.popular, MAX_POPULAR_CACHE);
  return next;
}

export function getDetailFromCache(store, subjectId, nowMs) {
  const norm = normalizeDataCache(store);
  const k = String(Number(subjectId) || 0);
  if (k === '0') return null;
  const rec = norm.details[k];
  if (!rec || !rec.item) return null;
  const now = Number(nowMs) || Date.now();
  const expired = now - (Number(rec.at) || 0) > DETAIL_TTL_MS;
  return { item: rec.item, at: rec.at || 0, expired: expired };
}

export function setDetailInCache(store, subjectId, item, nowMs) {
  const norm = normalizeDataCache(store);
  const k = String(Number(subjectId) || 0);
  if (k === '0' || !item || typeof item !== 'object') return norm;
  const next = Object.assign({}, norm, {
    details: Object.assign({}, norm.details, {
      [k]: { item: item, at: Number(nowMs) || Date.now() }
    })
  });
  next.details = pruneMapByAt(next.details, MAX_DETAIL_CACHE);
  return next;
}

export function getDataCacheStats(store) {
  const norm = normalizeDataCache(store);
  const calCount = Object.keys(norm.calendars).length;
  const popCount = Object.keys(norm.popular).length;
  const detCount = Object.keys(norm.details).length;
  let estBytes = 0;
  try {
    estBytes = JSON.stringify(norm).length;
  } catch (e) {
    estBytes = 0;
  }
  return {
    calCount: calCount,
    popCount: popCount,
    detCount: detCount,
    totalCount: calCount + popCount + detCount,
    estBytes: estBytes
  };
}

export function clearDataCache() {
  const empty = emptyStore();
  return setJson(KEYS.dataCache, empty).then(() => empty);
}
