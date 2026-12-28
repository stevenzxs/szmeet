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

const setInputValue = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

const renderHome = async () => {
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
};

const dialogInput = () => document.getElementById('quick-meeting-title') as HTMLInputElement;
const dialogForm = () => dialogInput().closest('form')!;

const openEditor = async () => {
  const edit = document.querySelector<HTMLButtonElement>('button[aria-label="编辑会议主题"]')!;
  expect(edit).not.toBeNull();
  await act(async () => {
    edit.click();
  });
};

const submitTitle = async (title: string) => {
  await act(async () => {
    setInputValue(dialogInput(), title);
  });
  await act(async () => {
    dialogForm().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
};

describe('HomePage quick meeting title editing (UI-20261226-05)', () => {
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
    await renderHome();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('edits only the pending title, preserves it on cancel and sends it only when 快速会议 is clicked', async () => {
    await openEditor();
    expect(dialogInput().value).toBe('admin 的快速会议');
    expect(quickRequests()).toHaveLength(0);

    await submitTitle('  项目复盘  ');
    expect(quickRequests()).toHaveLength(0);
    expect(document.getElementById('quick-meeting-title')).toBeNull();

    // Reopen, type another title and cancel: the confirmed pending title stays.
    await openEditor();
    expect(dialogInput().value).toBe('项目复盘');
    await act(async () => {
      setInputValue(dialogInput(), '被取消的标题');
    });
    const cancel = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent === '取消',
    )!;
    await act(async () => {
      cancel.click();
    });
    expect(quickRequests()).toHaveLength(0);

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
      { method: 'POST', auth: true, body: { title: '项目复盘' } },
    ]);
  });

  it('omits title before any edit so the backend default applies', async () => {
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
