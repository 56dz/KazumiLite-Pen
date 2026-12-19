// 剧集视频离线缓存管理（支持 MP4 直链流式下载 & HLS M3U8 分片合并并封装为内置播放器最适用的 .mp4）
import { KEYS, getJson, setJson } from '../storage.js';
import { httpGet, loadHttpJson, headersToLines } from '../net.js';
import { resolveUrl, selectBestM3u8Variant, resolveEpisodeStream } from './rules.js';

const DEFAULT_CACHE_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
import { animeProgressKey, isSameAnime } from './library.js';

export const OFFLINE_CACHE_DIR = '/userdisk/kazumi_cache';

export function formatBytes(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b <= 0) return '0 B';
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
  if (b < 1024 * 1024 * 1024) return (b / (1024 * 1024)).toFixed(1) + ' MB';
  return (b / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}

function shortHash(str) {
  const s = String(str || '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function buildEpisodeCacheId(anime, epIdx, epName) {
  const aKey = animeProgressKey(anime) || 'anime';
  const idx = Math.max(0, Number(epIdx) || 0);
  const nameTag = String(epName || '').trim() || ('ep' + idx);
  return shortHash(aKey) + '_' + idx + '_' + shortHash(nameTag);
}

export function toFilePlayUrl(localPath) {
  const p = String(localPath || '').trim();
  if (!p) return '';
  if (p.indexOf('file://') === 0) return p;
  return 'file://' + (p.charAt(0) === '/' ? p : '/' + p);
}

export function normalizeVideoCache(raw) {
  const arr = Array.isArray(raw) ? raw : [];
  const out = [];
  const seen = {};
  for (let i = 0; i < arr.length; i++) {
    const it = arr[i];
    if (!it || typeof it !== 'object') continue;
    const id = String(it.cacheId || '').trim();
    if (!id || seen[id]) continue;
    seen[id] = 1;
    out.push({
      cacheId: id,
      animeKey: String(it.animeKey || ''),
      subjectId: Number(it.subjectId) || 0,
      name: String(it.name || ''),
      nameCn: String(it.nameCn || it.name || ''),
      cover: String(it.cover || ''),
      ruleName: String(it.ruleName || ''),
      epIdx: Math.max(0, Number(it.epIdx) || 0),
      epName: String(it.epName || ''),
      localPath: String(it.localPath || ''),
      status: String(it.status || 'done'), // downloading | done | error
      bytesDone: Math.max(0, Number(it.bytesDone) || 0),
      bytesTotal: Math.max(0, Number(it.bytesTotal) || 0),
      segDone: Math.max(0, Number(it.segDone) || 0),
      segTotal: Math.max(0, Number(it.segTotal) || 0),
      speedKBps: Math.max(0, Number(it.speedKBps) || 0),
      error: String(it.error || ''),
      at: Number(it.at) || 0
    });
  }
  out.sort((a, b) => (b.at || 0) - (a.at || 0));
  return out;
}

export async function loadVideoCache() {
  return normalizeVideoCache(await getJson(KEYS.videoCache, []));
}

export function saveVideoCache(list) {
  return setJson(KEYS.videoCache, normalizeVideoCache(list));
}

export function findCachedEpisode(list, anime, epIdx, epName) {
  if (!Array.isArray(list) || !list.length || !anime) return null;
  const idx = Math.max(0, Number(epIdx) || 0);
  const name = String(epName || '').trim();
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (!it || !isSameAnime(it, anime)) continue;
    if (Number(it.epIdx) === idx || (name && it.epName === name)) return it;
  }
  return null;
}

export function listCachedEpisodesForAnime(list, anime) {
  if (!Array.isArray(list) || !list.length || !anime) return [];
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (!it || it.status !== 'done' || !it.localPath) continue;
    if (!isSameAnime(it, anime)) continue;
    out.push(it);
  }
  out.sort((a, b) => (Number(a.epIdx) || 0) - (Number(b.epIdx) || 0));
  return out;
}

export function parseM3u8Segments(m3u8Text, baseUrl) {
  const lines = String(m3u8Text || '').split(/\r?\n/);
  const segments = [];
  let encrypted = false;
  let initUri = '';
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i].trim();
    if (!ln) continue;
    if (ln.indexOf('#EXT-X-KEY:') === 0 && !/METHOD=NONE/i.test(ln)) {
      encrypted = true;
    }
    if (ln.indexOf('#EXT-X-MAP:') === 0) {
      const m = /URI="([^"]+)"/i.exec(ln);
      if (m && m[1]) initUri = resolveUrl(baseUrl, m[1]);
    }
    if (ln.charAt(0) === '#') continue;
    const u = resolveUrl(baseUrl, ln);
    if (u && /^https?:\/\//i.test(u)) segments.push(u);
  }
  if (initUri && segments.length) {
    segments.unshift(initUri);
  }
  return { segments: segments, encrypted: encrypted };
}

export async function resolveDownloadPlan(streamUrl, headers) {
  const url = String(streamUrl || '').trim();
  if (!url) return { ok: false, message: '流地址为空' };
  const hdrs = Object.assign({}, headers || {});
  if (!/\.m3u8(?:$|\?)/i.test(url)) {
    const extM = /\.(mp4|mkv|flv|ts|mov|webm)(?:$|\?)/i.exec(url);
    return {
      ok: true,
      mode: 'single',
      url: url,
      ext: extM ? ('.' + extM[1].toLowerCase()) : '.mp4',
      headers: hdrs
    };
  }
  const r = await httpGet(url, { headers: hdrs, timeout: 12000, retries: 1 });
  if (!(r.statusCode >= 200 && r.statusCode < 300) || !r.body) {
    return { ok: false, message: 'M3U8 索引拉取失败 HTTP ' + r.statusCode };
  }
  let text = String(r.body);
  let base = url;
  if (text.indexOf('#EXT-X-STREAM-INF') >= 0) {
    const best = selectBestM3u8Variant(text, url);
    if (!best) return { ok: false, message: '未找到可用的子播放列表' };
    base = best;
    const r2 = await httpGet(base, { headers: hdrs, timeout: 12000, retries: 1 });
    if (!(r2.statusCode >= 200 && r2.statusCode < 300) || !r2.body) {
      return { ok: false, message: '子 M3U8 拉取失败 HTTP ' + r2.statusCode };
    }
    text = String(r2.body);
  }
  const parsed = parseM3u8Segments(text, base);
  if (parsed.encrypted) {
    return { ok: false, message: '暂不支持加密 HLS (AES-128) 离线缓存' };
  }
  if (!parsed.segments.length) {
    return { ok: false, message: 'M3U8 未包含有效分片' };
  }
  return {
    ok: true,
    mode: 'segments',
    segments: parsed.segments,
    ext: '.mp4',
    headers: hdrs
  };
}

export function verifyVideoCacheItems(list, modOverride) {
  const base = normalizeVideoCache(list);
  const mod = modOverride || null;
  if (!mod || typeof mod.fileInfo !== 'function') return base;
  const out = [];
  for (let i = 0; i < base.length; i++) {
    const it = base[i];
    if (it.status === 'done' && it.localPath) {
      try {
        const fi = mod.fileInfo(it.localPath);
        if (!fi || !fi.exists || !(fi.size > 0)) continue;
        out.push(Object.assign({}, it, { bytesDone: fi.size, bytesTotal: fi.size }));
        continue;
      } catch (e) {}
    }
    if (it.status === 'downloading') {
      // 上次异常退出的半成品视为失败，可重新缓存
      out.push(Object.assign({}, it, { status: 'error', error: '下载已中断' }));
      continue;
    }
    out.push(it);
  }
  return out;
}

export async function removeVideoCacheItem(item, modOverride) {
  const mod = modOverride || (await loadHttpJson());
  if (mod && typeof mod.removeFile === 'function' && item && item.localPath) {
    try { mod.removeFile(item.localPath); } catch (e) {}
  }
}

export function cleanupOrphanTmpFiles(mod, activeItems) {
  if (!mod || typeof mod.listDir !== 'function' || typeof mod.removeFile !== 'function') {
    return 0;
  }
  let entries = [];
  try {
    const r = mod.listDir(OFFLINE_CACHE_DIR);
    entries = Array.isArray(r) ? r : [];
  } catch (e) {
    return 0;
  }
  const activeSet = {};
  const list = Array.isArray(activeItems) ? activeItems : [];
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (!it) continue;
    if (typeof it === 'string') {
      activeSet[it] = 1;
    } else if (it.localPath) {
      const base = String(it.localPath).split('/').pop();
      if (base) activeSet[base + '.tmp'] = 1;
    }
  }
  let removed = 0;
  for (let i = 0; i < entries.length; i++) {
    const name = String(entries[i] || '');
    if (!name || !/\.tmp$/i.test(name)) continue;
    if (activeSet[name]) continue;
    try {
      mod.removeFile(OFFLINE_CACHE_DIR + '/' + name);
      removed++;
    } catch (e) {}
  }
  return removed;
}

export async function startEpisodeOfflineDownload(opts) {
  const o = opts || {};
  const anime = o.anime || {};
  const source = o.source || {};
  const epIdx = Math.max(0, Number(o.epIdx) || 0);
  const epName = String(o.epName || ('第' + (epIdx + 1) + '集'));
  const epUrl = String(o.epUrl || '');
  const mod = o.modOverride || (await loadHttpJson());

  if (!mod || typeof mod.startDownload !== 'function' || typeof mod.startSegDownload !== 'function') {
    return { ok: false, message: '当前环境不支持原生离线下载（需真机 libjsapi_httpjson.so）' };
  }
  if (typeof mod.ensureDir === 'function' && !mod.ensureDir(OFFLINE_CACHE_DIR)) {
    return { ok: false, message: '无法创建缓存目录 ' + OFFLINE_CACHE_DIR };
  }

  const resolved = o.resolvedStream || (await resolveEpisodeStream(source.rule, epUrl));
  if (!resolved || !resolved.ok || !resolved.url) {
    return { ok: false, message: (resolved && resolved.message) || '流地址解析失败' };
  }

  const reqHdrs = {
    'User-Agent': resolved.userAgent || DEFAULT_CACHE_UA,
    Referer: resolved.referer || ''
  };
  const plan = await resolveDownloadPlan(resolved.url, reqHdrs);
  if (!plan.ok) return plan;

  const cacheId = buildEpisodeCacheId(anime, epIdx, epName);
  const localPath = OFFLINE_CACHE_DIR + '/' + cacheId + plan.ext;
  const hdrLines = headersToLines(plan.headers);

  const jobId = plan.mode === 'segments'
    ? mod.startSegDownload(plan.segments.join('\n'), hdrLines, localPath)
    : mod.startDownload(plan.url, hdrLines, localPath);

  if (!(jobId > 0)) {
    return { ok: false, message: '启动后台下载任务失败' };
  }

  const aKey = animeProgressKey(anime) || (source.rule ? (source.rule.name + '::' + source.src) : cacheId);
  const record = {
    cacheId: cacheId,
    animeKey: aKey,
    subjectId: Number(anime.id || anime.subjectId) || 0,
    name: String(anime.name || anime.nameCn || ''),
    nameCn: String(anime.nameCn || anime.name || ''),
    cover: String(anime.cover || ''),
    ruleName: (source.rule && source.rule.name) || source.label || '',
    epIdx: epIdx,
    epName: epName,
    localPath: localPath,
    status: 'downloading',
    bytesDone: 0,
    bytesTotal: 0,
    segDone: 0,
    segTotal: plan.mode === 'segments' ? plan.segments.length : 0,
    speedKBps: 0,
    error: '',
    at: Date.now()
  };

  return { ok: true, jobId: jobId, record: record, mod: mod };
}
