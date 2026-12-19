import { useCallback, useSyncExternalStore } from 'react';

export type PortalTheme = 'light' | 'dark';

export const PORTAL_THEME_KEY = 'pnm_portal_theme';
export const PORTAL_THEME_EVENT = 'portal-theme-change';

export function resolveInitialTheme(stored: string | null, systemDark: boolean): PortalTheme {
  if (stored === 'dark' || stored === 'light') return stored;
  return systemDark ? 'dark' : 'light';
}

export function getPortalTheme(): PortalTheme {
  if (typeof window === 'undefined') return 'light';
  return resolveInitialTheme(
    window.localStorage.getItem(PORTAL_THEME_KEY),
    window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false,
  );
}

export function applyPortalTheme(
  theme: PortalTheme,
  doc: Document = document,
  storage: Storage = window.localStorage,
): void {
  const isDark = theme === 'dark';
  doc.documentElement.classList.toggle('dark', isDark);
  doc.body?.classList.toggle('dark', isDark);
  storage.setItem(PORTAL_THEME_KEY, theme);
}

function notifyThemeChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(PORTAL_THEME_EVENT));
  }
}

export function setPortalTheme(theme: PortalTheme): void {
  applyPortalTheme(theme);
  notifyThemeChange();
}

export function togglePortalTheme(): PortalTheme {
  const next: PortalTheme = getPortalTheme() === 'dark' ? 'light' : 'dark';
  setPortalTheme(next);
  return next;
}

export function subscribePortalTheme(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener('storage', onChange);
  window.addEventListener(PORTAL_THEME_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(PORTAL_THEME_EVENT, onChange);
  };
}

export function usePortalTheme(): [PortalTheme, (theme: PortalTheme) => void] {
  const theme = useSyncExternalStore(subscribePortalTheme, getPortalTheme, () => 'light' as const);
  const setTheme = useCallback((next: PortalTheme) => {
    setPortalTheme(next);
  }, []);
  return [theme, setTheme];
}
