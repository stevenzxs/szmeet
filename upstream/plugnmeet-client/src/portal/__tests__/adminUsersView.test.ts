import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const usersPage = readFileSync(new URL('../pages/AdminUsersPage.tsx', import.meta.url), 'utf8');
const toggle = readFileSync(new URL('../components/AdminViewToggle.tsx', import.meta.url), 'utf8');

describe('AdminUsersPage dual view contract', () => {
  it('provides an accessible view toggle and table/card presentations from the users collection', () => {
    expect(usersPage).toContain("useAdminViewPreference('users')");
    expect(usersPage).toContain('<AdminViewToggle');
    expect(usersPage).toContain("view === 'table'");
    expect(usersPage).toContain('users.map');
    expect(usersPage).toContain('overflow-x-auto');
    expect(usersPage).toContain('管理员 · 系统管理');
    expect(usersPage).toContain('侧栏与后台框架保持稳定');
    expect(toggle).toContain('aria-pressed={value === view}');
    expect(toggle).toContain("view === 'table' ? '表格' : '卡片'");
  });

  it('retains existing user management operations in both presentations', () => {
    for (const operation of ['setShowCreate(true)', 'setConfirmTarget(u)', 'setResetTarget(u)']) {
      expect(usersPage).toContain(operation);
    }
  });
});
