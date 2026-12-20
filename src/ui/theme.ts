import { MD3LightTheme, type MD3Theme } from 'react-native-paper';
import { Easing } from 'react-native-reanimated';

export const colors = {
  navy: '#1b2470',
  navyDark: '#0a1033',
  accent: '#6d5efc',
  accentDark: '#4a3be0',
  cyan: '#22d3ee',
  bg: '#eef1fb',
  card: '#ffffff',
  border: '#e1e6f5',
  text: '#0e1530',
  muted: '#5f6b8a',
  green: '#12a05c',
  greenBg: '#dcf6e8',
  orange: '#d97706',
  orangeBg: '#fff0d6',
  red: '#d6303f',
  redBg: '#fde4e7',
  blueBg: '#e5e9ff',
  grayBg: '#e9edf6',
};

/** Reusable gradients (start -> end). */
export const gradients = {
  hero: ['#0a1033', '#1b2470', '#4a3be0'] as const,
  primary: ['#7a6bff', '#4a3be0'] as const,
  header: ['#0a1033', '#1b2470'] as const,
  glow: ['#d9defc', '#eef1fb'] as const,
  cyan: ['#22d3ee', '#6d5efc'] as const,
};

/** Soft layered shadow that gives cards physical depth. */
export const shadow = {
  shadowColor: '#1b2470',
  shadowOpacity: 0.12,
  shadowRadius: 16,
  shadowOffset: { width: 0, height: 8 },
  elevation: 4,
} as const;

export const radius = { sm: 12, md: 16, lg: 22, pill: 999 };

/** Strong ease-out for UI entrances and press feedback. */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

export const theme: MD3Theme = {
  ...MD3LightTheme,
  roundness: 4,
  colors: {
    ...MD3LightTheme.colors,
    primary: colors.accentDark,
    onPrimary: '#fff',
    primaryContainer: colors.blueBg,
    secondary: colors.navy,
    background: colors.bg,
    surface: colors.card,
    outline: colors.border,
    error: colors.red,
  },
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
