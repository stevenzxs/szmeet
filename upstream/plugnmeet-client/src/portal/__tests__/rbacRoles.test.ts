import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSION_CODES,
  PERMISSION_CATALOG,
  normalizeRole,
  permissionCatalogCodes,
  roleDisplayName,
} from '../adminRoles';

describe('admin RBAC permission catalog', () => {
  it('contains the 6 groups and 18 permission codes in the specified order', () => {
    expect(PERMISSION_CATALOG.map((group) => group.group)).toEqual([
      '用户管理',
      '会议预定',
      '会议历史',
      '权限管理',
      '菜单管理',
      '系统管理',
    ]);
    expect(PERMISSION_CATALOG.map((group) => group.items.length)).toEqual([4, 2, 2, 4, 4, 2]);
    expect(ALL_PERMISSION_CODES).toHaveLength(18);
    expect(ALL_PERMISSION_CODES).toEqual(permissionCatalogCodes());
    expect(ALL_PERMISSION_CODES).toEqual(
      expect.arrayContaining([
        'users:create',
        'users:update',
        'users:reset-password',
        'scheduled:cancel',
        'history:recording-download',
        'roles:create',
        'roles:update',
        'roles:delete',
        'menus:create',
        'menus:update',
        'menus:delete',
        'settings:read',
        'settings:update',
      ]),
    );
  });

  it('normalizes role payloads and renders 角色名称（code） labels', () => {
    const role = normalizeRole({
      ID: 'r1',
      Code: 'role_12',
      Name: '运营',
      Description: '运营人员',
      is_builtin: false,
      status: '停用',
      user_count: 3,
      menu_keys: ['users', 'settings', 7],
      permission_codes: ['users:read'],
    });
    expect(role).toEqual({
      id: 'r1',
      code: 'role_12',
      name: '运营',
      description: '运营人员',
      isBuiltin: false,
      status: 'disabled',
      userCount: 3,
      menuKeys: ['users', 'settings'],
      permissionCodes: ['users:read'],
    });
    expect(roleDisplayName(role)).toBe('运营（role_12）');
    expect(roleDisplayName({ name: '', code: 'user' })).toBe('user');
  });
});
