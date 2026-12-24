import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const historyPage = readFileSync(new URL('../pages/AdminHistoryPage.tsx', import.meta.url), 'utf8');

describe('AdminHistoryPage dual view contract', () => {
  it('renders table and card views using filtered items', () => {
    expect(historyPage).toContain("useAdminViewPreference('history')");
    expect(historyPage).toContain('<AdminViewToggle');
    expect(historyPage).toContain("view === 'table'");
    expect(historyPage).toContain('filtered.map');
  });

  it('preserves summary dialog and recording eligibility in both view branches', () => {
    // UI-20261224-06：导出与纪要两处反馈从内联 setNotice 改为统一 Message 浮层 showToast。
    expect(historyPage.match(/showToast\(/g)?.length).toBeGreaterThanOrEqual(2);
    expect(historyPage).not.toContain('setNotice');
    expect(historyPage.match(/canDownloadRecording\(it\)/g)?.length).toBeGreaterThanOrEqual(2);
    expect(historyPage).toContain('MinutesDetailDialog');
  });

  it('provides CSV export and 32x32 download / minutes icon buttons', () => {
    expect(historyPage).toContain('导出记录');
    expect(historyPage).toContain('label="下载会议录制"');
    expect(historyPage).toContain('TableIconButton');
  });
});
