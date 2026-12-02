// 设备显示 profile（移植自 PenBili device_profile.js，适配 X6 Pro 960x266 与 X7 Pro 936x280）
import { getString, logWarn } from './storage.js';
import { fitLogicalRect, logicalRectToPhysicalRect } from './screen.js';
import { buildLayout } from './layout.js';

export const PROFILE_KEY = 'kazumi_device_profile';
export const DESIGN = { width: 960, height: 266 };
export const PANEL = { width: 480, height: 960 };

export const X6P_DEFAULTS = {
  width: 960, height: 266, planeId: 76, swScale: 0, barOverlay: false
};

export const X7P_DEFAULTS = {
  width: 936, height: 280, planeId: -1, swScale: 2, panelXOffset: 0, barOverlay: true
};

function num(v, fallback) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return isFinite(n) ? n : fallback;
}

function clampInt(v, fallback, lo, hi) {
  const n = Math.round(num(v, fallback));
  if (!isFinite(n)) return fallback;
  return n < lo ? lo : n > hi ? hi : n;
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
      model: String(e.deviceModel || e.model || ''),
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
  const envUsable = envW >= 600 && envH > 0 && envW / envH >= 2.2;
  const modelText = String((env && env.model) || '');
  const modelX7 = /x7/i.test(modelText);

  const nameSel = String(o.name || ov.name || '').toLowerCase();
  const namedX7 = nameSel === 'x7p';
  const namedX6 = nameSel === 'x6p';

  const height = clampInt(
    ov.height,
    envUsable ? envH : namedX7 ? X7P_DEFAULTS.height : namedX6 ? X6P_DEFAULTS.height : modelX7 ? X7P_DEFAULTS.height : X6P_DEFAULTS.height,
    120,
    1200
  );
  const isX7 = namedX7 ? true : namedX6 ? false : envUsable ? height >= 272 : modelX7;
  const preset = isX7 ? X7P_DEFAULTS : X6P_DEFAULTS;
  const width = clampInt(ov.width, envUsable ? envW : preset.width, 320, 1920);

  const panelWidth = clampInt(ov.panelWidth, PANEL.width, 240, 4096);
  const panelHeight = clampInt(ov.panelHeight, width, 240, 4096);
  const centeredOffset = Math.round((panelWidth - height) / 2);
  const offsetDefault = preset.panelXOffset !== undefined ? preset.panelXOffset : centeredOffset;
  const panelXOffset = clampInt(ov.panelXOffset, offsetDefault, 0, panelWidth - 1);
  const panelYOffset = clampInt(ov.panelYOffset, 0, 0, panelHeight - 1);
  const rowOffset = clampInt(ov.rowOffset, 0, -64, 256);
  const direction = clampInt(ov.direction, 270, 0, 270);
  const transpose = clampInt(ov.transpose, 2, 1, 3);
  const planeId = Math.round(num(ov.planeId, preset.planeId));
  const swDefault = isX7 ? preset.swScale : (planeId < 0 ? 1 : preset.swScale);
  const swScale = clampInt(ov.swScale, swDefault, 0, 2);
  const bufScale = clampInt(ov.bufScale, 100, 50, 400);
  const layout = buildLayout(width, height);

  return {
    name: String(nameSel || (isX7 ? 'x7p' : 'x6p')),
    source: ov.width || ov.height ? 'override' : envUsable ? 'env' : 'default',
    cfg: { width: width, height: height, xoffset: panelYOffset, yoffset: panelXOffset, direction: direction },
    layout: layout,
    logical: { width: width, height: height },
    physical: { width: height, height: panelHeight },
    panelXOffset: panelXOffset,
    panelYOffset: panelYOffset,
    rowOffset: rowOffset,
    panelWidth: panelWidth,
    panelHeight: panelHeight,
    direction: direction,
    transpose: transpose,
    planeId: planeId,
    swScale: swScale,
    bufScale: bufScale,
    barOverlay: preset.barOverlay !== false,
    videoArea: { x: layout.play.left, y: 0, width: layout.play.videoW, height: layout.play.videoH }
  };
}

function fit16Size(w, h, maxW, maxH) {
  const ratio = w / h;
  const mw = maxW > 0 ? maxW : Infinity;
  const mh = maxH > 0 ? maxH : Infinity;
  const A = 16;
  const upW = Math.ceil(w / A) * A;
  const startW = ((upW - w) <= 4 && upW <= mw) ? upW : Math.floor(Math.min(w, mw) / A) * A;
  for (let ww = startW; ww >= A; ww -= A) {
    const hh = Math.round(ww / ratio / 16) * 16;
    if (hh < 16 || hh > mh) continue;
    if (Math.abs(ww / hh - ratio) <= 0.03) return { width: ww, height: hh };
  }
  const fw = Math.max(A, Math.floor(Math.min(w, mw) / A) * A);
  return { width: fw, height: Math.max(16, Math.min(Math.round(fw / ratio), mh) & ~15) };
}

function alignPlane16(physical, profile) {
  if (!(profile && profile.swScale)) return physical;
  if (!(physical && physical.width > 0 && physical.height > 0)) return physical;
  const pw = profile.physical && profile.physical.width > 0 ? profile.physical.width : Infinity;
  const ph = profile.physical && profile.physical.height > 0 ? profile.physical.height : Infinity;
  const size = fit16Size(physical.width, physical.height, pw, ph);
  const dx = Math.round((physical.width - size.width) / 2);
  const dy = Math.round((physical.height - size.height) / 2);
  const even = (v) => Math.round(v / 2) * 2;
  const floorEven = (v) => Math.floor(v / 2) * 2;
  let x = Math.max(0, even(physical.x + dx));
  let y = Math.max(0, even(physical.y + dy));
  if (x + size.width > pw) x = Math.max(0, floorEven(pw - size.width));
  if (y + size.height > ph) y = Math.max(0, floorEven(ph - size.height));
  return { x: x, y: y, width: size.width, height: size.height };
}

export function playVideoRectsFor(videoWidth, videoHeight, profile, box) {
  const p = profile || buildProfile({});
  const area = box || p.videoArea;
  const fitBox = {
    x: Math.round(area.x),
    y: Math.round(area.y),
    width: Math.round(area.width),
    height: Math.round(area.height)
  };
  const fit = fitLogicalRect(videoWidth, videoHeight, { width: fitBox.width, height: fitBox.height });
  const logical = {
    x: fitBox.x + fit.x,
    y: fitBox.y + fit.y,
    width: fit.width,
    height: fit.height
  };
  let physical = logicalRectToPhysicalRect(logical, p.logical, p.physical);
  physical.y += Math.round(p.rowOffset || 0);
  physical = alignPlane16(physical, p);
  return { logical: logical, physical: physical };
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
        logWarn('[device] profile=' + cached.name + ' viewport=' + cached.cfg.width + 'x' + cached.cfg.height);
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
