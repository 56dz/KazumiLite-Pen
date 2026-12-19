// 弹性布局（纯函数，Node 可单测）—— 适配 X6 Pro / X7 / P5 (960x266) 及 X7 Pro (936x280)
// 参照 BiliNext layout.js：画布 = 设备视口，留足防换行余量避免 X7 Pro 第 5 列掉行。
export const BASE = { width: 960, height: 266 };

export const NAV_WIDTH = 72;
export const GRID_GAP = 8;
export const GRID_PAD_LEFT = 8;
export const CARD_BASE_W = 166;
export const CARD_BASE_H = 96;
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
  // 留出 14px 防换行安全余量（与 BiliNext 实机验证一致，防止 936px 宽屏第 5 列换行）
  const safe = 14;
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
  const topBarH = clamp(round((36 * H) / BASE.height), 30, 44);
  const bodyH = Math.max(60, H - topBarH);

  // ---------- 二维表格卡片（历史 / 缓存 / 设置 / 规则） ----------
  const tableCols = clamp(Math.floor((contentW - GRID_PAD_LEFT - 14) / 260), 2, 5);
  const tableCard = Math.floor((contentW - GRID_PAD_LEFT - GRID_GAP * tableCols - 14) / tableCols);

  // ---------- 详情态（针对矮宽屏的左右双栏） ----------
  const detailLeft = clamp(round((284 * W) / BASE.width), 224, 340);
  const detailRight = Math.max(240, W - detailLeft);
  const detailHeaderH = clamp(round((40 * H) / BASE.height), 34, 48);
  const epCols = clamp(Math.floor((detailRight - 24) / 84), 4, 10);
  const epBtnW = Math.floor((detailRight - 24 - (epCols - 1) * 6 - 8) / epCols);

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
    table: {
      cols: tableCols,
      card: tableCard
    },
    detail: {
      left: detailLeft,
      right: detailRight,
      headerH: detailHeaderH,
      epCols: epCols,
      epBtnW: epBtnW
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
      detailLeft: L.detail.left,
      detailRight: L.detail.right,
      epCols: L.detail.epCols,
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
    tableCard: { width: px(L.table.card) },
    card: { width: px(L.grid.card) },
    thumb: { width: px(L.grid.card), height: px(L.grid.thumbH) },
    vinfo: { width: px(L.grid.card) },
    detailLeft: { width: px(L.detail.left), height: px(L.height) },
    detailRight: { width: px(L.detail.right), height: px(L.height) },
    detailHeader: { width: px(L.detail.right), height: px(L.detail.headerH) },
    detailRightBody: { width: px(L.detail.right), height: px(Math.max(80, L.height - L.detail.headerH)) },
    epBtn: { width: px(L.detail.epBtnW) }
  };
}
