// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  return { getBootstrapStatus: vi.fn() };
});

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, apiRequest: vi.fn(), getBootstrapStatus: apiMocks.getBootstrapStatus };
});

import { ApiError, apiRequest } from '../api';
import RegisterPage from '../pages/RegisterPage';

const api = vi.mocked(apiRequest);
const INTERNAL_ENGLISH =
  /please wait before requesting another code|too many requests, please try again later|failed to send verification code/i;

let container: HTMLDivElement;
let root: Root;

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

const sendCodeCalls = () => api.mock.calls.filter(([path]) => path === '/api/v1/auth/email-code');

const sendButton = () =>
  Array.from(container.querySelectorAll('button')).find((button) =>
    /发送验证码|发送中|后重发/.test(button.textContent ?? ''),
  ) as HTMLButtonElement;

const errorBanner = () => container.querySelector('[role="alert"]')?.textContent?.trim() ?? '';

const setEmail = async (email: string) => {
  const input = container.querySelector('#reg-email') as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(input, email);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const renderPage = async () => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(React.createElement(RegisterPage));
  });
  await flush();
  await setEmail('qa-ui@example.invalid');
};

const mockApi = (emailCodeHandler: (...args: unknown[]) => Promise<unknown>) => {
  apiMocks.getBootstrapStatus.mockResolvedValue({ status: true, needs_admin_setup: false });
  api.mockImplementation(async (path: string) => {
    if (path === '/api/v1/auth/bootstrap-status') {
      return { status: true, needs_admin_setup: false };
    }
    if (path === '/api/v1/auth/email-code') {
      return emailCodeHandler();
    }
    return {};
  });
};

const advanceSeconds = async (seconds: number) => {
  for (let i = 0; i < seconds; i++) {
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
  }
};

describe('RegisterPage send email code', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    api.mockReset();
    if (!window.matchMedia) {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
          matches: false,
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      });
    }
    mockApi(async () => ({ status: true }));
    await renderPage();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = '';
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps the 60s countdown after a successful send and re-enables after it ends', async () => {
    const button = sendButton();
    await act(async () => {
      button.click();
    });
    await flush();

    expect(sendCodeCalls()).toHaveLength(1);
    expect(sendCodeCalls()[0]).toEqual([
      '/api/v1/auth/email-code',
      { method: 'POST', body: { email: 'qa-ui@example.invalid' } },
    ]);
    expect(sendButton().textContent).toContain('60s 后重发');
    expect(sendButton().disabled).toBe(true);

    await advanceSeconds(1);
    expect(sendButton().textContent).toContain('59s 后重发');
    await advanceSeconds(59);
    expect(sendButton().textContent?.trim()).toBe('发送验证码');
    expect(sendButton().disabled).toBe(false);
  });

  it('starts the backend-provided cooldown on 429 and disables sending', async () => {
    mockApi(async () => {
      throw new ApiError(429, 'please wait before requesting another code', undefined, 42);
    });

    await act(async () => {
      sendButton().click();
    });
    await flush();

    expect(errorBanner()).toContain('验证码发送过于频繁');
    expect(errorBanner()).toContain('42 秒');
    expect(INTERNAL_ENGLISH.test(container.textContent ?? '')).toBe(false);
    expect(sendButton().textContent).toContain('42s 后重发');
    expect(sendButton().disabled).toBe(true);

    await act(async () => {
      sendButton().click();
    });
    await flush();
    expect(sendCodeCalls()).toHaveLength(1);

    await advanceSeconds(42);
    expect(sendButton().textContent?.trim()).toBe('发送验证码');
    expect(sendButton().disabled).toBe(false);
  });

  it('shows Chinese copy for 500 without locking retry and succeeds on the next click', async () => {
    let calls = 0;
    mockApi(async () => {
      calls += 1;
      if (calls === 1) throw new ApiError(500, 'failed to send verification code');
      return { status: true };
    });

    await act(async () => {
      sendButton().click();
    });
    await flush();

    expect(errorBanner()).toBe('验证码发送失败，请稍后重试');
    expect(INTERNAL_ENGLISH.test(container.textContent ?? '')).toBe(false);
    expect(sendButton().textContent?.trim()).toBe('发送验证码');
    expect(sendButton().disabled).toBe(false);

    await act(async () => {
      sendButton().click();
    });
    await flush();

    expect(sendCodeCalls()).toHaveLength(2);
    expect(errorBanner()).toBe('');
    expect(sendButton().textContent).toContain('60s 后重发');
    expect(sendButton().disabled).toBe(true);
  });

  it('disables the button while sending and ignores rapid repeated clicks', async () => {
    let resolveSend!: (value: { status: boolean }) => void;
    const pending = new Promise<{ status: boolean }>((resolve) => {
      resolveSend = resolve;
    });
    mockApi(() => pending);

    await act(async () => {
      const button = sendButton();
      button.click();
      button.click();
    });
    await flush();

    expect(sendCodeCalls()).toHaveLength(1);
    expect(sendButton().textContent).toContain('发送中');
    expect(sendButton().disabled).toBe(true);

    await act(async () => {
      resolveSend({ status: true });
    });
    await flush();

    expect(sendButton().textContent).toContain('60s 后重发');
    expect(sendButton().disabled).toBe(true);
  });

  it('shows a Chinese network retry prompt when the request fails at the network layer', async () => {
    mockApi(async () => {
      throw new TypeError('Failed to fetch');
    });

    await act(async () => {
      sendButton().click();
    });
    await flush();

    expect(errorBanner()).toBe('网络异常，请检查网络连接后重试');
    expect(INTERNAL_ENGLISH.test(container.textContent ?? '')).toBe(false);
    expect(sendButton().textContent?.trim()).toBe('发送验证码');
    expect(sendButton().disabled).toBe(false);
  });
});
