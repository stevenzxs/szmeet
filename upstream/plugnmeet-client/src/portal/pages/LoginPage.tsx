import React, { useState } from 'react';
import { apiRequest, AuthResponse, setSessionToken } from '../api';
import { getPostLoginHash } from '../route';
import { Brand, CheckboxField, ErrorBanner, PrimaryButton, TextField, ThemeToggle } from '../ui';

const LoginPage: React.FC = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError('请输入账户和密码');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<AuthResponse>('/api/v1/auth/login', {
        method: 'POST',
        body: { username: username.trim(), password },
      });
      setSessionToken(res.token, remember);
      window.location.hash = getPostLoginHash(window.location.hash);
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-suite-bg px-6 py-8 dark:bg-suite-bg-dark md:px-14 md:py-14">
      <header className="flex w-full items-center justify-between">
        <Brand />
        <ThemeToggle iconOnly />
      </header>

      <main className="flex w-full flex-1 flex-col">
        <h1 className="mt-7 text-center text-[26px] leading-snug font-bold text-suite-text dark:text-suite-text-dark">
          让每一次沟通，都更清晰、更高效
        </h1>

        <div className="flex flex-1 items-center justify-center py-8">
          <form
            onSubmit={onSubmit}
            className="flex w-full max-w-[520px] flex-col gap-[18px] rounded-xl border border-suite-border bg-suite-surface p-8 shadow-sm dark:border-suite-border-dark dark:bg-suite-surface-dark"
          >
            <div className="flex flex-col gap-2">
              <h2 className="text-[26px] leading-tight font-bold text-suite-text dark:text-suite-text-dark">
                登录
              </h2>
              <p className="text-xs text-suite-muted dark:text-suite-muted-dark">
                登录云会议，开始或加入视频会议
              </p>
            </div>

            <ErrorBanner message={error} />

            <TextField
              id="login-username"
              label="账户"
              required
              autoComplete="username"
              placeholder="输入账户名或邮箱"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            <TextField
              id="login-password"
              label="密码"
              type="password"
              required
              autoComplete="current-password"
              placeholder="输入密码"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />

            <div className="flex items-center justify-between">
              <CheckboxField
                id="login-remember"
                checked={remember}
                onCheckedChange={setRemember}
                label="记住我"
              />
              <button
                type="button"
                onClick={() => setError('请联系管理员在后台重置密码')}
                className="cursor-pointer text-xs font-medium text-suite-primary hover:underline dark:text-suite-primary-dark"
              >
                忘记密码？
              </button>
            </div>

            <PrimaryButton type="submit" disabled={loading} className="w-full">
              {loading ? '登录中…' : '登录'}
            </PrimaryButton>

            <p className="flex items-center justify-center gap-1.5 text-center text-xs text-suite-muted dark:text-suite-muted-dark">
              <span>还没有账户？</span>
              <a
                href="#/register"
                className="font-medium text-suite-primary hover:underline dark:text-suite-primary-dark"
              >
                注册
              </a>
            </p>
          </form>
        </div>
      </main>
    </div>
  );
};

export default LoginPage;
