import { describe, expect, it } from 'vitest';
import { applyPortalTheme, resolveInitialTheme } from '../theme';

describe('portal theme', () => {
  it('resolves initial theme from stored preference then system preference', () => {
    expect(resolveInitialTheme('dark', false)).toBe('dark');
    expect(resolveInitialTheme('light', true)).toBe('light');
    expect(resolveInitialTheme(null, true)).toBe('dark');
    expect(resolveInitialTheme('invalid', false)).toBe('light');
  });

  it('applies dark class and persists preference', () => {
    const classes = new Set<string>();
    const store = new Map<string, string>();
    const fakeDoc = {
      body: {
        classList: {
          toggle: (name: string, force?: boolean) => {
            if (force) classes.add(name);
            else classes.delete(name);
          },
          contains: (name: string) => classes.has(name),
        },
      },
    } as unknown as Document;
    const fakeStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    } as unknown as Storage;

    applyPortalTheme('dark', fakeDoc, fakeStorage);
    expect(classes.has('dark')).toBe(true);
    expect(store.get('pnm_portal_theme')).toBe('dark');

    applyPortalTheme('light', fakeDoc, fakeStorage);
    expect(classes.has('dark')).toBe(false);
    expect(store.get('pnm_portal_theme')).toBe('light');
  });
});
