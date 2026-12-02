// Kazumi 弹幕解析与原生 dm_overlay.c 喂送（参考 PenBili danmaku.js 与 Kazumi DanmakuEntry）
import { httpGet } from '../net.js';
import { logWarn } from '../storage.js';

export const DM_MODES = ['off', 'quarter', 'half', 'full'];
export const DM_MODE_LABELS = { off: '弹幕关', quarter: '弹幕 1/4', half: '弹幕 1/2', full: '弹幕全屏' };
export const DM_MODE_DEFAULT = 'quarter';

export const DM_SIZES = ['small', 'mid', 'large'];
export const DM_SIZE_LABELS = { small: '小', mid: '中', large: '大' };
export const DM_SIZE_PX = { small: 16, mid: 22, large: 26 };
export const DM_SIZE_DEFAULT = 'small';

export const DM_SCROLL_LIFE_MS = 8000;
export const DM_FIXED_LIFE_MS = 4000;
export const DM_FEED_TEXT_MAX = 80;

function toInt(v) {
  const n = Number(v);
  return !isFinite(n) || n < 0 ? 0 : Math.floor(n);
}

function decodeXmlEntities(s) {
  return String(s || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function cleanFeedText(s) {
  let t = String(s == null ? '' : s).replace(/[|\r\n]/g, '').replace(/[\u0000-\u001f\u007f]/g, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  return t.length > DM_FEED_TEXT_MAX ? t.slice(0, DM_FEED_TEXT_MAX) : t;
}

// 解析 DanDanPlay / B 站标准 XML (<d p="秒,模式,字号,颜色,...">内容</d>)
export function parseDanmakuXml(xml) {
  const src = String(xml || '');
  const list = [];
  const re = /<d\s+p="([^"]+)"[^>]*>([\s\S]*?)<\/d>/gi;
  let m;
  let seq = 1;
  while ((m = re.exec(src)) !== null) {
    const parts = m[1].split(',');
    const sec = parseFloat(parts[0]);
    if (!isFinite(sec) || sec < 0) continue;
    const rawMode = parseInt(parts[1], 10) || 1;
    // dm_overlay.c 认 1=滚动 4=底部 5=顶部
    const mode = rawMode === 4 || rawMode === 5 ? rawMode : 1;
    // B站 XML: parts[2]=fontsize, parts[3]=color; DanDanPlay XML 同格式
    let color = 0xffffff;
    if (parts.length >= 4 && /^\d+$/.test(parts[3])) {
      color = parseInt(parts[3], 10) || 0xffffff;
    } else if (parts.length >= 3 && /^\d+$/.test(parts[2]) && parseInt(parts[2], 10) > 100) {
      color = parseInt(parts[2], 10) || 0xffffff;
    }
    const text = cleanFeedText(decodeXmlEntities(m[2]));
    if (!text) continue;
    list.push({
      idStr: 'x' + (seq++),
      progress: Math.round(sec * 1000),
      mode: mode,
      color: color & 0xffffff,
      fontsize: 25,
      text: text
    });
  }
  list.sort((a, b) => a.progress - b.progress);
  return list;
}

// 解析 DanDanPlay JSON ({ comments: [{ p: "time,type,color,source", m: "text", cid }] })
export function parseDanmakuJson(data) {
  const comments = data && Array.isArray(data.comments) ? data.comments : [];
  const list = [];
  for (let i = 0; i < comments.length; i++) {
    const c = comments[i];
    if (!c || typeof c.p !== 'string') continue;
    const parts = c.p.split(',');
    const sec = parseFloat(parts[0]);
    if (!isFinite(sec) || sec < 0) continue;
    const rawMode = parseInt(parts[1], 10) || 1;
    const mode = rawMode === 4 || rawMode === 5 ? rawMode : 1;
    const color = (parseInt(parts[2], 10) || 0xffffff) & 0xffffff;
    const text = cleanFeedText(c.m);
    if (!text) continue;
    list.push({
      idStr: String(c.cid || ('d' + (i + 1))),
      progress: Math.round(sec * 1000),
      mode: mode,
      color: color,
      fontsize: 25,
      text: text
    });
  }
  list.sort((a, b) => a.progress - b.progress);
  return list;
}

export function pickWindow(list, posMs) {
  const src = Array.isArray(list) ? list : [];
  const q = Number(posMs);
  if (!isFinite(q)) return [];
  const out = [];
  for (let i = 0; i < src.length; i++) {
    const it = src[i];
    if (!it) continue;
    const life = it.mode === 4 || it.mode === 5 ? DM_FIXED_LIFE_MS : DM_SCROLL_LIFE_MS;
    if (q >= it.progress && q < it.progress + life) out.push(it);
  }
  return out;
}

// 构造 PenBili native dmFeed() 需要的行格式: id|progress|mode|color|fontsize|content
export function buildFeedText(list) {
  const src = Array.isArray(list) ? list : [];
  const lines = [];
  for (let i = 0; i < src.length; i++) {
    const it = src[i];
    if (!it || !it.text) continue;
    lines.push(
      String(it.idStr || i) + '|' +
      toInt(it.progress) + '|' +
      toInt(it.mode || 1) + '|' +
      toInt(it.color || 0xffffff) + '|' +
      toInt(it.fontsize || 25) + '|' +
      it.text
    );
  }
  return lines.join('\n');
}

export async function fetchDanmakuFromUrl(url) {
  if (!url || typeof url !== 'string') return { ok: false, list: [] };
  try {
    const r = await httpGet(url, { timeout: 10000 });
    if (!(r.statusCode >= 200 && r.statusCode < 300) || !r.body) {
      return { ok: false, list: [], message: 'HTTP ' + r.statusCode };
    }
    const body = String(r.body).trim();
    if (body.charAt(0) === '{') {
      const parsed = JSON.parse(body);
      const list = parseDanmakuJson(parsed);
      return { ok: true, list: list };
    }
    const list = parseDanmakuXml(body);
    return { ok: true, list: list };
  } catch (e) {
    logWarn('[danmaku] fetch error: ' + (e && e.message));
    return { ok: false, list: [], message: (e && e.message) || '弹幕加载失败' };
  }
}

export function dmModeToInt(mode) {
  if (mode === 'full') return 1;
  if (mode === 'half') return 2;
  if (mode === 'quarter') return 3;
  return 0;
}
