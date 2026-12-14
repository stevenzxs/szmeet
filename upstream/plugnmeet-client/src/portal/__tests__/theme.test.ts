import { describe, expect, it } from 'vitest';
import { applyPortalTheme, resolveInitialTheme } from '../theme';

describe('portal theme', () => {
  it('resolves initial theme from stored preference then system preference', () => {
    expect(resolveInitialTheme('dark', false)).toBe('dark');
    expect(resolveInitialTheme('light', true)).toBe('light');
    expect(resolveInitialTheme(null, true)).toBe('dark');
    expect(resolveInitialTheme('invalid', false)).toBe('light');
  });

  it('toggles dark class on both documentElement and body and persists preference', () => {
    const htmlClasses = new Set<string>(['dark']);
    const bodyClasses = new Set<string>();
    const store = new Map<string, string>();
    const makeClassList = (set: Set<string>) => ({
      toggle: (name: string, force?: boolean) => {
        if (force) set.add(name);
        else set.delete(name);
      },
      contains: (name: string) => set.has(name),
    });
    const fakeDoc = {
      documentElement: { classList: makeClassList(htmlClasses) },
      body: { classList: makeClassList(bodyClasses) },
    } as unknown as Document;
    const fakeStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    } as unknown as Storage;

    applyPortalTheme('light', fakeDoc, fakeStorage);
    expect(htmlClasses.has('dark')).toBe(false);
    expect(bodyClasses.has('dark')).toBe(false);
    expect(store.get('pnm_portal_theme')).toBe('light');

    applyPortalTheme('dark', fakeDoc, fakeStorage);
    expect(htmlClasses.has('dark')).toBe(true);
    expect(bodyClasses.has('dark')).toBe(true);
    expect(store.get('pnm_portal_theme')).toBe('dark');
  });
});
