import React, { useState } from 'react';
import { apiRequest, AuthResponse, setSessionToken } from '../api';
import { Brand, ErrorBanner, PrimaryButton, TextField, ThemeToggle } from '../ui';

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
      setSessionToken(res.token);
      window.location.hash = '#/home';
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7FB] px-4 py-8 dark:bg-[#171A20]">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between">
        <Brand />
        <ThemeToggle />
      </header>
      <main className="mx-auto flex w-full flex-col items-center py-10 sm:py-14">
        <h1 className="mb-7 text-center text-2xl font-bold text-slate-900 dark:text-slate-100 sm:text-[28px]">
          让每一次沟通，都更清晰、更高效
        </h1>
        <form
          onSubmit={onSubmit}
          className="flex w-full max-w-[520px] flex-col gap-5 rounded-2xl border border-slate-100 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-[#22262E] sm:p-9"
        >
          <div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">登录</h2>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">登录会聚会议，开始或加入视频会议</p>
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
          <div className="flex items-center justify-between text-sm">
            <label className="flex cursor-pointer items-center gap-2 text-slate-500 dark:text-slate-400">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-[#1478F0]"
              />
              记住我
            </label>
            <button
              type="button"
              onClick={() => setError('请联系管理员在后台重置密码')}
              className="text-[#1478F0] hover:underline dark:text-[#3B8DFF]"
            >
              忘记密码？
            </button>
          </div>
          <PrimaryButton type="submit" disabled={loading} className="w-full">
            {loading ? '登录中…' : '登录'}
          </PrimaryButton>
          <p className="text-center text-sm text-slate-500 dark:text-slate-400">
            还没有账户？{' '}
            <a href="#/register" className="font-medium text-[#1478F0] hover:underline dark:text-[#3B8DFF]">
              注册
            </a>
          </p>
        </form>
        <p className="mt-7 text-center text-xs text-slate-500 dark:text-slate-400">
          登录卡片沿用参考布局 · 蓝色品牌视觉 · 支持浅色 / 深色
        </p>
      </main>
    </div>
  );
};

export default LoginPage;
