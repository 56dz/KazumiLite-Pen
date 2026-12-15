// BiliNext 风格磨砂玻璃 + 圆角主题引擎（纯函数，Node 可单测）
// 原则：OLED 纯黑基底 + 半透明暗色玻璃层 + 1px 发丝边框 + 顶边 1px 高光（borderTopColor），
// 零 backdrop-filter、零 GPU 高斯模糊，兼顾 X6 Pro / X7 Pro / X7 / P5 帧率与通透层次感。

export const THEME_MODES = [
  { id: 'oled', label: 'OLED黑' },
  { id: 'dark', label: '深空灰' },
  { id: 'light', label: '浅雾白' }
];

export const FROST_LEVELS = [
  { id: 'light', label: '轻雾' },
  { id: 'standard', label: '标准' },
  { id: 'deep', label: '深邃' }
];

// 与 BiliNext/src/services/theme.js 对齐的三档磨砂玻璃参数
export const FROST_PRESETS = {
  light: {
    card: 'rgba(32,36,44,0.48)',
    strong: 'rgba(24,27,34,0.60)',
    rail: 'rgba(20,23,29,0.54)',
    ctrl: 'rgba(255,255,255,0.08)',
    border: 'rgba(255,255,255,0.14)',
    top: 'rgba(255,255,255,0.24)'
  },
  standard: {
    card: 'rgba(24,27,34,0.68)',
    strong: 'rgba(18,21,27,0.78)',
    rail: 'rgba(16,18,23,0.72)',
    ctrl: 'rgba(255,255,255,0.08)',
    border: 'rgba(255,255,255,0.11)',
    top: 'rgba(255,255,255,0.20)'
  },
  deep: {
    card: 'rgba(17,19,24,0.84)',
    strong: 'rgba(13,15,19,0.90)',
    rail: 'rgba(12,14,18,0.86)',
    ctrl: 'rgba(255,255,255,0.07)',
    border: 'rgba(255,255,255,0.09)',
    top: 'rgba(255,255,255,0.15)'
  }
};

const LIGHT_FROST_PRESETS = {
  light: {
    card: 'rgba(255,255,255,0.72)',
    strong: 'rgba(255,255,255,0.86)',
    rail: 'rgba(244,247,250,0.80)',
    ctrl: 'rgba(15,23,42,0.06)',
    border: 'rgba(15,23,42,0.12)',
    top: 'rgba(255,255,255,0.92)'
  },
  standard: {
    card: 'rgba(255,255,255,0.82)',
    strong: 'rgba(255,255,255,0.92)',
    rail: 'rgba(240,244,248,0.88)',
    ctrl: 'rgba(15,23,42,0.07)',
    border: 'rgba(15,23,42,0.11)',
    top: 'rgba(255,255,255,0.95)'
  },
  deep: {
    card: 'rgba(255,255,255,0.92)',
    strong: 'rgba(255,255,255,0.97)',
    rail: 'rgba(235,240,245,0.94)',
    ctrl: 'rgba(15,23,42,0.08)',
    border: 'rgba(15,23,42,0.10)',
    top: 'rgba(255,255,255,0.98)'
  }
};

// 保留 Kazumi 6 色主色并结合 BiliNext 柔光通透色值
export const THEME_COLORS = [
  { id: 'green', label: '翡翠绿', accent: '#34D399', rgb: '52,211,153', lightAccent: '#059669', onPrimary: '#042F1E' },
  { id: 'pink', label: '樱花粉', accent: '#FB7299', rgb: '251,114,153', lightAccent: '#DB2777', onPrimary: '#3B081B' },
  { id: 'cyan', label: '冰川青', accent: '#38BDF8', rgb: '56,189,248', lightAccent: '#0284C7', onPrimary: '#06263A' },
  { id: 'violet', label: '星云紫', accent: '#A78BFA', rgb: '167,139,250', lightAccent: '#7C3AED', onPrimary: '#24124D' },
  { id: 'orange', label: '琥珀橙', accent: '#F59E0B', rgb: '245,158,11', lightAccent: '#D97706', onPrimary: '#3B2100' },
  { id: 'teal', label: '松石青', accent: '#2DD4BF', rgb: '45,212,191', lightAccent: '#0D9488', onPrimary: '#042F2E' },
  { id: 'blue', label: '晴空蓝', accent: '#60A5FA', rgb: '96,165,250', lightAccent: '#2563EB', onPrimary: '#0A1F44' }
];

export function findThemeColor(id) {
  for (let i = 0; i < THEME_COLORS.length; i++) {
    if (THEME_COLORS[i].id === id) return THEME_COLORS[i];
  }
  return THEME_COLORS[0];
}

export function findFrostPreset(levelId, isLight) {
  const key = levelId === 'light' || levelId === 'deep' ? levelId : 'standard';
  const table = isLight ? LIGHT_FROST_PRESETS : FROST_PRESETS;
  return { id: key, label: key === 'light' ? '轻雾' : key === 'deep' ? '深邃' : '标准', p: table[key] };
}

export function buildTheme(colorId, modeId, frostLevel) {
  const mode = modeId === 'light' ? 'light' : modeId === 'dark' ? 'dark' : 'oled';
  const isLight = mode === 'light';
  const entry = findThemeColor(colorId);
  const frost = findFrostPreset(frostLevel, isLight);
  const fp = frost.p;

  const primary = isLight ? entry.lightAccent : entry.accent;
  const onPrimary = isLight ? '#FFFFFF' : entry.onPrimary;
  const rgb = entry.rgb;

  const bg = isLight ? '#EEF2F7' : (mode === 'oled' ? '#000000' : '#0B0D12');
  const text = isLight ? '#111827' : '#F3F4F6';
  const textDim = isLight ? '#4B5563' : '#9CA3AF';
  const danger = isLight ? '#DC2626' : '#FCA5A5';

  // BiliNext 风格柔光高亮玻璃盒（选中态 / 激活胶囊 / 主按钮）
  const accentSoftBg = 'rgba(' + rgb + ',' + (isLight ? '0.16' : '0.18') + ')';
  const accentSoftBorder = 'rgba(' + rgb + ',' + (isLight ? '0.45' : '0.44') + ')';
  const accentTopHi = isLight ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.24)';

  const glassCard = {
    backgroundColor: fp.card,
    borderColor: fp.border,
    borderTopColor: fp.top
  };
  const glassStrong = {
    backgroundColor: fp.strong,
    borderColor: fp.border,
    borderTopColor: fp.top
  };
  const glassCtrl = {
    backgroundColor: fp.ctrl,
    borderColor: fp.border,
    borderTopColor: fp.top
  };
  const glassAccent = {
    backgroundColor: accentSoftBg,
    borderColor: accentSoftBorder,
    borderTopColor: accentTopHi
  };

  return {
    colorId: entry.id,
    colorLabel: entry.label,
    modeId: mode,
    modeLabel: mode === 'light' ? '浅雾白' : mode === 'dark' ? '深空灰' : 'OLED黑',
    frostId: frost.id,
    frostLabel: frost.label,
    isLight: isLight,
    primary: primary,
    onPrimary: onPrimary,
    bg: bg,
    navBg: fp.rail,
    cardBg: fp.card,
    cardHiBg: fp.strong,
    border: fp.border,
    topHighlight: fp.top,
    text: text,
    textDim: textDim,
    danger: danger,
    s: {
      page: { backgroundColor: bg },
      nav: { backgroundColor: fp.rail, borderRightColor: fp.border },
      tab: glassCtrl,
      tabOn: glassAccent,
      tabText: { color: textDim },
      tabTextOn: { color: primary },
      card: glassCard,
      cardHi: glassStrong,
      chip: glassCtrl,
      chipOn: glassAccent,
      chipText: { color: textDim },
      chipTextOn: { color: primary },
      btnPrimary: {
        backgroundColor: primary,
        borderColor: accentSoftBorder,
        borderTopColor: accentTopHi
      },
      btnPrimaryText: { color: onPrimary },
      btnTonal: glassAccent,
      btnTonalText: { color: primary },
      btnMuted: glassCtrl,
      modalCard: glassStrong,
      statusPill: glassAccent,
      text: { color: text },
      textDim: { color: textDim },
      accentText: { color: primary },
      dangerText: { color: danger },
      badge: glassAccent,
      badgeText: { color: primary },
      hr: { backgroundColor: fp.border }
    }
  };
}
