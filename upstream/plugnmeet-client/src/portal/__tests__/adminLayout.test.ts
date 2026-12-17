import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const adminLayout = readFileSync(new URL('../components/AdminLayout.tsx', import.meta.url), 'utf8');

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
});
