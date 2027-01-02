import { describe, expect, it } from 'vitest';
import { createAdminSessionValue, hasPermission } from '../adminSession';
import type { AdminMenuDto } from '../adminMenus';

const menu = (overrides: Partial<AdminMenuDto> & Pick<AdminMenuDto, 'key' | 'path' | 'sort'>): AdminMenuDto => ({
  id: `id-${overrides.key}`,
  name: overrides.key,
  type: '菜单',
  status: '正常',
  parent_id: null,
  ...overrides,
});

const menus: AdminMenuDto[] = [
  menu({ key: 'users', name: '用户管理', path: '/admin/users', sort: 1 }),
  menu({ key: 'scheduled', name: '会议预定', path: '/admin/scheduled', sort: 3 }),
  menu({ key: 'settings', name: '系统管理', path: '/admin/settings', sort: 2, status: '停用' }),
];

describe('admin session authorization', () => {
  it('gives built-in admin all permissions/menus regardless of response lists', () => {
    const session = createAdminSessionValue({
      user: { id: 1, username: 'admin', email: '', role: 'admin' },
      menus: [],
      permissions: [],
    });
    expect(session.can('settings:update')).toBe(true);
    expect(session.hasMenu('settings')).toBe(true);
  });

  it('limits custom roles to their exact permission codes and authorized enabled sections', () => {
    const session = createAdminSessionValue({
      user: { id: 2, username: 'ops', email: '', role: 'role_12' },
      menus,
      permissions: ['users:read', 'scheduled:read'],
    });
    expect(session.can('users:read')).toBe(true);
    expect(session.can('users:update')).toBe(false);
    expect(session.hasMenu('users')).toBe(true);
    expect(session.hasMenu('scheduled')).toBe(true);
    expect(session.hasMenu('settings')).toBe(false);
    expect(hasPermission(session.permissions, 'scheduled:read')).toBe(true);
  });

  it('gives a role with no menus or permissions no access at all', () => {
    const session = createAdminSessionValue({
      user: { id: 3, username: 'user', email: '', role: 'user' },
      menus: [
        menu({
          key: 'users',
          name: '用户管理',
          path: '/admin/users',
          sort: 1,
          type: '按钮',
        }),
      ],
      permissions: [],
    });
    expect(session.can('users:read')).toBe(false);
    expect(session.hasMenu('users')).toBe(false);
  });
});
