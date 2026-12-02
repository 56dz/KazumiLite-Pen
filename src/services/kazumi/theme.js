// Kazumi Material 3 主题系统（沿用 Kazumi 的 color_type.dart 调色板 + M3 Tonal Surface + 深/浅/OLED 三态）
// 纯函数，无运行时依赖，Node 单测可直接验证。

export const THEME_MODES = [
  { id: 'dark', label: '深色' },
  { id: 'oled', label: 'OLED黑' },
  { id: 'light', label: '浅色' }
];

// 与 Predidit/Kazumi lib/bean/settings/color_type.dart 保持一致
export const THEME_COLORS = [
  {
    id: 'green',
    label: '默认绿',
    seed: '#4CAF50',
    dark: {
      primary: '#7FDC82',
      onPrimary: '#003910',
      primaryContainer: '#1D5128',
      onPrimaryContainer: '#B8F3B8',
      surface: '#111511',
      nav: '#161B16',
      card: '#1C221C',
      cardHi: '#262E26',
      border: '#323C32'
    },
    light: {
      primary: '#2E6B38',
      onPrimary: '#FFFFFF',
      primaryContainer: '#B1F1B5',
      onPrimaryContainer: '#002107',
      surface: '#F6FBF2',
      nav: '#ECF3E8',
      card: '#E5EDE1',
      cardHi: '#DCE6D8',
      border: '#C2CCC0'
    }
  },
  {
    id: 'teal',
    label: '青色',
    seed: '#009688',
    dark: {
      primary: '#6BD8CA',
      onPrimary: '#003731',
      primaryContainer: '#005048',
      onPrimaryContainer: '#89F5E7',
      surface: '#0F1514',
      nav: '#141B1A',
      card: '#1A2221',
      cardHi: '#242E2C',
      border: '#303D3B'
    },
    light: {
      primary: '#006A60',
      onPrimary: '#FFFFFF',
      primaryContainer: '#74F8E5',
      onPrimaryContainer: '#00201C',
      surface: '#F4FBF9',
      nav: '#E9F3F0',
      card: '#E2EDE9',
      cardHi: '#D8E5E0',
      border: '#BFCAC6'
    }
  },
  {
    id: 'blue',
    label: '蓝色',
    seed: '#2196F3',
    dark: {
      primary: '#90CDFF',
      onPrimary: '#00344F',
      primaryContainer: '#004B70',
      onPrimaryContainer: '#CBE6FF',
      surface: '#101418',
      nav: '#151A20',
      card: '#1B2128',
      cardHi: '#252D36',
      border: '#333D48'
    },
    light: {
      primary: '#006494',
      onPrimary: '#FFFFFF',
      primaryContainer: '#CBE6FF',
      onPrimaryContainer: '#001E30',
      surface: '#F7F9FF',
      nav: '#ECF1F9',
      card: '#E4EAF4',
      cardHi: '#DAE2EE',
      border: '#C0C8D4'
    }
  },
  {
    id: 'violet',
    label: '紫罗兰',
    seed: '#6750A4',
    dark: {
      primary: '#D0BCFF',
      onPrimary: '#381E72',
      primaryContainer: '#4F378B',
      onPrimaryContainer: '#EADDFF',
      surface: '#141218',
      nav: '#1A1720',
      card: '#211F26',
      cardHi: '#2B2930',
      border: '#3B3844'
    },
    light: {
      primary: '#6750A4',
      onPrimary: '#FFFFFF',
      primaryContainer: '#EADDFF',
      onPrimaryContainer: '#21005D',
      surface: '#FEF7FF',
      nav: '#F3EDF7',
      card: '#ECE6F0',
      cardHi: '#E4DDEA',
      border: '#CAC4D0'
    }
  },
  {
    id: 'pink',
    label: '粉红色',
    seed: '#E91E63',
    dark: {
      primary: '#FFB1C8',
      onPrimary: '#5E1133',
      primaryContainer: '#7B2949',
      onPrimaryContainer: '#FFD9E2',
      surface: '#181114',
      nav: '#1E161A',
      card: '#261D21',
      cardHi: '#31262B',
      border: '#44353C'
    },
    light: {
      primary: '#984061',
      onPrimary: '#FFFFFF',
      primaryContainer: '#FFD9E2',
      onPrimaryContainer: '#3E001D',
      surface: '#FFF8F8',
      nav: '#F8ECEF',
      card: '#F1E4E8',
      cardHi: '#E9DAE0',
      border: '#D5C2C8'
    }
  },
  {
    id: 'orange',
    label: '橙色',
    seed: '#FF9800',
    dark: {
      primary: '#FFB86E',
      onPrimary: '#4A2800',
      primaryContainer: '#693C00',
      onPrimaryContainer: '#FFDCBD',
      surface: '#17130E',
      nav: '#1E1812',
      card: '#262019',
      cardHi: '#312921',
      border: '#43382E'
    },
    light: {
      primary: '#8B5000',
      onPrimary: '#FFFFFF',
      primaryContainer: '#FFDCBD',
      onPrimaryContainer: '#2C1600',
      surface: '#FFF8F4',
      nav: '#F8EFE8',
      card: '#F1E7DF',
      cardHi: '#E9DDD4',
      border: '#D5C5B9'
    }
  }
];

export function findThemeColor(id) {
  for (let i = 0; i < THEME_COLORS.length; i++) {
    if (THEME_COLORS[i].id === id) return THEME_COLORS[i];
  }
  return THEME_COLORS[0];
}

export function buildTheme(colorId, modeId) {
  const mode = modeId === 'light' ? 'light' : modeId === 'oled' ? 'oled' : 'dark';
  const entry = findThemeColor(colorId);
  const isLight = mode === 'light';
  const pal = isLight ? entry.light : entry.dark;
  const isOled = mode === 'oled';

  const bg = isOled ? '#000000' : pal.surface;
  const navBg = isOled ? '#0A0D0A' : pal.nav;
  const cardBg = isOled ? '#121612' : pal.card;
  const cardHiBg = isOled ? '#1B201B' : pal.cardHi;
  const border = isOled ? '#262D26' : pal.border;
  const text = isLight ? '#181D18' : '#E6EAE4';
  const textDim = isLight ? '#556055' : '#9AA498';
  const trackBg = isLight ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.28)';
  const danger = isLight ? '#BA1A1A' : '#FFB4AB';

  return {
    colorId: entry.id,
    colorLabel: entry.label,
    modeId: mode,
    modeLabel: mode === 'light' ? '浅色' : mode === 'oled' ? 'OLED黑' : '深色',
    isLight: isLight,
    seed: entry.seed,
    primary: pal.primary,
    onPrimary: pal.onPrimary,
    primaryContainer: pal.primaryContainer,
    onPrimaryContainer: pal.onPrimaryContainer,
    bg: bg,
    navBg: navBg,
    cardBg: cardBg,
    cardHiBg: cardHiBg,
    border: border,
    text: text,
    textDim: textDim,
    trackBg: trackBg,
    danger: danger,
    // 常用组件内联样式（直接喂给模板 :style，避免运行时重复分配）
    s: {
      page: { backgroundColor: bg },
      nav: { backgroundColor: navBg, borderRightColor: border },
      tab: { backgroundColor: cardBg },
      tabOn: { backgroundColor: pal.primaryContainer },
      tabText: { color: textDim },
      tabTextOn: { color: pal.onPrimaryContainer },
      card: { backgroundColor: cardBg, borderColor: border },
      cardHi: { backgroundColor: cardHiBg, borderColor: border },
      chip: { backgroundColor: cardBg, borderColor: border },
      chipOn: { backgroundColor: pal.primaryContainer, borderColor: pal.primary },
      chipText: { color: textDim },
      chipTextOn: { color: pal.onPrimaryContainer },
      btnPrimary: { backgroundColor: pal.primary },
      btnPrimaryText: { color: pal.onPrimary },
      btnTonal: { backgroundColor: pal.primaryContainer },
      btnTonalText: { color: pal.onPrimaryContainer },
      btnMuted: { backgroundColor: cardHiBg },
      text: { color: text },
      textDim: { color: textDim },
      accentText: { color: pal.primary },
      badge: { backgroundColor: pal.primaryContainer },
      badgeText: { color: pal.onPrimaryContainer },
      hr: { backgroundColor: border },
      playSide: { backgroundColor: navBg },
      playCard: { backgroundColor: cardBg }
    }
  };
}
