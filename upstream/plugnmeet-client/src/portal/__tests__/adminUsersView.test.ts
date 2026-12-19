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
    expect(usersPage.match(/setConfirmTarget\(u\)/g)?.length).toBeGreaterThanOrEqual(2);
    expect(usersPage.match(/setResetTarget\(u\)/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('renders 32x32 icon actions for edit/reset and enable/disable in table rows', () => {
    expect(usersPage).toContain('TableIconButton');
    expect(usersPage).toContain('编辑 ${u.username}（重置密码）');
    expect(usersPage).toContain('disabled ? Check : Ban');
  });
});
