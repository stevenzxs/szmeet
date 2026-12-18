import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const adminLayout = readFileSync(new URL('../components/AdminLayout.tsx', import.meta.url), 'utf8');
const portalUi = readFileSync(new URL('../ui.tsx', import.meta.url), 'utf8');

describe('AdminLayout responsive shell contract', () => {
  it('pins desktop frame sizes and keeps responsive navigation controls', () => {
    expect(adminLayout).toContain('md:w-[220px]');
    expect(adminLayout).toContain('md:p-9');
    expect(adminLayout).toContain('text-[28px]');
    expect(adminLayout).toContain('data-admin-sidebar');
    expect(adminLayout).toContain('h-dvh flex-col overflow-hidden');
    expect(adminLayout).toContain('md:h-full md:w-[220px]');
    expect(adminLayout).toContain('min-h-0 min-w-0 flex-1 overflow-y-auto');
    expect(adminLayout).toContain('onSectionChange');
    expect(adminLayout).toContain('ThemeToggle');
    expect(adminLayout).toContain('退出登录');
  });

  it('pairs each manager section label with its matching decorative Tabler icon', () => {
    expect(adminLayout).toContain("{ key: 'users', label: '用户管理', icon: Users }");
    expect(adminLayout).toContain("{ key: 'scheduled', label: '会议预定', icon: CalendarEvent }");
    expect(adminLayout).toContain("{ key: 'history', label: '会议历史', icon: History }");
    expect(adminLayout).toContain('aria-hidden="true"');
    expect(adminLayout).toContain('width={18} height={18}');
  });

  it('pairs the shared theme label with its matching decorative Tabler icon', () => {
    expect(portalUi).toContain("import { Moon, Sun } from '@ricons/tabler'");
    expect(portalUi).toContain('{dark ? <Sun width={18} height={18} aria-hidden="true" /> : <Moon width={18} height={18} aria-hidden="true" />}');
    expect(portalUi).toContain('{dark ? \'浅色\' : \'深色\'}');
  });

  it('styles the shared theme toggle as an unbordered text button', () => {
    const themeToggle = portalUi.match(/export const ThemeToggle[\s\S]*?className="([^"]+)"/)?.[1];

    expect(themeToggle).toContain('inline-flex h-10 items-center gap-2');
    expect(themeToggle).toContain('hover:bg-slate-50');
    expect(themeToggle).not.toMatch(/(?:^|\s)(?:border(?:-[^\s]*)?|bg-white|shadow(?:-[^\s]*)?)(?=\s|$)/);
  });

  it('shows a decorative logout icon before the manager logout label', () => {
    expect(adminLayout).toContain("import { CalendarEvent, History, Logout, Users } from '@ricons/tabler'");
    expect(adminLayout).toContain('<Logout width={18} height={18} aria-hidden="true" />');
    expect(adminLayout).toContain('inline-flex h-10 items-center gap-2');
  });
});
