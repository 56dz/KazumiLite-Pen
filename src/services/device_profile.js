// 多机型显示 profile（参照 BiliNext device_profile.js）
// 适配有道词典笔 X6 Pro (960x266)、X7 Pro (936x280)、X7 (960x266)、P5 (960x266)
import { getString, logWarn } from './storage.js';
import { buildLayout } from './layout.js';

export const PROFILE_KEY = 'kazumi_device_profile';
export const DESIGN = { width: 960, height: 266 };

export const PANEL = { width: 480, height: 960 };

export const DEVICE_PRESETS = {
  x6p: {
    name: 'x6p',
    label: 'X6 Pro',
    width: 960,
    height: 266,
    planeId: 76,
    swScale: 0,
    bufScale: 100,
    panelXOffset: 107,
    barOverlay: false,
    skuDir: 'arm64',
    regex: /YDPX6|X6\s*Pro|\bX6\b|Melon/i
  },
  x7p: {
    name: 'x7p',
    label: 'X7 Pro',
    width: 936,
    height: 280,
    planeId: -1,
    swScale: 2,
    bufScale: 100,
    panelXOffset: 0,
    barOverlay: true,
    skuDir: 'arm64-y02',
    regex: /YDPX7\s*Pro|YDPX7P|X7\s*Pro|YDPY02|RK3562_Y02|Y02/i
  },
  x7: {
    name: 'x7',
    label: 'X7',
    width: 960,
    height: 266,
    planeId: -1,
    swScale: 2,
    bufScale: 100,
    panelXOffset: 107,
    barOverlay: true,
    skuDir: 'arm64-y01',
    regex: /(?:YDP)?X7(?!\s*Pro|P)|YDPY01|Y01|Orange/i
  },
  p5: {
    name: 'p5',
    label: 'P5',
    width: 960,
    height: 266,
    planeId: -1,
    swScale: 0,
    bufScale: 100,
    panelXOffset: 107,
    barOverlay: true,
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
  const panelWidth = clampInt(ov.panelWidth, PANEL.width, 240, 4096);
  const panelHeight = clampInt(ov.panelHeight, PANEL.height, 320, 4096);
  const direction = clampInt(ov.direction, 270, 0, 270);
  const transpose = direction === 270 ? 2 : direction === 90 ? 1 : 0;
  const defaultXOff = typeof preset.panelXOffset === 'number'
    ? preset.panelXOffset
    : Math.max(0, Math.round((panelWidth - height) / 2));
  const panelXOffset = clampInt(ov.panelXOffset, defaultXOff, 0, 1024);
  const rowOffset = clampInt(ov.rowOffset, 0, -512, 512);
  const planeId = clampInt(ov.planeId, preset.planeId != null ? preset.planeId : -1, -1, 512);
  const swScale = clampInt(ov.swScale, preset.swScale != null ? preset.swScale : 0, 0, 3);
  const bufScale = clampInt(ov.bufScale, preset.bufScale != null ? preset.bufScale : 100, 50, 400);

  return {
    name: preset.name,
    label: preset.label,
    skuDir: preset.skuDir,
    source: ov.width || ov.height ? 'override' : envUsable ? 'env' : detected ? 'model' : 'default',
    cfg: { width: width, height: height },
    layout: layout,
    logical: { width: width, height: height },
    physical: { width: height, height: panelHeight },
    panelXOffset: panelXOffset,
    panelWidth: panelWidth,
    panelHeight: panelHeight,
    rowOffset: rowOffset,
    direction: direction,
    transpose: transpose,
    planeId: planeId,
    swScale: swScale,
    bufScale: bufScale,
    barOverlay: preset.barOverlay !== false
  };
}

export function fitLogicalRect(videoWidth, videoHeight, box) {
  const b = box || { width: DESIGN.width, height: DESIGN.height };
  const vw = num(videoWidth, 640);
  const vh = num(videoHeight, 360);
  const boxAspect = b.width / b.height;
  const aspect = (vw > 0 && vh > 0) ? (vw / vh) : (16 / 9);
  let w;
  let h;
  if (aspect >= boxAspect) {
    w = b.width;
    h = Math.round(b.width / aspect);
  } else {
    h = b.height;
    w = Math.round(b.height * aspect);
  }
  if (w > b.width) w = b.width;
  if (h > b.height) h = b.height;
  return {
    x: Math.round((b.width - w) / 2),
    y: Math.round((b.height - h) / 2),
    width: Math.max(2, w),
    height: Math.max(2, h)
  };
}

export function logicalRectToPhysicalRect(rect, logical, physical, direction) {
  const box = logical || DESIGN;
  const panel = physical || { width: DESIGN.height, height: PANEL.height };
  const dir = typeof direction === 'number' && isFinite(direction) ? direction : 270;
  const x = Math.round(num(rect && rect.x, 0));
  const y = Math.round(num(rect && rect.y, 0));
  const w = Math.round(num(rect && rect.width, box.height));
  const h = Math.round(num(rect && rect.height, box.width));
  if (dir === 0 || dir === 180) {
    return { x: (x + 1) & ~1, y: (y + 1) & ~1, width: Math.max(2, w & ~1), height: Math.max(2, h & ~1) };
  }
  if (dir === 90) {
    return {
      x: Math.max(0, (panel.width - (y + h) + 1) & ~1),
      y: (x + 1) & ~1,
      width: Math.max(2, h & ~1),
      height: Math.max(2, w & ~1)
    };
  }
  return {
    x: (y + 1) & ~1,
    y: (panel.height - (x + w) + 1) & ~1,
    width: Math.max(2, h & ~1),
    height: Math.max(2, w & ~1)
  };
}

export function playVideoRectsFor(videoWidth, videoHeight, profile, box) {
  const p = profile || buildProfile({});
  const area = box || { x: 0, y: 0, width: p.logical.width, height: p.logical.height };
  const fitBox = {
    x: Math.round(area.x),
    y: Math.round(area.y),
    width: Math.round(area.width),
    height: Math.round(area.height)
  };
  const fit = fitLogicalRect(videoWidth, videoHeight, fitBox);
  const logical = {
    x: fitBox.x + fit.x,
    y: fitBox.y + fit.y,
    width: fit.width,
    height: fit.height
  };
  const physical = logicalRectToPhysicalRect(logical, p.logical, p.physical, p.direction);
  physical.y += Math.round(p.rowOffset || 0);
  if (p.swScale) {
    physical.x = Math.round(physical.x / 16) * 16;
    physical.y = Math.round(physical.y / 16) * 16;
    physical.width = Math.max(16, Math.round(physical.width / 16) * 16);
    physical.height = Math.max(16, Math.round(physical.height / 16) * 16);
  }
  return { logical: logical, physical: physical };
}

let cached = null;
let cachedOv = null;
let cachedHw = null;
let loading = null;

async function readNativeHardwareInfo() {
  try {
    const m = await import('player2');
    const mod = m && m.default ? m.default : m;
    if (mod && typeof mod.info === 'function') {
      const r = mod.info();
      if (r && typeof r === 'object') {
        return {
          hardwareModel: String(r.hardwareModel || ''),
          boardModel: String(r.boardModel || ''),
          osBuild: String(r.osBuild || '')
        };
      }
    }
  } catch (e) {}
  return { hardwareModel: '', boardModel: '', osBuild: '' };
}

function hasHwInfo(hw) {
  return Boolean(hw && (hw.hardwareModel || hw.boardModel));
}

export function refreshProfileWithHardware(hw) {
  if (!hasHwInfo(hw)) return currentProfile();
  cachedHw = {
    hardwareModel: String(hw.hardwareModel || ''),
    boardModel: String(hw.boardModel || ''),
    osBuild: String(hw.osBuild || '')
  };
  const next = buildProfile({
    env: readFalconEnv(),
    override: cachedOv || {},
    hardwareModel: cachedHw.hardwareModel,
    boardModel: cachedHw.boardModel
  });
  if (!cached || cached.name !== next.name || (cached.source === 'default' && next.source !== 'default')) {
    cached = next;
    logWarn('[device] profile=' + cached.name + '(' + cached.label + ') viewport=' + cached.cfg.width + 'x' + cached.cfg.height + ' src=' + cached.source + ' hw=' + (cachedHw.hardwareModel || cachedHw.boardModel || ''));
  }
  return cached;
}

export function ensureProfile(opts) {
  const o = opts || {};
  if (o.hw && hasHwInfo(o.hw)) {
    if (cached) {
      return Promise.resolve(refreshProfileWithHardware(o.hw));
    }
    cachedHw = {
      hardwareModel: String(o.hw.hardwareModel || ''),
      boardModel: String(o.hw.boardModel || ''),
      osBuild: String(o.hw.osBuild || '')
    };
  }
  if (!loading) {
    loading = Promise.all([
      getString(PROFILE_KEY, '').catch(() => ''),
      hasHwInfo(cachedHw) ? Promise.resolve(cachedHw) : readNativeHardwareInfo()
    ])
      .then(([raw, hw]) => {
        let ov = {};
        if (raw) {
          try { ov = JSON.parse(raw) || {}; } catch (e) { ov = {}; }
        }
        cachedOv = ov;
        if (hasHwInfo(hw)) cachedHw = hw;
        const useHw = cachedHw || hw || {};
        cached = buildProfile({
          env: readFalconEnv(),
          override: ov,
          hardwareModel: useHw.hardwareModel || '',
          boardModel: useHw.boardModel || ''
        });
        logWarn('[device] profile=' + cached.name + '(' + cached.label + ') viewport=' + cached.cfg.width + 'x' + cached.cfg.height + ' src=' + cached.source + (useHw.hardwareModel || useHw.boardModel ? (' hw=' + (useHw.hardwareModel || useHw.boardModel)) : ''));
        return cached;
      })
      .catch(() => {
        cached = buildProfile({
          env: readFalconEnv(),
          hardwareModel: cachedHw ? cachedHw.hardwareModel : '',
          boardModel: cachedHw ? cachedHw.boardModel : ''
        });
        return cached;
      });
  }
  return loading.then((prof) => {
    if (o.hw && hasHwInfo(o.hw)) return refreshProfileWithHardware(o.hw);
    return prof;
  });
}

export function currentProfile() {
  return cached || buildProfile({});
}
