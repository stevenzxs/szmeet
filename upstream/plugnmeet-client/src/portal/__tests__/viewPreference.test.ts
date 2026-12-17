import { describe, expect, it } from 'vitest';
import {
  getDefaultAdminView,
  readAdminViewPreference,
  writeAdminViewPreference,
} from '../viewPreference';

describe('admin view preference', () => {
  it('defaults to cards on narrow screens and tables on desktop', () => {
    expect(getDefaultAdminView(true)).toBe('cards');
    expect(getDefaultAdminView(false)).toBe('table');
  });

  it('stores users and history choices separately', () => {
    const storage = new Map<string, string>();
    const adapter = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    } as unknown as Storage;

    writeAdminViewPreference('users', 'cards', adapter);
    writeAdminViewPreference('history', 'table', adapter);

    expect(readAdminViewPreference('users', adapter)).toBe('cards');
    expect(readAdminViewPreference('history', adapter)).toBe('table');
  });

  it('returns null for invalid stored values', () => {
    const storage = { getItem: () => 'compact' } as unknown as Storage;
    expect(readAdminViewPreference('users', storage)).toBeNull();
  });

  it('tolerates storage read and write failures', () => {
    const brokenStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    } as unknown as Storage;

    expect(readAdminViewPreference('users', brokenStorage)).toBeNull();
    expect(() => writeAdminViewPreference('users', 'cards', brokenStorage)).not.toThrow();
  });
});
