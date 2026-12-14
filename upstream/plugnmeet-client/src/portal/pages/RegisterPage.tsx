import React, { useEffect, useState } from 'react';
import { apiRequest, AuthResponse, setSessionToken } from '../api';
import { Brand, ErrorBanner, PrimaryButton, SecondaryButton, TextField, ThemeToggle } from '../ui';

const RegisterPage: React.FC = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [email, setEmail] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [countdown, setCountdown] = useState(0);
  const [devCodeHint, setDevCodeHint] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  const sendCode = async () => {
    setError('');
    setDevCodeHint('');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      setError('请输入有效的邮箱地址');
      return;
    }
    setSending(true);
    try {
      const res = await apiRequest<{ status: boolean; dev_code?: string }>('/api/v1/auth/email-code', {
        method: 'POST',
        body: { email: email.trim() },
      });
      setCountdown(60);
      if (res.dev_code) setDevCodeHint(`开发模式验证码：${res.dev_code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '验证码发送失败');
    } finally {
      setSending(false);
    }
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^[a-zA-Z0-9_-]{3,32}$/.test(username.trim())) {
      setError('账户名需为 3-32 位字母、数字、下划线或连字符');
      return;
    }
    if (password.length < 8 || password.length > 72) {
      setError('密码长度需为 8-72 位');
      return;
    }
    if (password !== confirmPassword) {
      setError('两次输入的密码不一致');
      return;
    }
    if (!emailCode.trim()) {
      setError('请输入邮箱验证码');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<AuthResponse>('/api/v1/auth/register', {
        method: 'POST',
        body: {
          username: username.trim(),
          password,
          email: email.trim(),
          email_code: emailCode.trim(),
        },
      });
      setSessionToken(res.token);
      window.location.hash = '#/home';
    } catch (err) {
      setError(err instanceof Error ? err.message : '注册失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7FB] px-4 py-8 dark:bg-[#171A20]">
      <header className="mx-auto flex max-w-6xl items-center justify-between">
        <Brand subtitle="创建账户，即刻开启协作" />
        <ThemeToggle />
      </header>
      <main className="mx-auto flex max-w-md flex-col justify-center py-10">
        <form
          onSubmit={onSubmit}
          className="flex flex-col gap-4 rounded-2xl border border-slate-100 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-[#22262E]"
        >
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">注册账户</h1>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">使用账户名、密码与邮箱验证码完成注册</p>
          </div>
          <ErrorBanner message={error} />
          <TextField id="reg-username" label="账户" required placeholder="3-32 位字母、数字、_ 或 -" value={username} onChange={(e) => setUsername(e.target.value)} />
          <TextField id="reg-password" label="密码" type="password" required placeholder="8-72 位密码" value={password} onChange={(e) => setPassword(e.target.value)} />
          <TextField id="reg-confirm" label="确认密码" type="password" required placeholder="再次输入密码" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
          <TextField id="reg-email" label="邮箱" type="email" required placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="reg-code" className="text-sm font-medium text-slate-700 dark:text-slate-300">
              邮箱验证码<span className="ml-1 text-red-500">*</span>
            </label>
            <div className="flex gap-2">
              <input
                id="reg-code"
                value={emailCode}
                onChange={(e) => setEmailCode(e.target.value)}
                placeholder="6 位验证码"
                maxLength={6}
                className="h-11 min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 outline-none focus:border-[#1478F0] focus:ring-4 focus:ring-[#1478F0]/15 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <SecondaryButton type="button" onClick={sendCode} disabled={sending || countdown > 0} className="shrink-0">
                {countdown > 0 ? `${countdown}s 后重发` : sending ? '发送中…' : '发送验证码'}
              </SecondaryButton>
            </div>
            {devCodeHint && <p className="text-xs text-amber-600 dark:text-amber-400">{devCodeHint}</p>}
          </div>
          <PrimaryButton type="submit" disabled={loading} className="mt-2 w-full">
            {loading ? '注册中…' : '注册并登录'}
          </PrimaryButton>
          <p className="text-center text-sm text-slate-500 dark:text-slate-400">
            已有账户？{' '}
            <a href="#/login" className="font-medium text-[#1478F0] hover:underline dark:text-[#3B8DFF]">
              返回登录
            </a>
          </p>
        </form>
      </main>
    </div>
  );
};

export default RegisterPage;
