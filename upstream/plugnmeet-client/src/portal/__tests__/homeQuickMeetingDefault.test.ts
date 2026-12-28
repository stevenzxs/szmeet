// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, apiRequest: vi.fn() };
});
vi.mock('../toast', () => ({ showToast: vi.fn() }));
vi.mock('../minutesDownload', () => ({ downloadMeetingMinutes: vi.fn() }));

import { apiRequest } from '../api';
import { TooltipProvider } from '../../components/ui/tooltip';
import HomePage from '../pages/HomePage';

const api = vi.mocked(apiRequest);
let container: HTMLDivElement;
let root: Root;

const quickRequests = () => api.mock.calls.filter(([path]) => path === '/api/v1/meetings/quick');

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('HomePage default quick meeting creation (UI-20261228-01)', () => {
  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    api.mockReset();
    api.mockImplementation(async (path: string) => {
      if (path === '/api/v1/auth/me') {
        return {
          user: { id: 1, username: 'admin', email: 'admin@example.com', role: 'admin' },
        };
      }
      if (
        path.startsWith('/api/v1/meetings/scheduled') ||
        path.startsWith('/api/v1/meetings/history')
      ) {
        return { meetings: [], total: 0, page: 1, page_size: 10 };
      }
      if (path === '/api/v1/meetings/quick') return { token: 'room-token' };
      return {};
    });
    window.location.hash = '#/home';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        React.createElement(
          TooltipProvider,
          { delayDuration: 0 } as React.ComponentProps<typeof TooltipProvider>,
          React.createElement(HomePage),
        ),
      );
    });
    await flush();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('renders 快速会议 as a plain icon card with no pre-create edit entry or dialog', () => {
    expect(document.querySelector('button[aria-label="编辑会议主题"]')).toBeNull();
    expect(document.getElementById('quick-meeting-title')).toBeNull();
    expect(document.getElementById('meeting-title-input')).toBeNull();
    expect(document.body.textContent).not.toContain('修改本次主题；取消或关闭保留原主题');
    expect(document.body.textContent).not.toContain('仅用于本次待创建会议');

    const quick = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === '快速会议',
    )!;
    expect(quick).toBeDefined();
    expect(quick.className).toContain('w-full');
    expect(quick.className).not.toContain('w-[96px]');
    expect(quick.querySelector('span[aria-hidden="true"]')?.className).toContain('h-24 w-24');
    // 入口父节点与其它快捷入口一致：只有卡片按钮，没有额外编辑按钮/定位容器。
    const grid = quick.parentElement!;
    expect(grid.className).toContain('grid');
    expect(Array.from(grid.children).every((child) => child.tagName === 'BUTTON')).toBe(true);
  });

  it('creates the quick meeting with the backend default title, without a custom title field', async () => {
    const quick = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === '快速会议',
    )!;
    await act(async () => {
      quick.click();
    });
    await flush();
    expect(quickRequests()).toHaveLength(1);
    expect(quickRequests()[0]).toEqual([
      '/api/v1/meetings/quick',
      { method: 'POST', auth: true, body: {} },
    ]);
  });
});
