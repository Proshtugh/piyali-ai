export interface ColorStyle {
  fill: string;
  fillTop: string;
  fillBottom: string;
  stroke: string;
  text: string;
}

export interface ThemePalette {
  name: string;
  bg: string;
  grid: string;
  edge: string;
  pillBg: string;
  tokens: Record<string, ColorStyle>;
}

export const THEMES: Record<string, ThemePalette> = {
  IEEE_CLEAN: {
    name: 'IEEE_CLEAN',
    bg: '#FFFFFF',
    grid: '#E2E8F0',
    edge: '#1E293B',
    pillBg: '#FFFFFF',
    tokens: {
      g0: { fill: '#F8FAFC', fillTop: '#F8FAFC', fillBottom: '#F1F5F9', stroke: '#94A3B8', text: '#0F172A' },
      g1: { fill: '#F1F5F9', fillTop: '#F8FAFC', fillBottom: '#E2E8F0', stroke: '#64748B', text: '#0F172A' },
      g2: { fill: '#E2E8F0', fillTop: '#F1F5F9', fillBottom: '#CBD5E1', stroke: '#475569', text: '#0F172A' },
      g3: { fill: '#CBD5E1', fillTop: '#E2E8F0', fillBottom: '#94A3B8', stroke: '#334155', text: '#0F172A' },
      c1: { fill: '#DBEAFE', fillTop: '#EFF6FF', fillBottom: '#BFDBFE', stroke: '#2563EB', text: '#1E3A8A' },
      c2: { fill: '#CCFBF1', fillTop: '#F0FDFA', fillBottom: '#99F6E4', stroke: '#0D9488', text: '#134E4A' },
      c3: { fill: '#FEF3C7', fillTop: '#FFFBEB', fillBottom: '#FDE68A', stroke: '#D97706', text: '#78350F' },
      c4: { fill: '#FCE7F3', fillTop: '#FDF2F8', fillBottom: '#FBCFE8', stroke: '#DB2777', text: '#831843' },
      c5: { fill: '#EDE9FE', fillTop: '#F5F3FF', fillBottom: '#DDD6FE', stroke: '#7C3AED', text: '#4C1D95' },
      c6: { fill: '#DCFCE7', fillTop: '#F0FDF4', fillBottom: '#BBF7D0', stroke: '#16A34A', text: '#14532D' },
      c7: { fill: '#FEE2E2', fillTop: '#FEF2F2', fillBottom: '#FECACA', stroke: '#DC2626', text: '#7F1D1D' },
      c8: { fill: '#FFEDD5', fillTop: '#FFF7ED', fillBottom: '#FED7AA', stroke: '#EA580C', text: '#7C2D12' },
    },
  },
  DARK_TECH: {
    name: 'DARK_TECH',
    bg: '#090D16',
    grid: '#1A2236',
    edge: '#94A3B8',
    pillBg: '#0F172A',
    tokens: {
      g0: { fill: '#111827', fillTop: '#131C2E', fillBottom: '#0D1321', stroke: '#334155', text: '#E2E8F0' },
      g1: { fill: '#1E293B', fillTop: '#243247', fillBottom: '#162032', stroke: '#475569', text: '#F1F5F9' },
      g2: { fill: '#334155', fillTop: '#3E4E68', fillBottom: '#273449', stroke: '#64748B', text: '#F8FAFC' },
      g3: { fill: '#475569', fillTop: '#52647F', fillBottom: '#36445A', stroke: '#94A3B8', text: '#FFFFFF' },
      c1: { fill: '#1D4ED8', fillTop: '#2563EB', fillBottom: '#1E3A8A', stroke: '#38BDF8', text: '#F0F9FF' },
      c2: { fill: '#0F766E', fillTop: '#14B8A6', fillBottom: '#115E59', stroke: '#2DD4BF', text: '#F0FDFA' },
      c3: { fill: '#B45309', fillTop: '#F59E0B', fillBottom: '#92400E', stroke: '#FCD34D', text: '#FFFBEB' },
      c4: { fill: '#BE185D', fillTop: '#EC4899', fillBottom: '#831843', stroke: '#F472B6', text: '#FDF2F8' },
      c5: { fill: '#6D28D9', fillTop: '#8B5CF6', fillBottom: '#4C1D95', stroke: '#C4B5FD', text: '#F5F3FF' },
      c6: { fill: '#15803D', fillTop: '#22C55E', fillBottom: '#14532D', stroke: '#4ADE80', text: '#F0FDF4' },
      c7: { fill: '#B91C1C', fillTop: '#EF4444', fillBottom: '#7F1D1D', stroke: '#FCA5A5', text: '#FEF2F2' },
      c8: { fill: '#C2410C', fillTop: '#F97316', fillBottom: '#7C2D12', stroke: '#FDBA74', text: '#FFF7ED' },
    },
  },
  NATURE_MUTED: {
    name: 'NATURE_MUTED',
    bg: '#FFFFFF',
    grid: '#ECECE7',
    edge: '#2D3134',
    pillBg: '#FFFFFF',
    tokens: {
      g0: { fill: '#FAFAF8', fillTop: '#FFFFFF', fillBottom: '#F5F5F0', stroke: '#A8A29E', text: '#1C1917' },
      g1: { fill: '#F5F5F4', fillTop: '#FAFAF9', fillBottom: '#E7E5E4', stroke: '#78716C', text: '#1C1917' },
      g2: { fill: '#E7E5E4', fillTop: '#F5F5F4', fillBottom: '#D6D3D1', stroke: '#57534E', text: '#1C1917' },
      g3: { fill: '#D6D3D1', fillTop: '#E7E5E4', fillBottom: '#A8A29E', stroke: '#44403C', text: '#1C1917' },
      c1: { fill: '#E0ECF4', fillTop: '#F0F6FA', fillBottom: '#C8DFEE', stroke: '#3B6E8C', text: '#1B3A4B' },
      c2: { fill: '#E2EFE8', fillTop: '#F1F8F4', fillBottom: '#C9E3D5', stroke: '#3D7A5E', text: '#1B4332' },
      c3: { fill: '#F6E8D5', fillTop: '#FBF4EA', fillBottom: '#EED6B8', stroke: '#A86B2D', text: '#5C3A14' },
      c4: { fill: '#F2E0E4', fillTop: '#F9EFF1', fillBottom: '#E5C6CD', stroke: '#9E475B', text: '#5A1F2E' },
      c5: { fill: '#E9E4F0', fillTop: '#F4F1F8', fillBottom: '#D8CEE6', stroke: '#6B5B95', text: '#352B4F' },
      c6: { fill: '#E5F0DC', fillTop: '#F2F8EC', fillBottom: '#D0E4BF', stroke: '#5B8441', text: '#2C441E' },
      c7: { fill: '#F5DFDC', fillTop: '#FAEFED', fillBottom: '#EBC4BF', stroke: '#A84A3E', text: '#5E231B' },
      c8: { fill: '#F7ECD9', fillTop: '#FCF6EB', fillBottom: '#EFE0C2', stroke: '#B07B32', text: '#5D3E12' },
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
    return { fill: token, fillTop: token, fillBottom: token, stroke: theme.edge, text: theme.edge };
  }
  return theme.tokens.c1;
}