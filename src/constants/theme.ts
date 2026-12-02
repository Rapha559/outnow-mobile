import { Platform } from 'react-native';

const whiteTheme = {
  text: '#111827',
  background: '#ffffff',
  backgroundElement: '#f9fafb',
  backgroundSelected: '#f3efff',
  textSecondary: '#6b7280',
} as const;

// Match the system-driven appearance in the Expo root layout. Components
// using useTheme now get a true dark palette rather than light-only colors.
const darkTheme = {
  text: '#f9fafb',
  background: '#0b0b10',
  backgroundElement: '#17171f',
  backgroundSelected: '#2a1f3d',
  textSecondary: '#aeb4c2',
} as const;

export const Colors = {
  light: whiteTheme,
  dark: darkTheme,
} as const;

export type ThemeColor = keyof typeof whiteTheme;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
