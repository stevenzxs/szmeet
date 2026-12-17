import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const historyPage = readFileSync(new URL('../pages/AdminHistoryPage.tsx', import.meta.url), 'utf8');

describe('AdminHistoryPage dual view contract', () => {
  it('renders table and card views using filtered items with local table overflow', () => {
    expect(historyPage).toContain("useAdminViewPreference('history')");
    expect(historyPage).toContain('<AdminViewToggle');
    expect(historyPage).toContain("view === 'table'");
    expect(historyPage).toContain('filtered.map');
    expect(historyPage).toContain('overflow-x-auto');
  });

  it('preserves summary notice and recording eligibility in both view branches', () => {
    expect(historyPage.match(/setNotice\(/g)?.length).toBeGreaterThanOrEqual(2);
    expect(historyPage.match(/canDownloadRecording\(it\)/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
