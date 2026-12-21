import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const adminLayout = readFileSync(new URL('../components/AdminLayout.tsx', import.meta.url), 'utf8');
const portalUi = readFileSync(new URL('../ui.tsx', import.meta.url), 'utf8');
const tableIconButton = readFileSync(
  new URL('../components/admin/TableIconButton.tsx', import.meta.url),
  'utf8',
);

describe('AdminLayout responsive shell contract', () => {
  it('pins the 160px desktop sidebar and keeps responsive navigation controls', () => {
    expect(adminLayout).toContain('md:w-[160px]');
    expect(adminLayout).toContain('data-admin-sidebar');
    expect(adminLayout).toContain('h-dvh flex-col overflow-hidden');
    expect(adminLayout).toContain('md:h-full md:w-[160px]');
    expect(adminLayout).toContain('min-h-0 min-w-0 flex-1 overflow-y-auto');
    expect(adminLayout).not.toContain('系统管理 /');
    expect(adminLayout).toContain('onSectionChange');
    expect(adminLayout).toContain('ThemeToggle');
    expect(adminLayout).toContain('退出登录');
  });

  it('pairs all five manager sections with their decorative Tabler icons', () => {
    expect(adminLayout).toContain("{ key: 'users', label: '用户管理', icon: Users }");
    expect(adminLayout).toContain("{ key: 'scheduled', label: '会议预定', icon: CalendarEvent }");
    expect(adminLayout).toContain("{ key: 'permissions', label: '权限管理', icon: ShieldCheck }");
    expect(adminLayout).toContain("{ key: 'menus', label: '菜单管理', icon: LayoutSidebar }");
    expect(adminLayout).toContain("{ key: 'history', label: '会议历史', icon: History }");
    expect(adminLayout).toContain('aria-hidden="true"');
    expect(adminLayout).toContain('width={17} height={17}');
  });

  it('pairs the shared horizontal theme label with its matching decorative Tabler icon', () => {
    expect(portalUi).toContain('Moon');
    expect(portalUi).toContain('Sun');
    expect(portalUi).toContain("dark ? '浅色' : '深色'");
    expect(portalUi).toContain("dark ? '切换为浅色主题' : '切换为深色主题'");
  });

  it('styles the shared theme toggle as an unbordered single-line text button', () => {
    const themeToggle =
      portalUi.match(/export const ThemeToggle[\s\S]*?className=\{cn\(([\s\S]*?)\)\}/)?.[1] ?? '';
    expect(themeToggle).toContain('inline-flex h-10');
    expect(themeToggle).toContain('whitespace-nowrap');
    expect(themeToggle).toContain('hover:bg-suite-subtle');
    expect(themeToggle).not.toMatch(/(?:^|\s)(?:border(?:-[^\s]*)?|shadow(?:-[^\s]*)?)(?=\s|$)/);
  });

  it('shows a decorative logout icon before the manager logout label', () => {
    expect(adminLayout).toContain('Logout');
    expect(adminLayout).toContain('aria-label="退出登录"');
    expect(adminLayout).toContain('登出');
  });

  it('uses 32x32 soft icon buttons for table row actions', () => {
    expect(tableIconButton).toContain('size="iconAction"');
    expect(tableIconButton).toContain('h-8 w-8 rounded-[7px]');
  });
});
