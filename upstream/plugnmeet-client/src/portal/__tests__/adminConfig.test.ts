import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MENUS,
  DEFAULT_PERMISSIONS,
  loadMenus,
  loadPermissions,
  MENUS_STORAGE_KEY,
  PERMISSIONS_STORAGE_KEY,
  saveMenus,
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

describe('admin permissions & menus config', () => {
  it('falls back to the design artboard defaults when storage is empty', () => {
    const storage = createMemoryStorage();
    expect(loadPermissions(storage)).toEqual(DEFAULT_PERMISSIONS);
    expect(loadMenus(storage)).toEqual(DEFAULT_MENUS);
    expect(DEFAULT_PERMISSIONS.map((p) => p.code)).toEqual([
      'user:read',
      'user:update',
      'role:assign',
    ]);
  });

  it('persists edited permissions and menus under versioned keys', () => {
    const storage = createMemoryStorage();
    const perms = [
      ...DEFAULT_PERMISSIONS,
      { ...DEFAULT_PERMISSIONS[0], id: 'p4', name: '导出记录' },
    ];
    const menus = DEFAULT_MENUS.map((m) =>
      m.id === 'menu-users' ? { ...m, status: '停用' as const } : m,
    );
    savePermissions(perms, storage);
    saveMenus(menus, storage);
    expect(storage.getItem(PERMISSIONS_STORAGE_KEY)).toBeTruthy();
    expect(storage.getItem(MENUS_STORAGE_KEY)).toBeTruthy();
    expect(loadPermissions(storage)).toHaveLength(4);
    expect(loadMenus(storage).find((m) => m.id === 'menu-users')?.status).toBe('停用');
  });

  it('recovers gracefully from malformed stored JSON', () => {
    const storage = createMemoryStorage();
    storage.setItem(PERMISSIONS_STORAGE_KEY, '{bad');
    storage.setItem(MENUS_STORAGE_KEY, '{"not":"array"}');
    expect(loadPermissions(storage)).toEqual(DEFAULT_PERMISSIONS);
    expect(loadMenus(storage)).toEqual(DEFAULT_MENUS);
  });
});
