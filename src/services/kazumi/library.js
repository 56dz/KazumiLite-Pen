// 本地收藏（追番）、观看历史、搜索历史与设置持久化（参照 Kazumi CollectType / HistoryModule）
import { KEYS, getJson, setJson } from '../storage.js';
import { DM_MODE_DEFAULT, DM_SIZE_DEFAULT } from './danmaku.js';

export const COLLECT_TYPES = [
  { id: 'watching', label: '在看' },
  { id: 'wish', label: '想看' },
  { id: 'watched', label: '看过' },
  { id: 'on_hold', label: '搁置' },
  { id: 'dropped', label: '抛弃' }
];

export const BUFFER_SEC_OPTIONS = [0, 2, 3, 5, 8, 15];

export const DEFAULT_SETTINGS = {
  version: 1,
  themeColor: 'green',
  themeMode: 'dark',
  bangumiAccel: 'mirror',
  rulesMirror: 'gitcode',
  imageAccel: 'mirror',
  dmMode: DM_MODE_DEFAULT,
  dmSize: DM_SIZE_DEFAULT,
  autoNextEp: true,
  bufferSec: 3
};

export function normalizeSettings(raw) {
  const base = Object.assign({}, DEFAULT_SETTINGS);
  if (!raw || typeof raw !== 'object') return base;
  if (typeof raw.themeColor === 'string' && raw.themeColor) base.themeColor = raw.themeColor;
  if (raw.themeMode === 'light' || raw.themeMode === 'oled' || raw.themeMode === 'dark') base.themeMode = raw.themeMode;
  if (raw.bangumiAccel === 'direct' || raw.bangumiAccel === 'mirror') base.bangumiAccel = raw.bangumiAccel;
  if (raw.rulesMirror === 'github' || raw.rulesMirror === 'gitcode') base.rulesMirror = raw.rulesMirror;
  if (raw.imageAccel === 'direct' || raw.imageAccel === 'mirror') base.imageAccel = raw.imageAccel;
  if (raw.dmMode === 'off' || raw.dmMode === 'quarter' || raw.dmMode === 'half' || raw.dmMode === 'full') base.dmMode = raw.dmMode;
  if (raw.dmSize === 'small' || raw.dmSize === 'mid' || raw.dmSize === 'large') base.dmSize = raw.dmSize;
  if (typeof raw.autoNextEp === 'boolean') base.autoNextEp = raw.autoNextEp;
  if (typeof raw.bufferSec === 'number' && isFinite(raw.bufferSec) && raw.bufferSec >= 0 && raw.bufferSec <= 30) {
    base.bufferSec = Math.round(raw.bufferSec);
  }
  return base;
}

export async function loadSettings() {
  return normalizeSettings(await getJson(KEYS.settings, null));
}

export function saveSettings(s) {
  return setJson(KEYS.settings, normalizeSettings(s));
}

// ---- 追番收藏 ----
export function normalizeCollects(raw) {
  const arr = Array.isArray(raw) ? raw : [];
  const out = [];
  const seen = {};
  for (let i = 0; i < arr.length && out.length < 100; i++) {
    const it = arr[i];
    if (!it || !it.id || seen[it.id]) continue;
    seen[it.id] = 1;
    out.push({
      id: Number(it.id),
      name: String(it.name || ''),
      nameCn: String(it.nameCn || it.name || ''),
      cover: String(it.cover || ''),
      score: Number(it.score) || 0,
      airDate: String(it.airDate || ''),
      collectType: String(it.collectType || 'watching'),
      at: Number(it.at) || 0
    });
  }
  return out;
}

export function upsertCollect(list, anime, collectType) {
  const base = normalizeCollects(list);
  if (!anime || !anime.id) return base;
  const filtered = base.filter((x) => x.id !== anime.id);
  if (!collectType || collectType === 'none') return filtered;
  return [
    {
      id: Number(anime.id),
      name: String(anime.name || ''),
      nameCn: String(anime.nameCn || anime.name || ''),
      cover: String(anime.cover || ''),
      score: Number(anime.score) || 0,
      airDate: String(anime.airDate || ''),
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

// ---- 观看历史 ----
export const MAX_HISTORY = 40;

export function normalizeHistory(raw) {
  const arr = Array.isArray(raw) ? raw : [];
  const out = [];
  const seen = {};
  for (let i = 0; i < arr.length && out.length < MAX_HISTORY; i++) {
    const it = arr[i];
    if (!it || !it.key || seen[it.key]) continue;
    seen[it.key] = 1;
    out.push({
      key: String(it.key),
      subjectId: Number(it.subjectId) || 0,
      name: String(it.name || ''),
      nameCn: String(it.nameCn || it.name || ''),
      cover: String(it.cover || ''),
      ruleName: String(it.ruleName || ''),
      sourceSrc: String(it.sourceSrc || ''),
      roadIdx: Number(it.roadIdx) || 0,
      epIdx: Number(it.epIdx) || 0,
      epName: String(it.epName || ''),
      epUrl: String(it.epUrl || ''),
      positionMs: Math.max(0, Number(it.positionMs) || 0),
      durationMs: Math.max(0, Number(it.durationMs) || 0),
      at: Number(it.at) || 0
    });
  }
  return out;
}

export function pushHistory(list, entry) {
  const base = normalizeHistory(list);
  if (!entry || !entry.key) return base;
  const rest = base.filter((x) => x.key !== entry.key);
  return normalizeHistory([Object.assign({}, entry, { at: Date.now() })].concat(rest));
}

export async function loadHistory() {
  return normalizeHistory(await getJson(KEYS.history, []));
}

export function saveHistory(list) {
  return setJson(KEYS.history, normalizeHistory(list));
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
