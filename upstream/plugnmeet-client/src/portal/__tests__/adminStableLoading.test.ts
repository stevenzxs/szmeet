import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const scheduledPage = readFileSync(
  new URL('../pages/AdminScheduledPage.tsx', import.meta.url),
  'utf8',
);
const historyPage = readFileSync(new URL('../pages/AdminHistoryPage.tsx', import.meta.url), 'utf8');
const usersPage = readFileSync(new URL('../pages/AdminUsersPage.tsx', import.meta.url), 'utf8');
const menusPage = readFileSync(new URL('../pages/AdminMenusPage.tsx', import.meta.url), 'utf8');
const permissionsPage = readFileSync(
  new URL('../pages/AdminPermissionsPage.tsx', import.meta.url),
  'utf8',
);

describe('admin list stable loading contract (TC-AM-009)', () => {
  it('keeps rows mounted with aria-busy + LoadingOverlay instead of a whole-card 加载中 swap (scheduled)', () => {
    expect(scheduledPage).toContain('aria-busy={loading}');
    expect(scheduledPage).toContain('LoadingOverlay');
    expect(scheduledPage).toContain('{loading && <LoadingOverlay />}');
    // 旧整块替换「加载中…」单行被移除，改为保留列表 + 遮罩。
    expect(scheduledPage).toContain('!loading && filtered.length === 0');
    expect(scheduledPage).not.toMatch(/loading \? \(\s*<p[^>]*>\s*加载中/s);
  });

  it('keeps rows mounted with aria-busy + LoadingOverlay in both views (history)', () => {
    expect(historyPage).toContain('aria-busy={loading}');
    expect(historyPage).toContain('LoadingOverlay');
    expect(historyPage).toContain('{loading && <LoadingOverlay />}');
    expect(historyPage).toContain('!loading && filtered.length === 0');
    expect(historyPage).not.toMatch(/loading \? \(\s*<TableRow>/s);
  });

  it('users page keeps its relative container + LoadingOverlay overlay', () => {
    expect(usersPage).toContain('className="relative" aria-busy={loading}');
    expect(usersPage).toContain('LoadingOverlay');
  });

  it('menus and permissions stay local-filter without a network loading swap', () => {
    // 权限/菜单为本地全量数据，本地过滤同步更新，不闪 loading。
    expect(menusPage).not.toContain('loading ? (');
    expect(permissionsPage).not.toContain('loading ? (');
  });
});
