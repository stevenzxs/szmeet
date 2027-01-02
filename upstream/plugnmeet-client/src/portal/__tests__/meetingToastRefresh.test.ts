import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const scheduledPage = readFileSync(
  new URL('../pages/AdminScheduledPage.tsx', import.meta.url),
  'utf8',
);
const historyPage = readFileSync(new URL('../pages/AdminHistoryPage.tsx', import.meta.url), 'utf8');

describe('admin scheduled page 进入会议新开窗口 (UI-20261224-06)', () => {
  it('opens the meeting room in a new window and never navigates the manager page', () => {
    expect(scheduledPage).toContain('/api/v1/meetings/join');
    expect(scheduledPage).toContain('window.open(');
    expect(scheduledPage).toContain(
      '`${window.location.origin}/?access_token=${encodeURIComponent(res.token)}${notesQuery}`',
    );
    expect(scheduledPage).toContain("'_blank'");
    expect(scheduledPage).toContain("'noopener,noreferrer'");
    expect(scheduledPage).not.toContain('window.location.href');
  });

  it('shares the new-window enter flow between the main button and the dropdown menu item', () => {
    expect(scheduledPage).toContain('onClick={() => enter(m)}');
    expect(scheduledPage).toContain('进入会议');
    expect(scheduledPage).toContain(`${'${m.title}'} 更多操作`);
  });
});

describe('admin scheduled page Message 浮层 (UI-20261224-06)', () => {
  it('drops the inline notice block and toasts copy feedback with the 已复制 keyword', () => {
    expect(scheduledPage).not.toContain('const [notice, setNotice]');
    expect(scheduledPage).not.toContain('{notice &&');
    expect(scheduledPage).toContain('showToast(`会议“${m.title}”链接已复制`)');
  });

  it('keeps the cancel dialog wording unchanged for the regression tests', () => {
    expect(scheduledPage).toContain('删除会议预定');
    expect(scheduledPage).toContain('确认删除');
    expect(scheduledPage).toContain('取消');
  });
});

describe('admin history page Message 浮层 (UI-20261224-06)', () => {
  it('drops the inline notice block entirely', () => {
    expect(historyPage).not.toContain('const [notice, setNotice]');
    expect(historyPage).not.toContain('{notice &&');
  });

  it('toasts export feedback with the 已导出 keyword', () => {
    expect(historyPage).toContain('showToast(`已导出 ${filtered.length} 条会议历史记录`)');
  });

  it('toasts minutes status feedback while still opening the minutes dialog', () => {
    expect(historyPage).toContain('showToast(');
    expect(historyPage).toContain('纪要已生成，可在会议室“会议纪要”面板查看');
    expect(historyPage).toContain('暂无 AI 纪要');
    expect(historyPage).toContain('setMinutesTarget(it)');
  });
});
