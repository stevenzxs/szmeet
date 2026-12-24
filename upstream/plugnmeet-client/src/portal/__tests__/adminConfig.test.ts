import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PERMISSIONS,
  loadPermissions,
  PERMISSIONS_STORAGE_KEY,
  savePermissions,
} from '../adminConfig';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, v),
  };
}

describe('admin permissions config', () => {
  it('falls back to the design artboard defaults when storage is empty', () => {
    const storage = createMemoryStorage();
    expect(loadPermissions(storage)).toEqual(DEFAULT_PERMISSIONS);
    expect(DEFAULT_PERMISSIONS.map((p) => p.code)).toEqual([
      'user:read',
      'user:update',
      'role:assign',
    ]);
  });

  it('persists edited permissions under the versioned key', () => {
    const storage = createMemoryStorage();
    const perms = [
      ...DEFAULT_PERMISSIONS,
      { ...DEFAULT_PERMISSIONS[0], id: 'p4', name: '导出记录' },
    ];
    savePermissions(perms, storage);
    expect(storage.getItem(PERMISSIONS_STORAGE_KEY)).toBeTruthy();
    expect(loadPermissions(storage)).toHaveLength(4);
  });

  it('recovers gracefully from malformed stored JSON', () => {
    const storage = createMemoryStorage();
    storage.setItem(PERMISSIONS_STORAGE_KEY, '{bad');
    expect(loadPermissions(storage)).toEqual(DEFAULT_PERMISSIONS);
  });
});
