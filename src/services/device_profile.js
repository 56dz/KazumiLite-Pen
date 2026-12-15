// 多机型显示 profile（参照 BiliNext device_profile.js）
// 适配有道词典笔 X6 Pro (960x266)、X7 Pro (936x280)、X7 (960x266)、P5 (960x266)
import { getString, logWarn } from './storage.js';
import { buildLayout } from './layout.js';

export const PROFILE_KEY = 'kazumi_device_profile';
export const DESIGN = { width: 960, height: 266 };

export const DEVICE_PRESETS = {
  x6p: {
    name: 'x6p',
    label: 'X6 Pro',
    width: 960,
    height: 266,
    skuDir: 'arm64',
    regex: /YDPX6|X6\s*Pro|\bX6\b|Melon/i
  },
  x7p: {
    name: 'x7p',
    label: 'X7 Pro',
    width: 936,
    height: 280,
    skuDir: 'arm64-y02',
    regex: /YDPX7\s*Pro|YDPX7P|X7\s*Pro|YDPY02|RK3562_Y02|Y02/i
  },
  x7: {
    name: 'x7',
    label: 'X7',
    width: 960,
    height: 266,
    skuDir: 'arm64-y01',
    regex: /(?:YDP)?X7(?!\s*Pro|P)|YDPY01|Y01|Orange/i
  },
  p5: {
    name: 'p5',
    label: 'P5',
    width: 960,
    height: 266,
    skuDir: 'arm64',
    regex: /YDPP5|\bP5\b|Almond/i
  }
};

export const X6P_DEFAULTS = DEVICE_PRESETS.x6p;
export const X7P_DEFAULTS = DEVICE_PRESETS.x7p;
export const X7_DEFAULTS = DEVICE_PRESETS.x7;
export const P5_DEFAULTS = DEVICE_PRESETS.p5;

function num(v, fallback) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return isFinite(n) ? n : fallback;
}

function clampInt(v, fallback, lo, hi) {
  const n = Math.round(num(v, fallback));
  if (!isFinite(n)) return fallback;
  return n < lo ? lo : n > hi ? hi : n;
}

export function detectModelFromText(text) {
  const s = String(text || '').trim();
  if (!s) return '';
  // 先匹配更具体的 X7 Pro，避免被 X7 吞掉
  if (DEVICE_PRESETS.x7p.regex.test(s)) return 'x7p';
  if (DEVICE_PRESETS.x7.regex.test(s)) return 'x7';
  if (DEVICE_PRESETS.x6p.regex.test(s)) return 'x6p';
  if (DEVICE_PRESETS.p5.regex.test(s)) return 'p5';
  return '';
}

export function readFalconEnv() {
  try {
    const e = typeof $falcon !== 'undefined' && $falcon.env ? $falcon.env : null;
    if (!e) return null;
    const w = Math.round(num(e.deviceWidth, 0));
    const h = Math.round(num(e.deviceHeight, 0));
    return {
      width: w > 0 ? w : 0,
      height: h > 0 ? h : 0,
      model: String(e.deviceModel || e.model || e.deviceName || ''),
      platform: String(e.platform || '')
    };
  } catch (err) {
    return null;
  }
}

export function buildProfile(input) {
  const o = input || {};
  const env = o.env || null;
  const ov = o.override || {};

  const envW = env && env.width ? env.width : 0;
  const envH = env && env.height ? env.height : 0;
  // 过滤部分固件上报的 800x480 或 480x960 物理面板尺寸，仅采信横屏词典笔视口
  const envUsable = envW >= 600 && envH > 0 && envW / envH >= 2.2;

  const modelText = [
    env && env.model,
    env && env.platform,
    o.hardwareModel,
    o.boardModel
  ].filter(Boolean).join(' ');

  const rawName = String(o.name || ov.name || '').toLowerCase();
  const named = DEVICE_PRESETS[rawName] ? rawName : '';
  const detected = detectModelFromText(modelText);

  let modelKey = named || detected;
  if (!modelKey) {
    if (envUsable && envH >= 272) modelKey = 'x7p';
    else modelKey = 'x6p';
  }
  const preset = DEVICE_PRESETS[modelKey] || DEVICE_PRESETS.x6p;

  const width = clampInt(ov.width, envUsable ? envW : preset.width, 320, 1920);
  const height = clampInt(ov.height, envUsable ? envH : preset.height, 120, 1200);
  const layout = buildLayout(width, height);

  return {
    name: preset.name,
    label: preset.label,
    skuDir: preset.skuDir,
    source: ov.width || ov.height ? 'override' : envUsable ? 'env' : detected ? 'model' : 'default',
    cfg: { width: width, height: height },
    layout: layout,
    logical: { width: width, height: height }
  };
}

let cached = null;
let loading = null;

export function ensureProfile() {
  if (!loading) {
    loading = getString(PROFILE_KEY, '')
      .then((raw) => {
        let ov = {};
        if (raw) {
          try { ov = JSON.parse(raw) || {}; } catch (e) { ov = {}; }
        }
        cached = buildProfile({ env: readFalconEnv(), override: ov });
        logWarn('[device] profile=' + cached.name + '(' + cached.label + ') viewport=' + cached.cfg.width + 'x' + cached.cfg.height + ' src=' + cached.source);
        return cached;
      })
      .catch(() => {
        cached = buildProfile({});
        return cached;
      });
  }
  return loading;
}

export function currentProfile() {
  return cached || buildProfile({});
}
