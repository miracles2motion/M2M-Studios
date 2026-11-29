import rawTokens from '../../m2m-ui-tokens.json';

export const M2M_UI_TOKENS = rawTokens;
export type M2MThemeMode = 'dark' | 'light';
export type ThemeMode = M2MThemeMode;

const THEME_STORAGE_KEY = 'm2m-studio/theme-mode';

export function getInitialThemeMode(): M2MThemeMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage block
  }
  return 'dark';
}

export function applyThemeMode(mode: M2MThemeMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', mode);
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Ignore storage block
  }
}

export const applyThemeVariables = applyThemeMode;
