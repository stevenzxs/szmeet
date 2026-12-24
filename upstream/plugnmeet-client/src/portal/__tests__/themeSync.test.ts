import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PORTAL_THEME_EVENT, setPortalTheme } from '../theme';

const systemSettingsPage = readFileSync(
  new URL('../pages/AdminSystemSettingsPage.tsx', import.meta.url),
  'utf8',
);
const portalUi = readFileSync(new URL('../ui.tsx', import.meta.url), 'utf8');

afterEach(() => vi.unstubAllGlobals());

describe('portal theme sync contract (UI-20261224-05)', () => {
  it('setPortalTheme notifies every usePortalTheme subscriber', () => {
    const handlers = new Set<(e: Event) => void>();
    const store = new Map<string, string>();
    const makeClassList = () => {
      const set = new Set<string>();
      return {
        toggle: (n: string, f?: boolean) => (f ? set.add(n) : set.delete(n)),
        contains: (n: string) => set.has(n),
      };
    };
    vi.stubGlobal('document', {
      documentElement: { classList: makeClassList() },
      body: { classList: makeClassList() },
    });
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
      dispatchEvent: (e: Event) => {
        handlers.forEach((h) => h(e));
        return true;
      },
      addEventListener: (_: string, h: (e: Event) => void) => void handlers.add(h),
      removeEventListener: (_: string, h: (e: Event) => void) => void handlers.delete(h),
    });
    const seen: string[] = [];
    const handler = (e: Event) => seen.push(e.type);
    window.addEventListener(PORTAL_THEME_EVENT, handler);
    window.addEventListener('storage', handler);

    setPortalTheme('dark');
    expect(seen).toEqual([PORTAL_THEME_EVENT]);
    expect(store.get('pnm_portal_theme')).toBe('dark');
  });

  it('admin system settings page subscribes to the global theme store', () => {
    expect(systemSettingsPage).toContain('usePortalTheme');
    expect(systemSettingsPage).toContain('setPortalTheme(result.theme)');
  });

  it('admin system settings page syncs the backend theme into the local store on load', () => {
    expect(systemSettingsPage).toContain('setPortalTheme(settings.theme)');
  });

  it('no longer uses a private theme state or applies the theme without notifying', () => {
    expect(systemSettingsPage).not.toContain('applyPortalTheme');
    expect(systemSettingsPage).not.toContain('useState<PortalTheme>');
  });

  it('admin theme toggle persists to the backend while the home rail stays local-only', () => {
    expect(portalUi).toContain('syncServerTheme?: boolean');
    expect(portalUi).toContain('void updateTheme(next)');
    expect(portalUi).toMatch(/updateTheme\(next\)\.catch\(/);
  });
});
