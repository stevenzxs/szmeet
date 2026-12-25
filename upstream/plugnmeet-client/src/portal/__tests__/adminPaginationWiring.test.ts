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

describe('AdminScheduledPage backend pagination wiring (PM-frontend)', () => {
  it('requests paged results with keyword/status filters applied server-side', () => {
    expect(scheduledPage).toContain('`/api/v1/admin/meetings/scheduled?${params.toString()}`');
    expect(scheduledPage).toContain("page_size: '10'");
    expect(scheduledPage).toContain("params.set('keyword'");
    expect(scheduledPage).toContain("params.set('status'");
    expect(scheduledPage).toContain('setTotal(');
  });

  it('drives AdminPagination from page/total state and resets to page 1 on search/reset', () => {
    expect(scheduledPage).toContain('total={total} page={page}');
    expect(scheduledPage).toContain('onPageChange={setPage}');
    expect(scheduledPage.match(/setPage\(1\)/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe('AdminHistoryPage backend pagination wiring (PM-frontend)', () => {
  it('requests paged results with keyword/recording filters applied server-side', () => {
    expect(historyPage).toContain('`/api/v1/admin/meetings/history?${params.toString()}`');
    expect(historyPage).toContain("page_size: '10'");
    expect(historyPage).toContain("params.set('keyword'");
    expect(historyPage).toContain("params.set('recording'");
    expect(historyPage).toContain('setTotal(');
  });

  it('drives AdminPagination from page/total state and resets to page 1 on search/reset', () => {
    expect(historyPage).toContain('total={total} page={page}');
    expect(historyPage).toContain('onPageChange={setPage}');
    expect(historyPage.match(/setPage\(1\)/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe('AdminUsersPage email filter moves server-side (PM-frontend)', () => {
  it('sends the applied email filter to the backend instead of re-filtering the current page locally', () => {
    expect(usersPage).toContain("params.set('email', applied.email.trim())");
    expect(usersPage).toContain('const filteredUsers = users;');
  });
});

describe('AdminMenusPage / AdminPermissionsPage client paging (PM-frontend)', () => {
  it('slices the filtered collection to the current page and pages both view branches', () => {
    for (const [name, src] of [
      ['menus', menusPage],
      ['permissions', permissionsPage],
    ] as const) {
      expect(src, name).toContain('filtered.slice(');
      expect(src, name).toContain('paged.map');
      expect(src, name).toContain('clampPage(page, filtered.length, pageSize)');
      expect(src, name).toContain('onPageChange={setPage}');
      expect(src.match(/setPage\(1\)/g)?.length, name).toBeGreaterThanOrEqual(2);
    }
  });
});
