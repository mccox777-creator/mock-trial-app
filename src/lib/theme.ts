import { Platform, useColorScheme, useWindowDimensions } from 'react-native';

// League palette: a deep navy brand band with a gold rule, slate neutrals, plus the two
// exhibit-sticker colors trial lawyers already read at a glance (plaintiff yellow, defense blue).
const light = {
  bg: '#EEF1F5',
  surface: '#FFFFFF',
  surfaceAlt: '#E6EBF2',
  ink: '#0F1B2D',
  muted: '#566378',
  line: '#D5DCE6',
  accent: '#173F7A',
  accentInk: '#FFFFFF',
  /** Header bars, table heads, hero bands. Stays navy in dark mode too. */
  brand: '#0B1F3F',
  brandAlt: '#132D57',
  brandInk: '#FFFFFF',
  brandMuted: '#A9B8D0',
  gold: '#C9A227',
  goldInk: '#2A2000',
  plaintiff: '#F3CB4F',
  plaintiffInk: '#3A2C00',
  defense: '#8DBBE8',
  defenseInk: '#0B2742',
  good: '#1E7B4F',
  warn: '#A65D00',
  bad: '#B3261E',
};

const dark: typeof light = {
  bg: '#0B1018',
  surface: '#141C28',
  surfaceAlt: '#1E2836',
  ink: '#E8EDF4',
  muted: '#9AA6B6',
  line: '#283344',
  accent: '#8DB6F2',
  accentInk: '#0B1A2E',
  brand: '#08162E',
  brandAlt: '#10264A',
  brandInk: '#FFFFFF',
  brandMuted: '#9DAECB',
  gold: '#D4AF37',
  goldInk: '#2A2000',
  plaintiff: '#D9B23C',
  plaintiffInk: '#221A00',
  defense: '#6A9FD4',
  defenseInk: '#04182B',
  good: '#5CC08C',
  warn: '#E0A24A',
  bad: '#EF7A70',
};

export type Palette = typeof light;

export function useTheme(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = { sm: 4, md: 8, lg: 10 };

/** Condensed display face for headings, scores and navigation (loaded in the root layout; falls back to the system face). */
export const display = {
  semibold: 'BarlowCondensed_600SemiBold',
  bold: 'BarlowCondensed_700Bold',
  heavy: 'BarlowCondensed_800ExtraBold',
};

/** Widest the page content grows on a desktop browser, so lines stay readable. */
export const CONTENT_MAX = 1120;

/** True on a desktop-width browser window, where the app uses a top navigation bar. */
export function useWide(): boolean {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' && width >= 900;
}

/** Soft card shadow (React Native 0.76+ supports boxShadow on every platform). */
export const shadow = { boxShadow: '0px 1px 2px rgba(15, 27, 45, 0.06), 0px 2px 8px rgba(15, 27, 45, 0.06)' } as const;

/** A hex color at the given opacity, for tinted fills. */
export function tint(hex: string, alpha: number): string {
  const a = Math.round(alpha * 255).toString(16).padStart(2, '0');
  return hex.length === 7 ? hex + a : hex;
}
