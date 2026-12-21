import { configureFonts, MD3LightTheme, type MD3Theme } from 'react-native-paper';
import { Easing } from 'react-native-reanimated';

/**
 * Design tokens (personal-design-system, teal accent). Key names are kept so
 * screens keep working: navy* = deep hero tone, accent* = primary, blueBg = primarySoft.
 */
export const colors = {
  navy: '#0F3B37',
  navyDark: '#0A2A27',
  accent: '#0F766E',
  accentDark: '#0F766E',
  accentPressed: '#0B5F58',
  cyan: '#2DD4BF',
  bg: '#F3F5F4',
  card: '#FFFFFF',
  surfaceAlt: '#EDF1EF',
  border: '#E2E8E5',
  borderStrong: '#C9D3CF',
  text: '#0C1A17',
  muted: '#56665F',
  subtle: '#8A9893',
  green: '#15803D',
  greenBg: '#E3F4E8',
  orange: '#B45309',
  orangeBg: '#FDF0DC',
  red: '#D93F45',
  redBg: '#FCE9EA',
  blueBg: '#DDF1EE',
  grayBg: '#EDF1EF',
  heroText: '#FFFFFF',
  heroMuted: 'rgba(255,255,255,0.75)',
  toastError: '#FF8A8C',
  heroSoft: 'rgba(255,255,255,0.15)',
  overlay: 'rgba(8, 20, 18, 0.45)',
};

/** Calm: solid tones, not decorative gradients. Pairs kept for API compatibility. */
export const gradients = {
  hero: ['#0F766E', '#0F766E'] as const,
  primary: ['#0F766E', '#0F766E'] as const,
  header: ['#FFFFFF', '#FFFFFF'] as const,
  glow: ['#F3F5F4', '#F3F5F4'] as const,
  cyan: ['#0F766E', '#0F766E'] as const,
};

/** Whisper shadow for cards; the hairline border does the separation. */
export const shadow = {
  shadowColor: '#0C1A17',
  shadowOpacity: 0.05,
  shadowRadius: 8,
  shadowOffset: { width: 0, height: 2 },
  elevation: 1,
} as const;

/** Floating things only (FAB, toast, tab bar). */
export const raised = {
  shadowColor: '#0C1A17',
  shadowOpacity: 0.16,
  shadowRadius: 16,
  shadowOffset: { width: 0, height: 6 },
  elevation: 6,
} as const;

export const radius = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };

/** Strong ease-out for UI entrances and press feedback. */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

/** Type scale (personal-design-system). Use via `type.*` or Paper variants below. */
export const type = {
  display: { fontWeight: '700', fontSize: 34, lineHeight: 40, letterSpacing: -0.6 },
  title: { fontWeight: '700', fontSize: 24, lineHeight: 30, letterSpacing: -0.3 },
  headline: { fontWeight: '600', fontSize: 17, lineHeight: 22, letterSpacing: -0.1 },
  body: { fontWeight: '400', fontSize: 15, lineHeight: 21 },
  bodyStrong: { fontWeight: '600', fontSize: 15, lineHeight: 21 },
  label: { fontWeight: '500', fontSize: 14, lineHeight: 19 },
  caption: { fontWeight: '500', fontSize: 12, lineHeight: 16 },
  overline: { fontWeight: '600', fontSize: 11, lineHeight: 14, letterSpacing: 0.8, textTransform: 'uppercase' },
} as const;

/** Alias of `type` for files where `type` is a common local name. */
export const typo = type;

/** Layout constants. */
export const layout = { wideBreakpoint: 768, maxContentWidth: 1040, formMaxWidth: 640, sheetMaxWidth: 560, gutter: 16 };

/** Standard native header, defined once for every stack/tab navigator. */
export const headerOptions = {
  headerStyle: { backgroundColor: colors.bg },
  headerShadowVisible: false,
  headerTintColor: colors.text,
  headerTitleStyle: { fontWeight: '600', fontSize: 17 },
} as const;

const fonts = configureFonts({
  config: {
    displaySmall: type.display, headlineSmall: type.title, titleMedium: type.headline, titleSmall: type.bodyStrong,
    bodyLarge: type.body, bodyMedium: type.body, bodySmall: type.caption, labelLarge: type.label, labelMedium: type.caption, labelSmall: type.overline,
  },
});

export const theme: MD3Theme = {
  ...MD3LightTheme,
  fonts,
  roundness: 3,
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

export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 };
