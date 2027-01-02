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

const mobileLogoutButton = () =>
  container.querySelector<HTMLButtonElement>('button[data-mobile-logout="true"]')!;

const dialogButton = (label: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
    (button) => (button.textContent || '').trim() === label,
  )!;

describe('HomePage mobile logout entry (TC-FB-005)', () => {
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
      return {};
    });
    window.location.hash = '#/home';
    window.localStorage.setItem('pnm_session', 'session-token');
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
    window.localStorage.removeItem('pnm_session');
    window.sessionStorage.removeItem('pnm_session');
    vi.restoreAllMocks();
  });

  it('renders a mobile-only 登出 button with accessible name 退出登录', () => {
    const button = mobileLogoutButton();
    expect(button).not.toBeNull();
    expect(button.getAttribute('aria-label')).toBe('退出登录');
    expect(button.getAttribute('title')).toBe('登出');
    expect(button.textContent).toContain('登出');
    // 仅移动端显示，桌面端由 PortalRail 提供登出。
    expect(button.className).toContain('md:hidden');
    expect(button.className).toContain('h-11');
    // 桌面端 PortalRail 保持原样（max-md:hidden）。
    expect(container.querySelector('nav[aria-label="主导航"]')?.className).toContain(
      'max-md:hidden',
    );
  });

  it('opens the 退出登录 confirm dialog on click and 取消 keeps the session', async () => {
    await act(async () => {
      mobileLogoutButton().click();
    });
    await flush();
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain('退出登录');
    expect(dialog!.textContent).toContain('确定要退出当前账户吗？退出后需要重新登录。');

    await act(async () => {
      dialogButton('取消').click();
    });
    await flush();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(window.localStorage.getItem('pnm_session')).toBe('session-token');
    expect(window.location.hash).toBe('#/home');
  });

  it('点击遮罩关闭弹窗且不登出', async () => {
    await act(async () => {
      mobileLogoutButton().click();
    });
    await flush();
    const overlay = document.querySelector('[data-slot="dialog-overlay"]')!;
    expect(overlay).not.toBeNull();
    await act(async () => {
      overlay.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      overlay.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
      overlay.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(window.localStorage.getItem('pnm_session')).toBe('session-token');
    expect(window.location.hash).toBe('#/home');
  });

  it('按 Esc 关闭弹窗且不登出', async () => {
    await act(async () => {
      mobileLogoutButton().click();
    });
    await flush();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await flush();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(window.localStorage.getItem('pnm_session')).toBe('session-token');
    expect(window.location.hash).toBe('#/home');
  });

  it('确认退出 calls logoutToLogin(false): clears session and routes to #/login', async () => {
    await act(async () => {
      mobileLogoutButton().click();
    });
    await flush();
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain('确认退出');

    await act(async () => {
      dialogButton('确认退出').click();
    });
    await flush();
    expect(window.localStorage.getItem('pnm_session')).toBeNull();
    expect(window.sessionStorage.getItem('pnm_session')).toBeNull();
    expect(window.location.hash).toBe('#/login');
  });
});
