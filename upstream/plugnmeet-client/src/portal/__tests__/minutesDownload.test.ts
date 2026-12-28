// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({
  apiRequest: vi.fn(),
}));

import { apiRequest } from '../api';
import { downloadMeetingMinutes, triggerMinutesDownload } from '../minutesDownload';

describe('minutes download helper (TC-MI-014)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('triggerMinutesDownload writes a text/markdown blob and clicks a download link', () => {
    let exported: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      exported = obj as Blob;
      return 'blob:minutes';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const origCreate = document.createElement.bind(document);
    let anchor: HTMLAnchorElement | null = null;
    vi.spyOn(document, 'createElement').mockImplementation((tag: string, ...rest) => {
      const el = origCreate(tag, ...rest);
      if (tag === 'a') anchor = el as HTMLAnchorElement;
      return el;
    });

    triggerMinutesDownload('# 会议纪要\n\n正文', 'meeting-minutes-abc.md');

    expect(exported).toBeDefined();
    expect(exported!.type).toBe('text/markdown;charset=utf-8');
    expect(clickSpy).toHaveBeenCalledOnce();
    expect(anchor).not.toBeNull();
    expect(anchor!.download).toBe('meeting-minutes-abc.md');
  });

  it('downloadMeetingMinutes requests the product endpoint and downloads the returned content', async () => {
    const api = vi.mocked(apiRequest);
    api.mockResolvedValue({
      status: true,
      room_id: '123',
      title: 't',
      filename: 'meeting-minutes-123.md',
      content: '# 会议纪要\n\n## 小结',
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const origCreate = document.createElement.bind(document);
    let anchor: HTMLAnchorElement | null = null;
    vi.spyOn(document, 'createElement').mockImplementation((tag: string, ...rest) => {
      const el = origCreate(tag, ...rest);
      if (tag === 'a') anchor = el as HTMLAnchorElement;
      return el;
    });

    await downloadMeetingMinutes('123');

    expect(api).toHaveBeenCalledWith('/api/v1/meetings/123/minutes-download', { auth: true });
    expect(clickSpy).toHaveBeenCalledOnce();
    expect(anchor!.download).toBe('meeting-minutes-123.md');
  });

  it('falls back to meeting-minutes-<roomId>.md when the backend omits filename', async () => {
    const api = vi.mocked(apiRequest);
    api.mockResolvedValue({ status: true, room_id: '456', content: '# 会议纪要' });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const origCreate = document.createElement.bind(document);
    let anchor: HTMLAnchorElement | null = null;
    vi.spyOn(document, 'createElement').mockImplementation((tag: string, ...rest) => {
      const el = origCreate(tag, ...rest);
      if (tag === 'a') anchor = el as HTMLAnchorElement;
      return el;
    });

    await downloadMeetingMinutes('456');

    expect(clickSpy).toHaveBeenCalledOnce();
    expect(anchor!.download).toBe('meeting-minutes-456.md');
  });

  it('downloads the exact backend Markdown and filename without rewriting content', async () => {
    const content =
      '# 会议纪要\n\n## 小结 (10:00:00–10:00:10)\n\n已确认验收范围。\n\n## 完整转写（UTC）\n\n[10:00:05] 小王: 大家好！\n';
    const api = vi.mocked(apiRequest);
    api.mockResolvedValue({
      status: true,
      room_id: '123',
      title: '产品周会',
      filename: '产品周会-会议纪要.md',
      content,
    });
    let exported: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      exported = obj as Blob;
      return 'blob:x';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const origCreate = document.createElement.bind(document);
    let anchor: HTMLAnchorElement | null = null;
    vi.spyOn(document, 'createElement').mockImplementation((tag: string, ...rest) => {
      const el = origCreate(tag, ...rest);
      if (tag === 'a') anchor = el as HTMLAnchorElement;
      return el;
    });

    await downloadMeetingMinutes('123');

    expect(clickSpy).toHaveBeenCalledOnce();
    expect(anchor!.download).toBe('产品周会-会议纪要.md');
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(exported!);
    });
    expect(text).toBe(content);
    expect(text.startsWith('# 会议纪要\n')).toBe(true);
    expect(text).not.toContain('# 会议转写内容整理');
  });

  it('rejects when the backend returns no content', async () => {
    const api = vi.mocked(apiRequest);
    api.mockResolvedValue({ status: true, content: '' });
    await expect(downloadMeetingMinutes('123')).rejects.toThrow('会议纪要内容为空');
  });
});
