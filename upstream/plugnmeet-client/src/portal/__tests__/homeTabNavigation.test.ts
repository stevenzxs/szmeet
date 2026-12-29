// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, apiRequest: vi.fn() };
});
vi.mock('../toast', () => ({ showToast: vi.fn() }));

import { apiRequest } from '../api';
import { TooltipProvider } from '../../components/ui/tooltip';
import HomePage from '../pages/HomePage';

const api = vi.mocked(apiRequest);
let container: HTMLDivElement;
let root: Root;

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

const tab = (name: '预定会议' | '会议历史') =>
  Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find(
    (button) => button.textContent?.trim() === name,
  )!;

const mount = async (hash: string) => {
  window.history.replaceState(null, '', hash);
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
};

describe('Home meeting list tab URL sync', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    api.mockReset();
    api.mockImplementation(async (path: string) => {
      if (path === '/api/v1/auth/me') {
        return {
          user: { id: 1, username: 'tester', email: 'tester@example.com', role: 'user' },
        };
      }
      if (
        path.startsWith('/api/v1/meetings/scheduled') ||
        path.startsWith('/api/v1/meetings/history')
      ) {
        return { meetings: [], total: 0, page: 1, page_size: 10 };
      }
      return {};
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('writes canonical hashes when switching tabs from #/home', async () => {
    await mount('#/home');
    expect(container.textContent).toContain('暂无预定会议');
    expect(tab('预定会议').getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      tab('会议历史').click();
    });
    await flush();
    expect(window.location.hash).toBe('#/home?tab=history');
    expect(container.textContent).toContain('暂无会议历史');
    expect(tab('会议历史').getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      tab('预定会议').click();
    });
    await flush();
    expect(window.location.hash).toBe('#/home');
    expect(container.textContent).toContain('暂无预定会议');
    expect(tab('预定会议').getAttribute('aria-selected')).toBe('true');
    // Tab switches are a local view change only; they do not refetch lists.
    expect(api.mock.calls.filter(([path]) => path.startsWith('/api/v1/meetings/'))).toHaveLength(2);
  });

  it('restores the history tab on deep link and normalizes legacy query params on click', async () => {
    await mount('#/home?tab=history&view=minutes');
    expect(container.textContent).toContain('暂无会议历史');
    expect(tab('会议历史').getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      tab('会议历史').click();
    });
    await flush();
    expect(window.location.hash).toBe('#/home?tab=history');
  });

  it('ignores loose tab query matches and follows external hash changes', async () => {
    await mount('#/home?foo=tab=history');
    expect(container.textContent).toContain('暂无预定会议');
    expect(tab('预定会议').getAttribute('aria-selected')).toBe('true');

    act(() => {
      window.history.replaceState(null, '', '#/home?tab=history');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(container.textContent).toContain('暂无会议历史');
    expect(tab('会议历史').getAttribute('aria-selected')).toBe('true');

    act(() => {
      window.history.replaceState(null, '', '#/home?tab=scheduled');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(container.textContent).toContain('暂无预定会议');
    expect(tab('预定会议').getAttribute('aria-selected')).toBe('true');
  });
});
