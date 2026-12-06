export interface ColorStyle {
  fill: string;
  stroke: string;
  text: string;
}

export interface ThemePalette {
  name: string;
  bg: string;
  grid: string;
  edge: string;
  tokens: Record<string, ColorStyle>;
}

export const THEMES: Record<string, ThemePalette> = {
  IEEE_CLEAN: {
    name: 'IEEE_CLEAN',
    bg: '#FFFFFF',
    grid: '#E5E7EB',
    edge: '#1F2937',
    tokens: {
      g0: { fill: '#F8FAFC', stroke: '#94A3B8', text: '#0F172A' },
      g1: { fill: '#F1F5F9', stroke: '#64748B', text: '#0F172A' },
      g2: { fill: '#E2E8F0', stroke: '#475569', text: '#0F172A' },
      g3: { fill: '#CBD5E1', stroke: '#334155', text: '#0F172A' },
      c1: { fill: '#DBEAFE', stroke: '#1D4ED8', text: '#1E3A8A' },
      c2: { fill: '#CCFBF1', stroke: '#0F766E', text: '#134E4A' },
      c3: { fill: '#FEF3C7', stroke: '#B45309', text: '#78350F' },
      c4: { fill: '#FCE7F3', stroke: '#BE185D', text: '#831843' },
      c5: { fill: '#EDE9FE', stroke: '#6D28D9', text: '#4C1D95' },
      c6: { fill: '#DCFCE7', stroke: '#15803D', text: '#14532D' },
      c7: { fill: '#FEE2E2', stroke: '#B91C1C', text: '#7F1D1D' },
      c8: { fill: '#FFEDD5', stroke: '#C2410C', text: '#7C2D12' },
    },
  },
  NATURE_MUTED: {
    name: 'NATURE_MUTED',
    bg: '#FFFFFF',
    grid: '#ECECE7',
    edge: '#2D3134',
    tokens: {
      g0: { fill: '#FAFAF8', stroke: '#A8A29E', text: '#1C1917' },
      g1: { fill: '#F5F5F4', stroke: '#78716C', text: '#1C1917' },
      g2: { fill: '#E7E5E4', stroke: '#57534E', text: '#1C1917' },
      g3: { fill: '#D6D3D1', stroke: '#44403C', text: '#1C1917' },
      c1: { fill: '#E0ECF4', stroke: '#3B6E8C', text: '#1B3A4B' },
      c2: { fill: '#E2EFE8', stroke: '#3D7A5E', text: '#1B4332' },
      c3: { fill: '#F6E8D5', stroke: '#A86B2D', text: '#5C3A14' },
      c4: { fill: '#F2E0E4', stroke: '#9E475B', text: '#5A1F2E' },
      c5: { fill: '#E9E4F0', stroke: '#6B5B95', text: '#352B4F' },
      c6: { fill: '#E5F0DC', stroke: '#5B8441', text: '#2C441E' },
      c7: { fill: '#F5DFDC', stroke: '#A84A3E', text: '#5E231B' },
      c8: { fill: '#F7ECD9', stroke: '#B07B32', text: '#5D3E12' },
    },
  },
  DARK_TECH: {
    name: 'DARK_TECH',
    bg: '#0F172A',
    grid: '#1E293B',
    edge: '#CBD5E1',
    tokens: {
      g0: { fill: '#1E293B', stroke: '#475569', text: '#E2E8F0' },
      g1: { fill: '#1E293B', stroke: '#64748B', text: '#F1F5F9' },
      g2: { fill: '#334155', stroke: '#94A3B8', text: '#F8FAFC' },
      g3: { fill: '#475569', stroke: '#CBD5E1', text: '#FFFFFF' },
      c1: { fill: '#1E3A8A', stroke: '#60A5FA', text: '#DBEAFE' },
      c2: { fill: '#134E4A', stroke: '#2DD4BF', text: '#CCFBF1' },
      c3: { fill: '#78350F', stroke: '#FBBF24', text: '#FEF3C7' },
      c4: { fill: '#831843', stroke: '#F472B6', text: '#FCE7F3' },
      c5: { fill: '#4C1D95', stroke: '#A78BFA', text: '#EDE9FE' },
      c6: { fill: '#14532D', stroke: '#4ADE80', text: '#DCFCE7' },
      c7: { fill: '#7F1D1D', stroke: '#F87171', text: '#FEE2E2' },
      c8: { fill: '#7C2D12', stroke: '#FB923C', text: '#FFEDD5' },
    },
  },
};

export function getTheme(name: string): ThemePalette {
  return THEMES[name] ?? THEMES.IEEE_CLEAN;
}

export function resolveColor(themeName: string, token: string): ColorStyle {
  const theme = getTheme(themeName);
  if (theme.tokens[token]) return theme.tokens[token];
  if (token.startsWith('#')) {
    return { fill: token, stroke: theme.edge, text: theme.edge };
  }
  return theme.tokens.c1;
}