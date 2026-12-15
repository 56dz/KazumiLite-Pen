// 系统视频播放器调用模块（完全参照 BiliNext player.js）
// 已彻底移除内置 KMS/MPP 播放器，统一调用有道词典笔系统自带视频播放器（8001661999525016），
// 并在拉起前通过原生 httpjson.btStatus()（bluealsa + bluetoothctl 回退）获取 A2DP 蓝牙耳机 MAC，
// 再经隐藏 <video ref="sysAudioBridge"> 调用 setAudioDeviceType(type, mac) 同步音频路由。
import { loadHttpJson } from './net.js';
import { logWarn } from './storage.js';

export const SYSTEM_VIDEO_PLAYER_APPID = '8001661999525016';

export function isSafeInput(s) {
  if (typeof s !== 'string' || !s.length || s.length > 2048) return false;
  if (/[\r\n\0"'<>`]/.test(s)) return false;
  if (/^https?:\/\/[^\s"'<>`]+$/i.test(s)) return true;
  if (/^file:\/\/\/userdisk\/[^\s"'<>`]+$/i.test(s) && s.indexOf('..') < 0) return true;
  return false;
}

// 查询当前已连接的 A2DP 蓝牙耳机 MAC 地址（未连接返回空串）。
// 优先调用原生 httpjson.btStatus()（与 BiliNext player.c / jsapi_player2.c 完全一致的
// bluealsa-aplay -L + bluetoothctl devices/info Audio Sink 探测），兼容回退 $falcon.jsapi.bluetooth。
export async function getConnectedBluetoothMac(modOverride) {
  try {
    const m = modOverride || (await loadHttpJson());
    if (m && typeof m.btStatus === 'function') {
      const r = await m.btStatus();
      if (r && r.ok && r.connected && typeof r.mac === 'string') {
        const mac = r.mac.trim();
        if (mac) return mac;
      }
      if (r && r.ok) return '';
    }
  } catch (e) { /* 忽略原生探测异常，继续回退 */ }
  try {
    const bt = (modOverride && modOverride.getConnectedDevices)
      ? modOverride
      : (typeof $falcon !== 'undefined' && $falcon && $falcon.jsapi ? $falcon.jsapi.bluetooth : null);
    if (!bt) return '';
    if (typeof bt.getConnectedDevices === 'function') {
      const r = await bt.getConnectedDevices();
      const list = Array.isArray(r) ? r : (r && Array.isArray(r.devices) ? r.devices : []);
      for (let i = 0; i < list.length; i++) {
        const d = list[i];
        const mac = d && (d.mac || d.address || d.deviceId);
        if (typeof mac === 'string' && mac.trim()) return mac.trim();
      }
    }
    if (typeof bt.status === 'function') {
      const s = await bt.status();
      if (s && s.connected && typeof s.mac === 'string' && s.mac.trim()) return s.mac.trim();
    }
  } catch (e) { /* 忽略探测异常，回退扬声器 */ }
  return '';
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

// 调用系统自带「视频播放器」（8001661999525016）播放视频流 URL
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

// 一步封装：同步音频路由 + 拉起系统播放器
export async function playWithSystemPlayer(url, title, opts) {
  const o = opts || {};
  const audio = await syncSystemPlayerAudioRoute(o.videoRef, { getMacFn: o.getMacFn });
  const launched = launchSystemPlayer(url, title, o.navFn);
  return Object.assign({}, launched, { audio: audio });
}
