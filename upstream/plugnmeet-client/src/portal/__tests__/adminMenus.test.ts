import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deriveNavMenus,
  getAdminMenusSnapshot,
  refreshAdminMenus,
  resolveMenuSection,
  sortMenus,
  type AdminMenuDto,
} from '../adminMenus';

afterEach(() => vi.unstubAllGlobals());

const menusPage = readFileSync(new URL('../pages/AdminMenusPage.tsx', import.meta.url), 'utf8');
const managerPage = readFileSync(new URL('../pages/AdminManagerPage.tsx', import.meta.url), 'utf8');
const adminConfig = readFileSync(new URL('../adminConfig.ts', import.meta.url), 'utf8');

const seed = (overrides: Partial<AdminMenuDto> = {}): AdminMenuDto => ({
  id: 'menu-users',
  key: 'users',
  name: '用户管理',
  path: '/admin/users',
  type: '菜单',
  sort: 1,
  status: '正常',
  parent_id: null,
  ...overrides,
});

describe('adminMenus store contract (UI-20261224-05)', () => {
  it('exposes a shared reactive menus store for layout and menus page', () => {
    const adminMenus = readFileSync(new URL('../adminMenus.ts', import.meta.url), 'utf8');
    expect(adminMenus).toContain('/api/v1/admin/menus');
    expect(adminMenus).toContain('useSyncExternalStore');
    expect(adminMenus).toContain('refreshAdminMenus');
  });

  it('ignores an older in-flight refresh that resolves after a newer one', async () => {
    vi.stubGlobal('window', { location: { origin: 'http://localhost:8080' } });
    const resolvers: Array<(r: Response) => void> = [];
    const fetchMock = vi
      .fn()
      .mockImplementation(() => new Promise<Response>((resolve) => resolvers.push(resolve)));
    vi.stubGlobal('fetch', fetchMock);
    const menu = (id: string): AdminMenuDto => ({
      id,
      key: 'users',
      name: id,
      path: '/admin/users',
      type: '菜单',
      sort: 1,
      status: '正常',
      parent_id: null,
    });

    const first = refreshAdminMenus();
    const second = refreshAdminMenus();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // 较新的请求先返回，较旧的请求后返回：旧结果必须被丢弃，不能覆盖新数据。
    resolvers[1](Response.json({ status: true, menus: [menu('newer')] }));
    await second;
    resolvers[0](Response.json({ status: true, menus: [menu('older')] }));
    await first;

    expect(getAdminMenusSnapshot().map((m) => m.id)).toEqual(['newer']);
  });

  it('sorts menus ascending by sort', () => {
    const sorted = sortMenus([
      seed({ id: 'b', sort: 3 }),
      seed({ id: 'a', sort: 1 }),
      seed({ id: 'c', sort: 2 }),
    ]);
    expect(sorted.map((m) => m.id)).toEqual(['a', 'c', 'b']);
    // does not mutate the input array
    expect(sorted).not.toBe([seed()]);
  });

  it('maps builtin keys and custom admin paths to manager sections', () => {
    expect(resolveMenuSection(seed({ key: 'menus', path: '/admin/menus' }))).toBe('menus');
    expect(resolveMenuSection(seed({ key: 'custom-1', path: '/admin/users' }))).toBe('users');
    expect(resolveMenuSection(seed({ key: 'custom-2', path: '/admin/settings?tab=smtp' }))).toBe(
      'settings',
    );
    expect(resolveMenuSection(seed({ key: 'custom-3', path: '/somewhere/else' }))).toBeNull();
  });

  it('derives sidebar navigation from backend menus only', () => {
    const nav = deriveNavMenus([
      seed({ id: 'm1', key: 'users', name: '用户管理', path: '/admin/users', sort: 1 }),
      seed({ id: 'm2', key: 'scheduled', name: '会议预定', path: '/admin/scheduled', sort: 2 }),
      seed({ id: 'm3', key: 'perms', name: '权限管理', path: '/admin/permissions', sort: 3 }),
      seed({ id: 'm4', key: 'menus', name: '菜单管理', path: '/admin/menus', sort: 4 }),
      seed({ id: 'm5', key: 'history', name: '会议历史', path: '/admin/history', sort: 5 }),
      seed({ id: 'm6', key: 'settings', name: '系统管理', path: '/admin/settings', sort: 6 }),
      seed({ id: 'm7', key: 'off', name: '停用项', path: '/admin/users', sort: 7, status: '停用' }),
      seed({ id: 'm8', key: 'btn', name: '按钮项', path: '/admin/users', sort: 8, type: '按钮' }),
      seed({ id: 'm9', key: 'unknown', name: '未知路由', path: '/nowhere', sort: 9 }),
    ]);
    expect(nav.map((n) => n.name)).toEqual([
      '用户管理',
      '会议预定',
      '权限管理',
      '菜单管理',
      '会议历史',
      '系统管理',
    ]);
    expect(nav.map((n) => n.section)).toEqual([
      'users',
      'scheduled',
      'permissions',
      'menus',
      'history',
      'settings',
    ]);
  });
});

describe('AdminMenusPage backend contract (UI-20261224-05)', () => {
  it('no longer reads or writes the localStorage menu source', () => {
    expect(menusPage).not.toContain('loadMenus');
    expect(menusPage).not.toContain('saveMenus');
    expect(menusPage).not.toContain('DEFAULT_MENUS');
    expect(menusPage).not.toContain('pnm.admin-menus.v1');
  });

  it('persists edits via PATCH and creates via POST, then refreshes the shared store', () => {
    expect(menusPage).toContain('patchAdminMenu');
    expect(menusPage).toContain('createAdminMenu');
    expect(menusPage).toContain('await refreshAdminMenus()');
  });

  it('keeps the dialog contract: menu-sort field, status select and core-menu guard', () => {
    expect(menusPage).toContain('id="menu-sort"');
    expect(menusPage).toContain('<SelectItem value="正常">正常</SelectItem>');
    expect(menusPage).toContain('<SelectItem value="停用">停用</SelectItem>');
    expect(menusPage).toContain("'menus'");
    expect(menusPage).toContain('菜单管理为系统核心入口，不可停用');
    expect(menusPage).toContain('disabled={isCoreMenu}');
  });

  it('keeps table headers and filter controls from the design ledger', () => {
    expect(menusPage).toContain('菜单名称');
    expect(menusPage).toContain('路由地址');
    expect(menusPage).toContain('菜单状态');
    expect(menusPage).toContain('菜单列表显示方式');
  });
});

describe('admin manager triggers the initial menus load', () => {
  it('fetches menus once admin access is authorized and clears the legacy cache key', () => {
    expect(managerPage).toContain('refreshAdminMenus');
    expect(managerPage).toContain('clearLegacyMenus');
    const adminMenus = readFileSync(new URL('../adminMenus.ts', import.meta.url), 'utf8');
    expect(adminMenus).toContain('removeItem(LEGACY_MENUS_STORAGE_KEY)');
    expect(adminMenus).toContain("'pnm.admin-menus.v1'");
  });
});

describe('adminConfig keeps only permission helpers', () => {
  it('drops the localStorage menu mock while keeping permissions intact', () => {
    expect(adminConfig).not.toContain('loadMenus');
    expect(adminConfig).not.toContain('saveMenus');
    expect(adminConfig).not.toContain('DEFAULT_MENUS');
    expect(adminConfig).toContain('loadPermissions');
    expect(adminConfig).toContain('createLocalId');
  });
});
