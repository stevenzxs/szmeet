export type PortalTheme = 'light' | 'dark';

export const PORTAL_THEME_KEY = 'pnm_portal_theme';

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

export function togglePortalTheme(): PortalTheme {
  const next: PortalTheme = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
  applyPortalTheme(next);
  return next;
}
