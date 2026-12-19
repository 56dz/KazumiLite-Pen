// 番剧封面本地磁盘缓存（支持首页 / 追番 / 历史 / 离线缓存秒开与离线展示）
import { KEYS, getJson, setJson } from '../storage.js';
import { loadHttpJson, headersToLines } from '../net.js';

export const COVER_CACHE_DIR = '/userdisk/kazumi_cache/covers';
export const MAX_COVER_CACHE = 160;
const DEFAULT_COVER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function shortHash(str) {
  const s = String(str || '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function emptyCoverStore() {
  return { version: 1, items: {} };
}

export function normalizeCoverCache(raw) {
  if (!raw || typeof raw !== 'object') return emptyCoverStore();
  const src = raw.items && typeof raw.items === 'object' ? raw.items : {};
  const items = {};
  const urls = Object.keys(src);
  for (let i = 0; i < urls.length; i++) {
    const u = String(urls[i] || '').trim();
    const rec = src[urls[i]];
    if (!u || !rec || typeof rec !== 'object' || !rec.path) continue;
    items[u] = {
      path: String(rec.path),
      size: Math.max(0, Number(rec.size) || 0),
      at: Number(rec.at) || 0
    };
  }
  return { version: 1, items: items };
}

export function coverPathForUrl(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  const m = /\.(jpe?g|png)(?:$|\?|&)/i.exec(u);
  const ext = m ? ('.' + m[1].toLowerCase().replace('jpeg', 'jpg')) : '.jpg';
  return COVER_CACHE_DIR + '/' + shortHash(u) + '_' + u.length + ext;
}

export function toLocalFileUri(localPath) {
  const p = String(localPath || '').trim();
  if (!p) return '';
  if (p.indexOf('file://') === 0) return p;
  return 'file://' + (p.charAt(0) === '/' ? p : '/' + p);
}

export function resolveCoverSrc(store, url) {
  const u = typeof url === 'string' ? url.trim() : '';
  if (!u) return '';
  if (u.indexOf('file://') === 0 || u.indexOf('data:') === 0) return u;
  const items = store && store.items ? store.items : null;
  const rec = items ? items[u] : null;
  if (rec && rec.path) return toLocalFileUri(rec.path);
  return u;
}

export function verifyCoverCache(store, modOverride) {
  const norm = normalizeCoverCache(store);
  const mod = modOverride || null;
  if (!mod || typeof mod.fileInfo !== 'function') return norm;
  const next = {};
  const urls = Object.keys(norm.items);
  for (let i = 0; i < urls.length; i++) {
    const u = urls[i];
    const rec = norm.items[u];
    try {
      const fi = mod.fileInfo(rec.path);
      if (fi && fi.exists && fi.size > 128) {
        next[u] = { path: rec.path, size: fi.size, at: rec.at || 0 };
      }
    } catch (e) {}
  }
  return { version: 1, items: next };
}

export function pruneCoverCache(store, modOverride, maxCount, pinnedUrls) {
  const norm = normalizeCoverCache(store);
  const cap = Math.max(20, Number(maxCount) || MAX_COVER_CACHE);
  const pinSet = {};
  if (Array.isArray(pinnedUrls)) {
    for (let i = 0; i < pinnedUrls.length; i++) {
      const pu = String(pinnedUrls[i] || '').trim();
      if (pu) pinSet[pu] = 1;
    }
  }
  const urls = Object.keys(norm.items);
  if (urls.length <= cap) return norm;
  urls.sort((a, b) => {
    const pa = pinSet[a] ? 1 : 0;
    const pb = pinSet[b] ? 1 : 0;
    if (pa !== pb) return pb - pa;
    return (norm.items[b].at || 0) - (norm.items[a].at || 0);
  });
  const kept = {};
  const mod = modOverride || null;
  for (let i = 0; i < urls.length; i++) {
    const u = urls[i];
    if (i < cap || pinSet[u]) {
      kept[u] = norm.items[u];
    } else if (mod && typeof mod.removeFile === 'function') {
      try { mod.removeFile(norm.items[u].path); } catch (e) {}
    }
  }
  return { version: 1, items: kept };
}

export async function loadCoverCache() {
  return normalizeCoverCache(await getJson(KEYS.coverCache, null));
}

export function saveCoverCache(store) {
  return setJson(KEYS.coverCache, normalizeCoverCache(store));
}

export async function clearCoverCache(store, modOverride) {
  const norm = normalizeCoverCache(store);
  const mod = modOverride || (await loadHttpJson());
  if (mod && typeof mod.removeFile === 'function') {
    const urls = Object.keys(norm.items);
    for (let i = 0; i < urls.length; i++) {
      const rec = norm.items[urls[i]];
      if (rec && rec.path) {
        try { mod.removeFile(rec.path); } catch (e) {}
      }
    }
  }
  const empty = emptyCoverStore();
  await setJson(KEYS.coverCache, empty);
  return empty;
}

export function getCoverCacheStats(store) {
  const norm = normalizeCoverCache(store);
  const urls = Object.keys(norm.items);
  let totalBytes = 0;
  for (let i = 0; i < urls.length; i++) {
    totalBytes += Number(norm.items[urls[i]].size) || 0;
  }
  return { count: urls.length, bytes: totalBytes };
}

export async function downloadCoverToCache(url, modOverride) {
  const u = typeof url === 'string' ? url.trim() : '';
  if (!u || !/^https?:\/\//i.test(u)) return { ok: false };
  const mod = modOverride || (await loadHttpJson());
  if (!mod || typeof mod.startDownload !== 'function' || typeof mod.downloadStatus !== 'function') {
    return { ok: false };
  }
  if (typeof mod.ensureDir === 'function' && !mod.ensureDir(COVER_CACHE_DIR)) {
    return { ok: false };
  }
  const dest = coverPathForUrl(u);
  if (typeof mod.fileInfo === 'function') {
    try {
      const existing = mod.fileInfo(dest);
      if (existing && existing.exists && existing.size > 128) {
        return { ok: true, url: u, path: dest, size: existing.size, at: Date.now() };
      }
    } catch (e) {}
  }
  const hdrLines = headersToLines({ 'User-Agent': DEFAULT_COVER_UA });
  const jobId = mod.startDownload(u, hdrLines, dest);
  if (!(jobId > 0)) return { ok: false };

  for (let tick = 0; tick < 60; tick++) {
    await new Promise((r) => setTimeout(r, 150));
    let st = null;
    try { st = mod.downloadStatus(jobId); } catch (e) {}
    if (!st) break;
    if (st.state === 'done') {
      if (typeof mod.fileInfo === 'function') {
        try {
          const fi = mod.fileInfo(dest);
          if (fi && fi.exists && fi.size > 128) {
            return { ok: true, url: u, path: dest, size: fi.size, at: Date.now() };
          }
        } catch (e2) {}
      }
      if (typeof mod.removeFile === 'function') {
        try { mod.removeFile(dest); } catch (e3) {}
      }
      return { ok: false };
    }
    if (st.state === 'error' || st.state === 'cancelled') {
      return { ok: false };
    }
  }
  if (typeof mod.cancelDownload === 'function') {
    try { mod.cancelDownload(jobId); } catch (e4) {}
  }
  return { ok: false };
}
