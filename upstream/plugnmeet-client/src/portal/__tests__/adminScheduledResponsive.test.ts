import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const scheduledPage = readFileSync(
  new URL('../pages/AdminScheduledPage.tsx', import.meta.url),
  'utf8',
);

describe('AdminScheduledPage responsive contract', () => {
  it('retains actions and wraps long meeting content within cards', () => {
    expect(scheduledPage).toContain('break-all');
    expect(scheduledPage).toContain('flex-wrap items-center gap-2');
    for (const label of ['复制链接', '进入会议', '取消', '预定新会议']) {
      expect(scheduledPage).toContain(label);
    }
  });
});
