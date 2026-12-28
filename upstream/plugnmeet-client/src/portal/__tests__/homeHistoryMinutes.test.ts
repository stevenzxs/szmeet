// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '../../components/ui/tooltip';
import HomePage from '../pages/HomePage';
import { ToastViewport } from '../toast';

const ownerRoom = '000000001';
const otherRoom = '111222444';
const minutesFixture = {
  status: true,
  room_id: ownerRoom,
  title: '合成测试会议：发布与验收',
  filename: 'meeting-minutes-000000001.md',
  content: [
    '# 会议纪要',
    '',
    '主题：合成测试会议：发布与验收',
    '时间：2026-12-28 05:36–06:01（UTC）',
    '参会：测试主持人、测试参会人',
    '',
    '## 讨论要点：',
    '- 核对发布与验收流程',
    '',
    '## ✅ 决议：',
    '- 通过合成验收',
    '',
    '## 📌 待办：',
    '【】准备发布说明｜测试主持人｜2026-12-30',
    '',
    '## ⚠️ 待跟进疑问：',
    '- 发布窗口待确认',
    '',
    '## 📅 下次会议：',
    '待定',
    '',
  ].join('\r\n'),
};
const history = [
  {
    room_id: ownerRoom,
    title: minutesFixture.title,
    has_recording: true,
    has_minutes: true,
    is_owner: true,
  },
  {
    room_id: otherRoom,
    title: '其他人会议',
    has_recording: false,
    has_minutes: true,
    is_owner: false,
  },
  {
    room_id: '111222555',
    title: '无纪要会议',
    has_recording: false,
    has_minutes: false,
    is_owner: true,
  },
].map((meeting) =>
  Object.assign(
    {
      start_time: '2026-12-28T02:00:00Z',
      end_time: '2026-12-28T03:00:00Z',
      status: 'ended',
      has_summary: meeting.has_minutes,
    },
    meeting,
  ),
);

let container: HTMLDivElement;
let root: Root;
let role: 'admin' | 'user';
let historyItems: Array<(typeof history)[number] & { minutes_status?: string }>;
let respondToDownload: (signal?: AbortSignal) => Promise<Response>;

const minutesButtons = () => [
  ...container.querySelectorAll<HTMLButtonElement>('button[aria-label="下载会议纪要"]'),
];

const mount = async (hash: string) => {
  window.history.replaceState(null, '', hash);
  await act(async () => {
    root.render(
      React.createElement(
        TooltipProvider,
        null,
        React.createElement(HomePage),
        React.createElement(ToastViewport),
      ),
    );
  });
};

describe('Home meeting history minutes', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.useFakeTimers();
    role = 'user';
    historyItems = history;
    respondToDownload = async () => Response.json(minutesFixture);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, options?: RequestInit) => {
        const { pathname } = new URL(url);
        switch (pathname) {
          case '/api/v1/auth/me':
            return Response.json({
              user: { id: 1, username: 'tester', email: 'tester@example.com', role },
            });
          case '/api/v1/meetings/scheduled':
            return Response.json({ meetings: [], total: 0, page: 1, page_size: 10 });
          case '/api/v1/meetings/history':
            return Response.json({
              meetings: historyItems,
              total: historyItems.length,
              page: 1,
              page_size: 10,
            });
          case `/api/v1/meetings/${ownerRoom}/minutes-download`:
            return respondToDownload(options?.signal ?? undefined);
          default:
            throw new Error(`Unexpected request: ${pathname}`);
        }
      }),
    );
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    act(() => root.unmount());
    container.remove();
    window.sessionStorage.removeItem('pnm_session');
    if (vi.isFakeTimers()) await vi.runAllTimersAsync();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('offers eligible minutes and recording downloads without any preview action', async () => {
    await mount('#/home?tab=history');

    expect(minutesButtons()).toHaveLength(1);
    expect(container.querySelector('button[aria-label="下载会议录像"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="查看会议纪要"]')).toBeNull();
    expect(minutesButtons()[0].classList.contains('size-11')).toBe(true);
  });

  it.each(['none', 'generating', 'ready', 'unavailable'])(
    'offers an owned history download only for ready minutes (%s)',
    async (minutesStatus) => {
      historyItems = [
        { ...history[0], minutes_status: minutesStatus, has_minutes: minutesStatus === 'ready' },
      ];
      await mount('#/home?tab=history');

      expect(minutesButtons()).toHaveLength(minutesStatus === 'ready' ? 1 : 0);
    },
  );

  it('ignores the old preview hash while continuing to follow history tab changes', async () => {
    await mount('#/home?tab=history&view=minutes');
    expect(container.textContent).toContain(minutesFixture.title);
    expect(document.querySelector('[data-portal-toast-viewport]')?.textContent).toBe('');

    act(() => {
      window.history.replaceState(null, '', '#/home?tab=scheduled&view=minutes');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(container.textContent).not.toContain(minutesFixture.title);
    expect(document.querySelector('[data-portal-toast-viewport]')?.textContent).toBe('');
  });

  it('keeps other downloads available while one request is pending', async () => {
    role = 'admin';
    let finishDownload!: (response: Response) => void;
    const pendingResponse = new Promise<Response>((resolve) => {
      finishDownload = resolve;
    });
    respondToDownload = () => pendingResponse;
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:minutes');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await mount('#/home?tab=history');
    const [first, second] = minutesButtons();
    expect(minutesButtons()).toHaveLength(2);
    const recording = container.querySelector<HTMLButtonElement>(
      'button[aria-label="下载会议录像"]',
    );
    expect(recording).not.toBeNull();

    await act(async () => {
      first.click();
      first.click();
    });
    expect(first.disabled).toBe(true);
    expect(second.disabled).toBe(false);
    expect(recording?.disabled).toBe(false);
    expect(container.textContent).toContain('正在准备下载…');
    expect(click).not.toHaveBeenCalled();

    await act(async () => finishDownload(Response.json(minutesFixture)));
    expect(click).toHaveBeenCalledOnce();
    expect(first.disabled).toBe(false);
    expect(container.textContent).not.toContain('正在准备下载…');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it.each([minutesFixture.filename, ' 合成会议纪要.md '])(
    'saves exactly the server filename (%s) and Markdown with a portal Bearer token',
    async (filename) => {
      vi.useRealTimers();
      respondToDownload = async () => Response.json({ ...minutesFixture, filename });
      let blob: Blob | undefined;
      let savedFilename: string | undefined;
      vi.spyOn(URL, 'createObjectURL').mockImplementation((value) => {
        if (value instanceof Blob) blob = value;
        return 'blob:minutes';
      });
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        savedFilename = this.download;
      });
      window.sessionStorage.setItem('pnm_session', 'synthetic-portal-token');
      await mount('#/home?tab=history');
      await act(async () => {
        minutesButtons()[0].click();
      });

      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining(`/api/v1/meetings/${ownerRoom}/minutes-download`),
        expect.objectContaining({
          method: 'GET',
          headers: { Authorization: 'Bearer synthetic-portal-token' },
        }),
      );
      expect(savedFilename).toBe(filename);
      const savedContent = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(blob!);
      });
      expect(savedContent).toBe(minutesFixture.content);
    },
  );

  it('refreshes history when a previously available download returns minutes_not_found', async () => {
    respondToDownload = async () => {
      historyItems = [Object.assign({}, history[0], { has_minutes: false }), ...history.slice(1)];
      return Response.json(
        { status: false, code: 'minutes_not_found', error: 'No minutes', msg: 'No minutes' },
        { status: 404 },
      );
    };
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await mount('#/home?tab=history');
    await act(async () => {
      minutesButtons()[0].click();
    });

    expect(container.textContent).toContain('暂无会议纪要');
    expect(minutesButtons()).toHaveLength(0);
    expect(container.querySelector('button[aria-label="下载会议录像"]')).not.toBeNull();
    expect(click).not.toHaveBeenCalled();
  });

  it('restores the download button and asks the user to retry when minutes are generating', async () => {
    respondToDownload = async () =>
      Response.json(
        { status: false, code: 'minutes_generating', error: 'Generating', msg: 'Generating' },
        { status: 409 },
      );
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await mount('#/home?tab=history');
    const [button] = minutesButtons();
    await act(async () => {
      button.click();
    });

    expect(click).not.toHaveBeenCalled();
    expect(button.disabled).toBe(false);
    expect(container.textContent).toContain('会议纪要正在生成，请稍后重试');
  });

  it('recovers after 90 seconds when the history minutes download stalls', async () => {
    respondToDownload = (signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    await mount('#/home?tab=history');
    const [button] = minutesButtons();
    await act(async () => {
      button.click();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(89_999);
    });
    expect(button.disabled).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(button.disabled).toBe(false);
    expect(container.textContent).toContain('会议纪要下载失败，请重试');
  });

  it.each([
    [422, 'transcript_too_large'],
    [502, 'summary_generation_failed'],
    [503, 'minutes_unavailable'],
    [504, 'summary_timeout'],
  ])('restores the button and shows a generic failure for %i %s', async (status, code) => {
    respondToDownload = async () =>
      Response.json(
        { status: false, code, error: 'Backend error', msg: 'Backend error' },
        { status },
      );
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await mount('#/home?tab=history');
    const [button] = minutesButtons();
    await act(async () => {
      button.click();
    });

    expect(click).not.toHaveBeenCalled();
    expect(button.disabled).toBe(false);
    expect(container.textContent).toContain('会议纪要下载失败，请重试');
  });

  it.each([
    ['missing filename', () => Response.json({ status: true, content: '# 不得使用默认文件名' })],
    ['plain 404', () => Response.json({ status: false }, { status: 404 })],
    ['401', () => Response.json({ status: false, code: 'minutes_not_found' }, { status: 401 })],
    ['unrelated 409', () => Response.json({ status: false, code: 'room_busy' }, { status: 409 })],
    [
      'request failure',
      () => Response.json({ status: false, msg: 'internal failure' }, { status: 500 }),
    ],
  ])('restores the button without a download after %s', async (_reason, response) => {
    respondToDownload = async () => response();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:minutes');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await mount('#/home?tab=history');
    const [button] = minutesButtons();
    await act(async () => {
      button.click();
    });

    expect(click).not.toHaveBeenCalled();
    expect(button.disabled).toBe(false);
    expect(container.textContent).toContain('会议纪要下载失败，请重试');
  });
});
