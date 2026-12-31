import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest, setSessionToken } from '../api';
import { classifyEmailCodeFailure, EMAIL_CODE_COOLDOWN_SECONDS } from '../emailCode';
import {
  probeRegisterMode,
  registerModeCopy,
  type RegisterMode,
  submitRegisterForm,
} from '../registerForm';
import { Brand, ErrorBanner, PrimaryButton, SecondaryButton, TextField, ThemeToggle } from '../ui';

const RegisterPage: React.FC = () => {
  const [mode, setMode] = useState<RegisterMode>('checking');
  const [probeWarning, setProbeWarning] = useState('');
  const probeRequestRef = useRef(0);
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
  const sendingRef = useRef(false);

  const runProbe = useCallback(async () => {
    const requestId = ++probeRequestRef.current;
    setMode('checking');
    setProbeWarning('');
    const result = await probeRegisterMode();
    if (probeRequestRef.current === requestId) {
      setMode(result.mode);
      setProbeWarning(result.warning);
    }
  }, []);

  useEffect(() => {
    void runProbe();
  }, [runProbe]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  const sendCode = async () => {
    if (sendingRef.current || countdown > 0) return;
    setError('');
    setDevCodeHint('');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      setError('请输入有效的邮箱地址');
      return;
    }
    sendingRef.current = true;
    setSending(true);
    try {
      const res = await apiRequest<{ status: boolean; dev_code?: string }>(
        '/api/v1/auth/email-code',
        {
          method: 'POST',
          body: { email: email.trim() },
        },
      );
      setCountdown(EMAIL_CODE_COOLDOWN_SECONDS);
      if (res.dev_code) setDevCodeHint(`开发模式验证码：${res.dev_code}`);
    } catch (err) {
      const failure = classifyEmailCodeFailure(err);
      setError(failure.message);
      if (failure.kind === 'rate-limit') {
        setCountdown((current) => Math.max(current, failure.cooldownSeconds));
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'checking') return;
    setError('');
    setLoading(true);
    try {
      const result = await submitRegisterForm(mode, {
        username,
        password,
        confirmPassword,
        email,
        emailCode,
      });
      if (!result.ok) {
        if (result.mode) {
          setMode(result.mode);
          setProbeWarning('');
          setDevCodeHint('');
        }
        setError(result.message);
        return;
      }
      setSessionToken(result.response.token);
      window.location.hash = '#/home';
    } finally {
      setLoading(false);
    }
  };

  const copy = registerModeCopy(mode);
  const isFirstAdmin = mode === 'first-admin';

  return (
    <div className="flex min-h-dvh flex-col bg-suite-bg px-6 py-8 dark:bg-suite-bg-dark md:px-14 md:py-14">
      <header className="flex w-full items-center justify-between">
        <Brand />
        <ThemeToggle iconOnly />
      </header>

      <main className="flex w-full flex-1 items-center justify-center py-8">
        {mode === 'checking' ? (
          <div
            role="status"
            className="w-full max-w-[520px] rounded-xl border border-suite-border bg-suite-surface p-8 text-center text-xs text-suite-muted dark:border-suite-border-dark dark:bg-suite-surface-dark dark:text-suite-muted-dark"
          >
            正在检测系统初始化状态…
          </div>
        ) : (
          <form
            onSubmit={onSubmit}
            aria-label={copy.title}
            className="flex w-full max-w-[520px] flex-col gap-[18px] rounded-xl border border-suite-border bg-suite-surface p-8 shadow-sm dark:border-suite-border-dark dark:bg-suite-surface-dark"
          >
            <div className="flex flex-col gap-2">
              <h1 className="text-2xl leading-tight font-bold text-suite-text dark:text-suite-text-dark">
                {copy.title}
              </h1>
              <p className="text-xs text-suite-muted dark:text-suite-muted-dark">{copy.subtitle}</p>
            </div>

            {probeWarning && (
              <div
                role="status"
                className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
              >
                <span>{probeWarning}</span>
                <button
                  type="button"
                  onClick={() => void runProbe()}
                  className="shrink-0 cursor-pointer font-medium text-suite-primary hover:underline dark:text-suite-primary-dark"
                >
                  重试检测
                </button>
              </div>
            )}
            <ErrorBanner message={error} />

            <TextField
              id="reg-username"
              label="账户名"
              required
              autoComplete="username"
              placeholder={isFirstAdmin ? '设置管理员账户名' : '设置账户名'}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />

            {!isFirstAdmin && (
              <TextField
                id="reg-email"
                label="邮箱"
                type="email"
                required
                autoComplete="email"
                placeholder="输入邮箱地址"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}

            <TextField
              id="reg-password"
              label="密码"
              type="password"
              required
              autoComplete="new-password"
              placeholder="设置密码"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <TextField
              id="reg-confirm"
              label="确认密码"
              type="password"
              required
              autoComplete="new-password"
              placeholder="再次输入密码"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />

            {isFirstAdmin ? (
              <TextField
                id="reg-email"
                label="邮箱"
                type="email"
                required
                autoComplete="email"
                placeholder="输入邮箱地址"
                hint="用于账户标识与找回密码，首次初始化无需邮箱验证码"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            ) : (
              <div className="flex flex-col gap-2">
                <label
                  htmlFor="reg-code"
                  className="text-xs text-suite-text dark:text-suite-text-dark"
                >
                  邮箱验证码
                  <span className="ml-0.5 text-suite-danger dark:text-suite-danger-dark">*</span>
                </label>
                <div className="flex items-center gap-2.5">
                  <input
                    id="reg-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={emailCode}
                    onChange={(e) => setEmailCode(e.target.value)}
                    placeholder="输入 6 位验证码"
                    maxLength={6}
                    className="h-[46px] min-w-0 flex-1 rounded-lg border border-suite-border bg-suite-surface px-3 text-xs text-suite-text transition-colors outline-none placeholder:text-suite-muted focus-visible:border-suite-primary focus-visible:ring-2 focus-visible:ring-suite-primary/15 dark:border-suite-border-dark dark:bg-suite-bg-dark dark:text-suite-text-dark dark:placeholder:text-suite-muted-dark"
                  />
                  <SecondaryButton
                    type="button"
                    onClick={sendCode}
                    disabled={sending || countdown > 0}
                    className="h-[46px] shrink-0 border-transparent bg-suite-subtle px-4 text-suite-primary hover:bg-suite-primary-soft dark:bg-suite-subtle-dark dark:text-suite-primary-dark"
                  >
                    {countdown > 0 ? `${countdown}s 后重发` : sending ? '发送中…' : '发送验证码'}
                  </SecondaryButton>
                </div>
                {devCodeHint && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">{devCodeHint}</p>
                )}
              </div>
            )}

            <PrimaryButton type="submit" disabled={loading} className="w-full">
              {loading ? '提交中…' : isFirstAdmin ? '创建管理员账户' : '注册'}
            </PrimaryButton>

            <div className="flex justify-center">
              <a
                href="#/login"
                className="text-xs font-medium text-suite-primary hover:underline dark:text-suite-primary-dark"
              >
                返回登录
              </a>
            </div>
          </form>
        )}
      </main>
    </div>
  );
};

export default RegisterPage;
