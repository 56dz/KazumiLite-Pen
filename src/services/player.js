// 播放器服务模块：
// - 在线播放：调用有道词典笔系统自带视频播放器（8001661999525016），并通过隐藏 <video> 预设蓝牙 A2DP / 扬声器路由
// - 离线缓存播放：拉起应用内全能播放器（pages/player + libjsapi_player2.so，支持进度条、暂停、双指缩放移动、倍速）
import { loadHttpJson } from './net.js';
import { logWarn } from './storage.js';

export const SYSTEM_VIDEO_PLAYER_APPID = '8001661999525016';
export const BUILTIN_PLAYER_PAGE = 'player';

let cachedModule = null;
let cachedModuleName = '';
let cachedLoadError = '';

function fail(code, message) {
  return { ok: false, code: code || 'PLAYER_ERROR', message: message || '播放器调用失败' };
}

export function resetPlayerModuleCache(mockMod) {
  cachedModule = mockMod || null;
  cachedModuleName = mockMod ? 'mock' : '';
  cachedLoadError = '';
}

export function isLocalPlayUrl(s) {
  if (typeof s !== 'string') return false;
  const t = s.trim();
  if (!t || t.indexOf('..') >= 0 || /[\r\n\0"'<>`]/.test(t)) return false;
  return /^file:\/\/\/userdisk\/[^\s"'<>`]+$/i.test(t) || /^\/userdisk\/[^\s"'<>`]+$/i.test(t);
}

export function toNativeInput(s) {
  if (typeof s !== 'string') return '';
  const t = s.trim();
  if (/^file:\/\//i.test(t)) return t.replace(/^file:\/\//i, '');
  return t;
}

export function isSafeInput(s) {
  if (typeof s !== 'string' || !s.length || s.length > 2048) return false;
  if (/[\r\n\0"'<>`]/.test(s)) return false;
  if (/^https?:\/\/[^\s"'<>`]+$/i.test(s)) return true;
  if (isLocalPlayUrl(s)) return true;
  return false;
}

export function isSafeHeaderVal(s) {
  if (s === undefined || s === null || s === '') return true;
  if (typeof s !== 'string' || s.length > 1024) return false;
  return !/[\r\n\0]/.test(s);
}

async function loadImpl(name) {
  try {
    if (typeof $falcon !== 'undefined' && $falcon && $falcon.jsapi && $falcon.jsapi[name]) {
      return { cand: $falcon.jsapi[name], err: '' };
    }
  } catch (e) {}
  try {
    const mod = await import(name);
    const cand = (mod && mod.default && typeof mod.default.open === 'function')
      ? mod.default
      : ((mod && typeof mod.open === 'function') ? mod : null);
    if (cand) return { cand: cand, err: '' };
    return { cand: null, err: 'export missing' };
  } catch (e) {
    return { cand: null, err: String((e && e.message) || e || 'import error') };
  }
}

export async function getPlayerModule() {
  if (cachedModule) return cachedModule;
  const r2 = await loadImpl('player2');
  if (r2.cand) {
    cachedModule = r2.cand;
    cachedModuleName = 'player2';
    cachedLoadError = '';
    return cachedModule;
  }
  const r1 = await loadImpl('player');
  if (r1.cand) {
    cachedModule = r1.cand;
    cachedModuleName = 'player';
    cachedLoadError = '';
    return cachedModule;
  }
  cachedLoadError = 'player2: ' + r2.err + '; player: ' + r1.err;
  return null;
}

export function playerBackendName() {
  return cachedModuleName || '';
}

function call(fn, args) {
  if (!cachedModule || typeof cachedModule[fn] !== 'function') {
    return fail('PLAYER_UNSUPPORTED', cachedLoadError || ('不支持 ' + fn));
  }
  try {
    const res = cachedModule[fn].apply(cachedModule, args || []);
    return res && typeof res === 'object' ? res : { ok: true, value: res };
  } catch (e) {
    return fail('PLAYER_THROW', String((e && e.message) || e || fn));
  }
}

function callOptional(fn, args) {
  if (!cachedModule || typeof cachedModule[fn] !== 'function') {
    return fail('PLAYER_UNSUPPORTED', '当前模块不支持 ' + fn);
  }
  try {
    const res = cachedModule[fn].apply(cachedModule, args || []);
    return res && typeof res === 'object' ? res : { ok: true, value: res };
  } catch (e) {
    return fail('PLAYER_THROW', String((e && e.message) || e || fn));
  }
}

function intOr(v, dflt) {
  if (v === undefined || v === null || v === '') return dflt;
  const n = Math.round(Number(v));
  return isFinite(n) ? n : dflt;
}

export function buildOpenArgs(opts) {
  const o = opts || {};
  const rect = o.rect || { x: 0, y: 0, width: 0, height: 0 };
  const cap = Math.round(Number(o.fpsCap) || 0);
  let liveFlag = -1;
  if (o.isLive === true) liveFlag = 1;
  else if (o.isLive === false) liveFlag = 0;
  return [
    toNativeInput(o.input),
    Math.max(0, Math.round(o.startMs || 0)),
    Math.max(0, Math.round(o.durationMs || 0)),
    Math.max(1, Math.round(o.fps || 24)),
    o.audio === false ? 0 : 1,
    o.transpose === 0 ? 0 : o.transpose === 2 ? 2 : o.transpose === 3 ? 3 : 1,
    Math.round(rect.x),
    Math.round(rect.y),
    Math.round(rect.width),
    Math.round(rect.height),
    typeof o.audioDevice === 'string' ? o.audioDevice : '',
    typeof o.userAgent === 'string' ? o.userAgent : '',
    typeof o.referer === 'string' ? o.referer : '',
    typeof o.input2 === 'string' ? o.input2 : '',
    cap > 0 ? cap : 0,
    liveFlag
  ];
}

function deviceArgs(opts) {
  const o = opts || {};
  const sw = intOr(o.swScale, 0);
  const buf = intOr(o.bufScale, 100);
  const cx = intOr(o.cropX, 0);
  const cy = intOr(o.cropY, 0);
  return [
    intOr(o.panelOffset, -1),
    intOr(o.planeId, 0),
    sw >= 1 && sw <= 3 ? sw : 0,
    buf < 50 ? 50 : buf > 400 ? 400 : buf,
    cx > 0 && cx <= 2048 ? cx : 0,
    cy > 0 && cy <= 2048 ? cy : 0
  ];
}

export async function openSession(opts) {
  const m = await getPlayerModule();
  if (!m) return fail('PLAYER_NATIVE_MISSING', '播放器模块不可用（libjsapi_player2.so）');
  const o = opts || {};
  if (!isSafeInput(o.input)) return fail('PLAYER_BAD_INPUT', '播放地址不合法');
  if (!isSafeHeaderVal(o.userAgent) || !isSafeHeaderVal(o.referer)) {
    return fail('PLAYER_BAD_HEADERS', '请求头参数不合法');
  }
  const rect = o.rect || null;
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return fail('PLAYER_BAD_RECT', '视频矩形未计算');
  const res = call('open', buildOpenArgs(o).concat(deviceArgs(o)).concat([intOr(o.logicalW, 0), intOr(o.logicalH, 0)]));
  if (res && res.ok === false && !res.code) res.code = 'PLAYER_OPEN_FAILED';
  return res;
}

export async function pause() {
  await getPlayerModule();
  return call('pause', []);
}

export async function resume() {
  await getPlayerModule();
  return call('resume', []);
}

export async function seek(positionMs) {
  await getPlayerModule();
  return call('seek', [Math.max(0, Math.round(positionMs || 0))]);
}

export async function stop() {
  await getPlayerModule();
  return call('stop', []);
}

export async function release() {
  await getPlayerModule();
  return call('release', []);
}

export async function status() {
  await getPlayerModule();
  return call('status', []);
}

export async function recover() {
  await getPlayerModule();
  return callOptional('recover', []);
}

export async function setVideoRect(x, y, w, h) {
  await getPlayerModule();
  return callOptional('setRect', [
    Math.round(Number(x) || 0),
    Math.round(Number(y) || 0),
    Math.round(Number(w) || 0),
    Math.round(Number(h) || 0)
  ]);
}

export async function setVideoZoom(x, y, w, h) {
  await getPlayerModule();
  return callOptional('setZoom', [
    Math.round(Number(x) || 0),
    Math.round(Number(y) || 0),
    Math.round(Number(w) || 0),
    Math.round(Number(h) || 0)
  ]);
}

export async function setVideoZoomView(x, y, w, h) {
  await getPlayerModule();
  return callOptional('setZoomView', [
    Math.round(Number(x) || 0),
    Math.round(Number(y) || 0),
    Math.round(Number(w) || 0),
    Math.round(Number(h) || 0)
  ]);
}

export async function zoomStat() {
  await getPlayerModule();
  return callOptional('zoomStat', []);
}

export async function setRate(rate) {
  await getPlayerModule();
  const r = Number(rate);
  const clamped = isFinite(r) ? Math.max(0.5, Math.min(2.0, r)) : 1.0;
  return callOptional('setRate', [clamped]);
}

export async function getConnectedBluetoothMac(modOverride) {
  try {
    const m = modOverride || (await getPlayerModule()) || (await loadHttpJson());
    if (m && typeof m.btStatus === 'function') {
      const r = await m.btStatus();
      if (r && r.ok && r.connected && typeof r.mac === 'string' && r.mac.trim()) {
        return r.mac.trim();
      }
      if (r && r.ok) return '';
    }
  } catch (e) {}
  return '';
}

export async function getHardwareInfo(modOverride) {
  const empty = { hardwareModel: '', boardModel: '', osBuild: '' };
  try {
    const m = modOverride || (await getPlayerModule());
    if (m && typeof m.info === 'function') {
      const r = await m.info();
      if (r && typeof r === 'object') {
        const hw = typeof r.hardwareModel === 'string' ? r.hardwareModel.trim() : '';
        const bd = typeof r.boardModel === 'string' ? r.boardModel.trim() : '';
        const os = typeof r.osBuild === 'string' ? r.osBuild.trim() : '';
        if (hw || bd || os) return { hardwareModel: hw, boardModel: bd, osBuild: os };
      }
    }
  } catch (e) {}
  return empty;
}

// 拉起系统播放器前，借助隐藏 <video> 组件把 libfalcon 进程级静态音频设备
// （VideoPlayer::_audioDeviceType / _blueMac）预设为当前蓝牙耳机或扬声器。
export async function syncSystemPlayerAudioRoute(videoRef, opts) {
  if (!videoRef || typeof videoRef.setAudioDeviceType !== 'function') {
    return { ok: false, type: 0, mac: '', reason: 'NO_VIDEO_REF' };
  }
  const getMac = opts && typeof opts.getMacFn === 'function' ? opts.getMacFn : getConnectedBluetoothMac;
  let mac = '';
  try {
    mac = (await getMac()) || '';
  } catch (e) {
    mac = '';
  }
  const type = mac ? 4 : 0;
  try {
    videoRef.setAudioDeviceType(type, mac);
    logWarn('[kazumi] system player audio route preset type=' + type + (mac ? ' mac=' + mac : ''));
    return { ok: true, type: type, mac: mac };
  } catch (e) {
    return { ok: false, type: type, mac: mac, reason: String((e && e.message) || e || 'SET_FAILED') };
  }
}

// 调用系统自带「视频播放器」（8001661999525016）播放在线视频流 URL
export function launchSystemPlayer(url, title, navFn) {
  const u = typeof url === 'string' ? url.trim() : '';
  if (!u || !isSafeInput(u)) return { ok: false, message: '播放地址不合法' };
  const t = typeof title === 'string' ? title : '';
  const fn = typeof navFn === 'function'
    ? navFn
    : (typeof $falcon !== 'undefined' && $falcon && typeof $falcon.navTo === 'function'
        ? (target, opts) => $falcon.navTo(target, opts)
        : null);
  if (!fn) return { ok: false, message: '当前环境不支持拉起系统播放器' };
  try {
    fn('falcon://' + SYSTEM_VIDEO_PLAYER_APPID + '/index', { url: u, title: t });
    return { ok: true, url: u, title: t };
  } catch (e) {
    return { ok: false, message: String((e && e.message) || e || '拉起系统播放器失败') };
  }
}

// 一步封装：同步音频路由 + 拉起系统播放器（在线播放）
export async function playWithSystemPlayer(url, title, opts) {
  const o = opts || {};
  const audio = await syncSystemPlayerAudioRoute(o.videoRef, { getMacFn: o.getMacFn });
  const launched = launchSystemPlayer(url, title, o.navFn);
  return Object.assign({}, launched, { audio: audio });
}

// 拉起应用内全能播放器页面（离线缓存播放）
export function launchBuiltinPlayer(url, title, opts, navFn) {
  const u = typeof url === 'string' ? url.trim() : '';
  if (!u || !isSafeInput(u)) return { ok: false, message: '播放地址不合法' };
  const o = opts || {};
  const t = typeof title === 'string' ? title : '';
  const fn = typeof navFn === 'function'
    ? navFn
    : (typeof $falcon !== 'undefined' && $falcon && typeof $falcon.navTo === 'function'
        ? (target, params) => $falcon.navTo(target, params)
        : null);
  if (!fn) return { ok: false, message: '当前环境不支持打开内置播放器' };
  try {
    fn(BUILTIN_PLAYER_PAGE, {
      url: u,
      title: t,
      userAgent: typeof o.userAgent === 'string' ? o.userAgent : '',
      referer: typeof o.referer === 'string' ? o.referer : '',
      startMs: Math.max(0, Math.round(Number(o.startMs) || 0)),
      durationMs: Math.max(0, Math.round(Number(o.durationMs) || 0))
    });
    return { ok: true, builtin: true, offline: isLocalPlayUrl(u), url: u, title: t };
  } catch (e) {
    return { ok: false, message: String((e && e.message) || e || '打开内置播放器失败') };
  }
}
