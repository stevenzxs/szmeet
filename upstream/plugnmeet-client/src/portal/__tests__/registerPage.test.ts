import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, getBootstrapStatus, registerFirstAdmin } from '../api';
import {
  ADMIN_INITIALIZED_MESSAGE,
  probeRegisterMode,
  registerModeCopy,
  submitRegisterForm,
} from '../registerForm';
import RegisterPage from '../pages/RegisterPage';

const validFields = {
  username: 'rootadmin',
  password: 'Password123!',
  confirmPassword: 'Password123!',
  email: 'root@example.com',
  emailCode: '',
};

const adminAuthResponse = {
  status: true,
  token: 'jwt-token',
  user: { id: 1, username: 'rootadmin', email: 'root@example.com', role: 'admin' as const },
};

describe('first-admin bootstrap API', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      location: { origin: 'http://localhost:8080', hash: '#/register' },
      sessionStorage: {
        getItem: () => null,
        setItem: () => undefined,
        removeItem: () => undefined,
      },
      localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('queries bootstrap status from the public endpoint', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ status: true, needs_admin_setup: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(getBootstrapStatus()).resolves.toEqual({ status: true, needs_admin_setup: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://localhost:8080/api/v1/auth/bootstrap-status');
    expect(init.method).toBe('GET');
  });

  it('posts first-admin credentials without email_code to register-admin', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(adminAuthResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      registerFirstAdmin({
        username: 'rootadmin',
        password: 'Password123!',
        email: 'root@example.com',
      }),
    ).resolves.toEqual(adminAuthResponse);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://localhost:8080/api/v1/auth/register-admin');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      username: 'rootadmin',
      password: 'Password123!',
      email: 'root@example.com',
    });
  });
});

describe('register form mode resolution', () => {
  it('selects first-admin mode when needs_admin_setup is true', async () => {
    await expect(
      probeRegisterMode(async () => ({ status: true, needs_admin_setup: true })),
    ).resolves.toEqual({ mode: 'first-admin', warning: '' });
  });

  it('selects normal user mode when needs_admin_setup is false', async () => {
    await expect(
      probeRegisterMode(async () => ({ status: true, needs_admin_setup: false })),
    ).resolves.toEqual({ mode: 'user', warning: '' });
  });

  it('falls back to normal user mode with a retryable warning when the probe fails', async () => {
    const result = await probeRegisterMode(async () => {
      throw new Error('network down');
    });
    expect(result.mode).toBe('user');
    expect(result.warning).toContain('重试');
  });

  it('renders first-admin copy without email code and user copy with email code', () => {
    expect(registerModeCopy('first-admin')).toEqual({
      title: '初始化管理员账户',
      subtitle: expect.stringContaining('无需邮箱验证码'),
      showEmailCode: false,
    });
    expect(registerModeCopy('user')).toEqual({
      title: '注册账户',
      subtitle: '使用账户名、密码与邮箱验证码完成注册',
      showEmailCode: true,
    });
  });
});

describe('register form submission', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      location: { origin: 'http://localhost:8080', hash: '#/register' },
      sessionStorage: {
        getItem: () => null,
        setItem: () => undefined,
        removeItem: () => undefined,
      },
      localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('submits first-admin mode to /register-admin and excludes any stale email_code', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(adminAuthResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await submitRegisterForm('first-admin', { ...validFields, emailCode: '123456' });
    expect(result).toEqual({ ok: true, response: adminAuthResponse });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://localhost:8080/api/v1/auth/register-admin');
    expect(JSON.parse(String(init.body))).toEqual({
      username: 'rootadmin',
      password: 'Password123!',
      email: 'root@example.com',
    });
  });

  it('requires email_code in normal user mode and posts it to /register', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            ...adminAuthResponse,
            user: { ...adminAuthResponse.user, role: 'user' },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const missing = await submitRegisterForm('user', validFields);
    expect(missing).toEqual({ ok: false, message: '请输入邮箱验证码' });
    expect(fetchMock).not.toHaveBeenCalled();

    const ok = await submitRegisterForm('user', { ...validFields, emailCode: ' 654321 ' });
    expect(ok.ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://localhost:8080/api/v1/auth/register');
    expect(JSON.parse(String(init.body))).toEqual({
      username: 'rootadmin',
      password: 'Password123!',
      email: 'root@example.com',
      email_code: '654321',
    });
  });

  it('rejects invalid email, short password, and mismatched confirmation before calling the API', async () => {
    const registerAdmin = vi.fn(async () => adminAuthResponse);
    await expect(
      submitRegisterForm('first-admin', { ...validFields, email: 'bad' }, { registerAdmin }),
    ).resolves.toEqual({ ok: false, message: '请输入有效的邮箱地址' });
    await expect(
      submitRegisterForm('first-admin', { ...validFields, password: 'short' }, { registerAdmin }),
    ).resolves.toEqual({ ok: false, message: '密码长度需为 8-72 位' });
    await expect(
      submitRegisterForm(
        'first-admin',
        { ...validFields, confirmPassword: 'Different123!' },
        { registerAdmin },
      ),
    ).resolves.toEqual({ ok: false, message: '两次输入的密码不一致' });
    expect(registerAdmin).not.toHaveBeenCalled();
  });

  it('switches to normal user mode with the initialized notice when register-admin returns 403', async () => {
    const registerAdmin = vi.fn(async () => {
      throw new ApiError(403, 'administrator already initialized');
    });
    const result = await submitRegisterForm('first-admin', validFields, { registerAdmin });
    expect(result).toEqual({
      ok: false,
      mode: 'user',
      message: '管理员已初始化，请使用普通注册或登录',
    });
    expect(ADMIN_INITIALIZED_MESSAGE).toBe('管理员已初始化，请使用普通注册或登录');
  });

  it('surfaces non-403 errors without leaving first-admin mode', async () => {
    const registerAdmin = vi.fn(async () => {
      throw new ApiError(409, 'email already registered');
    });
    await expect(
      submitRegisterForm('first-admin', validFields, { registerAdmin }),
    ).resolves.toEqual({
      ok: false,
      message: 'email already registered',
    });
  });
});

describe('RegisterPage initial render', () => {
  it('shows a checking state instead of flashing a registration form before probing', () => {
    vi.stubGlobal('window', {
      location: { origin: 'http://localhost:8080', hash: '#/register' },
      sessionStorage: {
        getItem: () => null,
        setItem: () => undefined,
        removeItem: () => undefined,
      },
      localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    });
    const html = renderToStaticMarkup(React.createElement(RegisterPage));
    expect(html).toContain('正在检测系统初始化状态');
    expect(html).not.toContain('id="reg-code"');
    vi.unstubAllGlobals();
  });
});
