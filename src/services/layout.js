// 弹性布局（纯函数，Node 可单测）—— 适配词典笔 960x266（X6 Pro）及 936x280（X7 Pro）
export const BASE = { width: 960, height: 266 };

export const NAV_WIDTH = 76;
export const GRID_GAP = 8;
export const GRID_PAD_LEFT = 8;
export const CARD_BASE_W = 166;
export const CARD_BASE_H = 96; // 约 16:9.3，兼顾封面展示与两行滚动提示
export const CARD_MAX_W = 220;
export const BACK_W = 44;
export const BACK_H = 28;

function round(v) {
  return Math.round(Number(v) || 0);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function gridColumns(contentWidth) {
  const raw = (Number(contentWidth) - GRID_PAD_LEFT + GRID_GAP) / (CARD_BASE_W + GRID_GAP);
  return clamp(Math.round(raw), 3, 10);
}

export function cardWidth(contentWidth, cols) {
  const n = clamp(round(cols) || 1, 1, 12);
  const safe = 16;
  const fit = Math.floor((Number(contentWidth) - GRID_PAD_LEFT - GRID_GAP * n - safe) / n);
  return Math.max(96, Math.min(CARD_MAX_W, fit));
}

export function buildLayout(width, height) {
  const W = Math.max(320, round(width) || BASE.width);
  const H = Math.max(120, round(height) || BASE.height);

  // ---------- 浏览态 ----------
  const contentW = W - NAV_WIDTH;
  const cols = gridColumns(contentW);
  const card = cardWidth(contentW, cols);
  const thumbH = Math.max(40, round((card * CARD_BASE_H) / CARD_BASE_W));
  const topBarH = clamp(round((34 * H) / BASE.height), 28, 42);
  const bodyH = Math.max(60, H - topBarH);

  // ---------- 详情态（针对 266px 矮宽屏重设计的左右双栏） ----------
  const detailLeft = clamp(round((278 * W) / BASE.width), 220, 340);
  const detailRight = Math.max(240, W - detailLeft);
  const epCols = clamp(Math.floor((detailRight - 24) / 86), 4, 10);
  const epBtnW = Math.floor((detailRight - 24 - (epCols - 1) * 6 - 4) / epCols);

  // ---------- 播放态三列（参考 PenBili，中列整高给 KMS overlay 平面） ----------
  const left = round((213 * W) / BASE.width);
  const rightMin = round((232 * W) / BASE.width);
  const midIdeal = round((H * 16) / 9);
  const mid = clamp(midIdeal, 320, Math.max(320, W - left - rightMin));
  const right = Math.max(0, W - left - mid);
  const videoH = Math.max(80, H);
  const barH = clamp(round((30 * H) / BASE.height), 24, 40);
  const ctrlH = clamp(round((34 * H) / BASE.height), 28, 44);
  const btnsH = clamp(round((68 * H) / BASE.height), 38, Math.max(38, H - ctrlH - barH - 60));
  const infoH = Math.max(60, H - barH - ctrlH - btnsH);
  const rightTabH = 26;
  const rightBodyH = Math.max(60, H - rightTabH);

  return {
    width: W,
    height: H,
    nav: NAV_WIDTH,
    content: { width: contentW, height: H, topBarH: topBarH, bodyH: bodyH },
    grid: {
      cols: cols,
      card: card,
      gap: GRID_GAP,
      padLeft: GRID_PAD_LEFT,
      width: contentW,
      thumbW: card,
      thumbH: thumbH
    },
    detail: {
      left: detailLeft,
      right: detailRight,
      epCols: epCols,
      epBtnW: epBtnW
    },
    play: {
      left: left,
      mid: mid,
      right: right,
      videoW: mid,
      videoH: videoH,
      seekH: 0,
      barH: barH,
      seekTrackW: Math.max(40, left - 16),
      ctrlH: ctrlH,
      infoH: infoH,
      btnsH: btnsH,
      rightTabH: rightTabH,
      rightBodyH: rightBodyH
    }
  };
}

let cachedKey = '';
let cachedLayout = null;

export function layoutFor(width, height) {
  const key = (round(width) || 0) + 'x' + (round(height) || 0);
  if (key !== cachedKey) {
    cachedKey = key;
    cachedLayout = buildLayout(width, height);
  }
  return cachedLayout;
}

export function layoutStyles(L) {
  const px = (n) => round(n) + 'px';
  const page = { width: px(L.width), height: px(L.height) };
  return {
    num: {
      width: L.width,
      height: L.height,
      card: L.grid.card,
      thumbH: L.grid.thumbH,
      cols: L.grid.cols,
      videoW: L.play.videoW,
      videoH: L.play.videoH,
      mid: L.play.mid,
      left: L.play.left,
      right: L.play.right,
      barH: L.play.barH,
      seekTrackW: L.play.seekTrackW,
      ctrlH: L.play.ctrlH,
      rightBodyH: L.play.rightBodyH,
      detailLeft: L.detail.left,
      detailRight: L.detail.right,
      epBtnW: L.detail.epBtnW
    },
    page: page,
    body: page,
    nav: { width: px(L.nav), height: px(L.height) },
    content: { width: px(L.content.width), height: px(L.content.height) },
    topBar: { width: px(L.content.width), height: px(L.content.topBarH) },
    browseBody: { width: px(L.content.width), height: px(L.content.bodyH) },
    wide: { width: px(Math.max(200, L.content.width - 20)) },
    grid: { width: px(L.grid.width) },
    card: { width: px(L.grid.card) },
    thumb: { width: px(L.grid.card), height: px(L.grid.thumbH) },
    vinfo: { width: px(L.grid.card) },
    detailLeft: { width: px(L.detail.left), height: px(L.height) },
    detailRight: { width: px(L.detail.right), height: px(L.height) },
    detailRightBody: { width: px(L.detail.right), height: px(Math.max(80, L.height - 40)) },
    epBtn: { width: px(L.detail.epBtnW) },
    playLeft: { width: px(L.play.left), height: px(L.height) },
    playInfo: { width: px(L.play.left), height: px(L.play.infoH) },
    playBar: { width: px(L.play.left), height: px(L.play.barH) },
    seekTrack: { width: px(L.play.seekTrackW) },
    playCtrl: { width: px(L.play.left), height: px(L.play.ctrlH) },
    playBtns: { width: px(L.play.left), height: px(L.play.btnsH) },
    playMid: { width: px(L.play.mid), height: px(L.height) },
    video: { width: px(L.play.videoW), height: px(L.play.videoH) },
    playRight: { width: px(L.play.right), height: px(L.height) },
    rightTabs: { width: px(L.play.right), height: px(L.play.rightTabH) },
    rightBody: { width: px(L.play.right), height: px(L.play.rightBodyH) },
    rightScroll: { width: px(L.play.right) },
    rightInner: { width: px(Math.max(120, L.play.right - 16)) },
    pback: { width: px(BACK_W), height: px(BACK_H) },
    leftInner: { width: px(Math.max(120, L.play.left - 16)) }
  };
}
