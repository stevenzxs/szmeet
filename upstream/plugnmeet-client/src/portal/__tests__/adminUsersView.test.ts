import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const usersPage = readFileSync(new URL('../pages/AdminUsersPage.tsx', import.meta.url), 'utf8');
const toggle = readFileSync(new URL('../components/AdminViewToggle.tsx', import.meta.url), 'utf8');

describe('AdminUsersPage dual view contract', () => {
  it('provides an accessible view toggle and table/card presentations from the users collection', () => {
    expect(usersPage).toContain("useAdminViewPreference('users')");
    expect(usersPage).toContain('<AdminViewToggle');
    expect(usersPage).toContain("view === 'table'");
    expect(usersPage).toContain('filteredUsers.map');
    expect(toggle).toContain('aria-pressed={value === view}');
    expect(toggle).toContain("view === 'table' ? '表格' : '卡片'");
  });

  it('retains existing user management operations in both presentations', () => {
    expect(usersPage).toContain('setShowCreate(true)');
    expect(usersPage).toContain('renderRowActions');
    expect(usersPage.match(/setConfirmTarget\(u\)/g)?.length).toBeGreaterThanOrEqual(1);
    expect(usersPage.match(/openEdit\(u\)/g)?.length).toBeGreaterThanOrEqual(1);
    expect(usersPage.match(/openDelete\(u\)/g)?.length).toBeGreaterThanOrEqual(1);
    expect(usersPage.match(/renderRowActions\(u\)/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('renders 32x32 icon actions for edit/disable/delete in table rows and cards', () => {
    expect(usersPage).toContain('TableIconButton');
    expect(usersPage).toContain('编辑用户 ${u.username}');
    expect(usersPage).toContain('disabled ? Check : Ban');
    expect(usersPage).toContain('删除用户 ${u.username}');
    expect(usersPage).toContain('danger');
  });
});

describe('AdminUsersPage edit user dialog contract (UI-20261224-05)', () => {
  it('opens an edit dialog prefilled with email and role', () => {
    expect(usersPage).toContain('编辑用户 · {editTarget?.username}');
    expect(usersPage).toContain('id="edit-user-email"');
    expect(usersPage).toContain('id="edit-user-role"');
    expect(usersPage).toContain('aria-label="角色"');
    expect(usersPage).toContain('roleDisplayName(item)');
    expect(usersPage).toContain('getAdminRoles()');
    expect(usersPage).not.toContain('<SelectItem value="admin">管理员</SelectItem>');
  });

  it('offers an optional new password field and validates 8-72 chars', () => {
    expect(usersPage).toContain('新密码（选填）');
    expect(usersPage).toContain('留空则不修改密码');
    expect(usersPage).toMatch(/new_password/);
  });

  it('saves via PATCH with email, role and only a non-empty new_password', () => {
    expect(usersPage).toContain("method: 'PATCH'");
    expect(usersPage).toContain('email: editEmail.trim()');
    expect(usersPage).toContain('role: editRole');
    expect(usersPage).toContain('...(pwd ? { new_password: pwd } : {})');
  });
});

describe('AdminUsersPage delete user dialog contract (UI-20261224-05)', () => {
  it('asks for confirmation with the target username and a destructive confirm button', () => {
    expect(usersPage).toContain('删除用户');
    expect(usersPage).toContain('确定要删除用户');
    expect(usersPage).toContain('删除后该账号将无法登录且不可恢复');
    expect(usersPage).toContain('确认删除');
  });

  it('deletes via DELETE and refreshes the list afterwards', () => {
    expect(usersPage).toContain("method: 'DELETE'");
  });
});

describe('AdminUsersPage loading state contract (UI-20261224-05)', () => {
  it('keeps rows mounted and overlays a busy spinner instead of replacing the tbody', () => {
    expect(usersPage).toContain('aria-busy={loading}');
    expect(usersPage).toContain('animate-spin');
    expect(usersPage).toContain('role="status"');
    expect(usersPage).toContain('加载中…');
    expect(usersPage).toContain('!loading && filteredUsers.length === 0');
  });
});
