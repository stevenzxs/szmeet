import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page = readFileSync(new URL('../pages/AdminPermissionsPage.tsx', import.meta.url), 'utf8');
const roles = readFileSync(new URL('../adminRoles.ts', import.meta.url), 'utf8');
const users = readFileSync(new URL('../pages/AdminUsersPage.tsx', import.meta.url), 'utf8');
const settings = readFileSync(
  new URL('../pages/AdminSystemSettingsPage.tsx', import.meta.url),
  'utf8',
);
const history = readFileSync(new URL('../pages/AdminHistoryPage.tsx', import.meta.url), 'utf8');
const scheduled = readFileSync(new URL('../pages/AdminScheduledPage.tsx', import.meta.url), 'utf8');
const menus = readFileSync(new URL('../pages/AdminMenusPage.tsx', import.meta.url), 'utf8');

describe('permissions page RBAC contract (UI-20261231-02 / 10, 29, 36, 37)', () => {
  it('renders role management by default and a read-only permission catalog tab', () => {
    expect(page).toContain('角色管理');
    expect(page).toContain('操作权限说明');
    expect(page).toContain(
      '以下为系统内置的操作权限目录，仅在角色授权时勾选；本页只读，不提供编辑或勾选。',
    );
    expect(page).toContain('PERMISSION_CATALOG');
  });

  it('implements role filters, role dialogs and exact success messages', () => {
    expect(page).toContain('请输入角色名称或 code');
    expect(page).toContain('角色已创建');
    expect(page).toContain('角色已保存');
    expect(page).toContain('角色已删除');
    expect(page).toContain('授权已保存');
    expect(page).toContain('updateAdminRole');
    expect(roles).toContain("method: 'PATCH'");
    expect(page).toContain('menuKeys');
    expect(page).toContain('permissionCodes');
    expect(page).toContain('该角色下仍有');
    expect(page).toContain('无法删除');
  });

  it('allows built-in admin/user editing and authorization while keeping the builtin badge', () => {
    expect(page).toContain('内置');
    expect(page).not.toContain('管理员始终拥有全部菜单与操作权限，不可编辑');
    expect(page).not.toContain('if (isBuiltinRole(role)) return;');
    expect(page).not.toContain('if (!authTarget || isBuiltinRole(authTarget)) return;');
    expect(page).toContain('updateAdminRole(editTarget.id');
    expect(page).toContain('updateAdminRole(authTarget.id');
    expect(page).toContain('label="配置授权"');
    expect(page).toContain('label="编辑角色"');
    expect(page).toContain('管理员角色不可停用，且需保留「查看角色」「编辑角色」权限');
    expect(page).toContain('未勾选对应菜单权限时，操作权限仅用于接口鉴权，页面入口不会显示。');
    expect(page).toContain('已选');
    expect(page).toContain('indeterminate');
    expect(page).toContain('w-[720px]');
  });
});

describe('portal button visibility by /auth/me permissions', () => {
  it('gates user, scheduled, history, menu and settings actions', () => {
    expect(users).toContain("can('users:create')");
    expect(users).toContain("can('users:update')");
    expect(users).toContain("can('users:reset-password')");
    expect(users).toContain('Key');
    expect(scheduled).toContain("can('scheduled:cancel')");
    expect(history).toContain("can('history:recording-download')");
    expect(menus).toContain("can('menus:create')");
    expect(menus).toContain("can('menus:update')");
    expect(settings).toContain("can('settings:update')");
    expect(settings).toContain("can('settings:read')");
    expect(settings).toContain('当前角色仅可查看系统设置');
  });

  it('removes the old localStorage adminConfig permission module', () => {
    expect(() => readFileSync(new URL('../adminConfig.ts', import.meta.url), 'utf8')).toThrow();
  });
});
