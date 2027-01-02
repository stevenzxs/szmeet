// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  setSessionToken: vi.fn(),
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, ...apiMocks };
});

import LoginPage from '../pages/LoginPage';
import { buildLoginHash } from '../route';

const g = globalThis as Record<string, unknown>;
let container: HTMLDivElement;
let root: Root;

function setInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('LoginPage post-login redirect (TC-FB-003 / TC-FB-004)', () => {
  beforeEach(() => {
    g.IS_REACT_ACT_ENVIRONMENT = true;
    g.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    apiMocks.apiRequest.mockReset();
    apiMocks.setSessionToken.mockReset();
    apiMocks.apiRequest.mockResolvedValue({
      status: true,
      token: 'jwt-token',
      user: { id: 7, username: 'tester', email: 'tester@example.com', role: 'user' },
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function submitLogin(hash: string) {
    window.location.hash = hash;
    await act(async () => {
      root.render(React.createElement(LoginPage));
    });
    const username = container.querySelector<HTMLInputElement>('#login-username')!;
    const password = container.querySelector<HTMLInputElement>('#login-password')!;
    await act(async () => {
      setInput(username, 'tester');
      setInput(password, 'Password123!');
    });
    const form = container.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  it('returns to the invite join flow after signing in', async () => {
    await submitLogin(buildLoginHash('#/join/123456789'));
    expect(apiMocks.setSessionToken).toHaveBeenCalledWith('jwt-token', true);
    expect(window.location.hash).toBe('#/join/123456789');
  });

  it('defaults to home without a target and ignores unsafe redirect values', async () => {
    await submitLogin('#/login?redirect=https%3A%2F%2Fevil.example%2Fphish');
    expect(window.location.hash).toBe('#/home');
  });
});
