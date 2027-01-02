import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const adminLayout = readFileSync(new URL('../components/AdminLayout.tsx', import.meta.url), 'utf8');
const portalUi = readFileSync(new URL('../ui.tsx', import.meta.url), 'utf8');
const tableIconButton = readFileSync(
  new URL('../components/admin/TableIconButton.tsx', import.meta.url),
  'utf8',
);
const loginPage = readFileSync(new URL('../pages/LoginPage.tsx', import.meta.url), 'utf8');
const registerPage = readFileSync(new URL('../pages/RegisterPage.tsx', import.meta.url), 'utf8');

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

  it('renders sidebar nav from authorized navItems with skeleton and no-menu empty state', () => {
    expect(adminLayout).toContain('navItems');
    expect(adminLayout).toContain('navLoading');
    expect(adminLayout).toContain('aria-label="管理后台菜单"');
    expect(adminLayout).toContain('aria-current=');
    expect(adminLayout).toContain('管理后台菜单');
    expect(adminLayout).toContain('暂无可访问的管理菜单');
    expect(adminLayout).toContain('请联系管理员为您的角色分配菜单权限。');
    expect(adminLayout).not.toContain('useAdminMenus');
  });

  it('persists theme changes from the admin sidebar toggles (UI-20261224-05)', () => {
    expect(adminLayout.match(/<ThemeToggle iconOnly=\{false\} syncServerTheme/g)).toHaveLength(2);
  });

  it('pairs the shared horizontal theme label with its matching decorative Tabler icon', () => {
    expect(portalUi).toContain('Moon');
    expect(portalUi).toContain('Sun');
    expect(portalUi).toContain("dark ? '浅色' : '深色'");
    expect(portalUi).toContain("dark ? '切换为浅色主题' : '切换为深色主题'");
  });

  it('preserves the icon-only theme switches on login and registration', () => {
    expect(loginPage).toContain('<ThemeToggle iconOnly />');
    expect(registerPage).toContain('<ThemeToggle iconOnly />');
  });

  it('lets the admin shell persist theme to the backend without affecting the home rail', () => {
    expect(portalUi).toContain('syncServerTheme');
    expect(portalUi).toContain('updateTheme');
  });

  it('styles the shared theme toggle as an unbordered single-line text button', () => {
    const themeToggle =
      portalUi.match(/export const ThemeToggle[\s\S]*?className=\{cn\(([\s\S]*?)\)\}/)?.[1] ?? '';
    expect(themeToggle).toContain('inline-flex h-10');
    expect(themeToggle).toContain('sidebarIconLabelClass');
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
