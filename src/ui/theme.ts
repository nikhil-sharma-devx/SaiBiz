import { MD3LightTheme, type MD3Theme } from 'react-native-paper';

export const colors = {
  navy: '#14306b',
  navyDark: '#0d2250',
  bg: '#f5f7fb',
  card: '#ffffff',
  border: '#dde3ee',
  text: '#142033',
  muted: '#5d6b82',
  green: '#1b8a4b',
  greenBg: '#e3f5ea',
  orange: '#d97706',
  orangeBg: '#fff1dc',
  red: '#c62828',
  redBg: '#fde8e8',
  blueBg: '#e6edfb',
  grayBg: '#eceff4',
};

export const theme: MD3Theme = {
  ...MD3LightTheme,
  roundness: 3,
  colors: {
    ...MD3LightTheme.colors,
    primary: colors.navy,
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
