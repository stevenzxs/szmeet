import React, { useEffect, useState } from 'react';
import { apiRequest, PortalUser } from '../api';
import { ErrorBanner, PrimaryButton, SecondaryButton, TextField } from '../ui';

interface CreateUserDialogProps {
  onClose: () => void;
  onCreated: () => void;
}

const CreateUserDialog: React.FC<CreateUserDialogProps> = ({ onClose, onCreated }) => {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [mode, setMode] = useState<'manual' | 'random'>('manual');
  const [password, setPassword] = useState('');
  const [createdPassword, setCreatedPassword] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const regenerate = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*';
    const arr = new Uint32Array(16);
    window.crypto.getRandomValues(arr);
    setPassword(Array.from(arr, (n) => chars[n % chars.length]).join(''));
  };

  useEffect(() => {
    if (mode === 'random' && !password) regenerate();
  }, [mode, password]);

  const copyText = async (text: string) => {
    try {
      await window.navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('复制失败，请手动选择复制');
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^[a-zA-Z0-9_-]{3,32}$/.test(username.trim())) {
      setError('账户名需为 3-32 位字母、数字、_ 或 -');
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      setError('请输入有效的邮箱地址');
      return;
    }
    if (mode === 'manual' && (password.length < 8 || password.length > 72)) {
      setError('密码长度需为 8-72 位');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ status: boolean; user: PortalUser; initial_password: string }>(
        '/api/v1/admin/users',
        {
          method: 'POST',
          auth: true,
          body: {
            username: username.trim(),
            email: email.trim(),
            generate_password: mode === 'random',
            ...(mode === 'manual' ? { password } : {}),
          },
        },
      );
      setCreatedPassword(res.initial_password);
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建用户失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="新增普通用户">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl dark:bg-[#22262E]">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            {createdPassword ? '用户创建成功' : '新增普通用户'}
          </h2>
          <button type="button" aria-label="关闭" onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
            ✕
          </button>
        </div>

        {createdPassword ? (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              账户 <strong>{username}</strong> 已创建。请复制初始密码并安全发送给用户（仅展示这一次）：
            </p>
            <div
              id="created-password"
              className="rounded-lg border border-dashed border-[#1478F0]/50 bg-[#E5F0FF] px-4 py-3 text-center font-mono text-lg font-bold tracking-wider text-[#1478F0] select-all dark:bg-[#253B56] dark:text-[#3B8DFF]"
            >
              {createdPassword}
            </div>
            <div className="flex justify-end gap-2">
              <SecondaryButton type="button" onClick={() => copyText(createdPassword)}>
                {copied ? '已复制 ✓' : '复制密码'}
              </SecondaryButton>
              <PrimaryButton type="button" onClick={onClose}>
                完成
              </PrimaryButton>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <ErrorBanner message={error} />
            <TextField id="new-username" label="账户" required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="输入登录账户名" />
            <TextField id="new-email" label="邮箱" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />

            <div className="flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              {(['manual', 'random'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`flex-1 rounded-md py-2 text-sm font-medium transition ${
                    mode === m
                      ? 'bg-white text-[#1478F0] shadow-sm dark:bg-slate-700 dark:text-[#3B8DFF]'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {m === 'manual' ? '手动设置密码' : '生成随机密码'}
                </button>
              ))}
            </div>

            {mode === 'manual' ? (
              <TextField id="new-password" label="初始密码" type="text" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="8-72 位密码" />
            ) : (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 rounded-lg border border-dashed border-[#1478F0]/50 bg-[#E5F0FF] px-3 py-2.5 dark:bg-[#253B56]">
                  <code className="flex-1 font-mono text-sm font-semibold text-[#1478F0] dark:text-[#3B8DFF]">{password}</code>
                  <button type="button" onClick={regenerate} className="text-xs text-slate-600 hover:text-[#1478F0] dark:text-slate-300">
                    ↻ 重新生成
                  </button>
                  <button type="button" onClick={() => copyText(password)} className="text-xs font-medium text-[#1478F0] dark:text-[#3B8DFF]">
                    复制
                  </button>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">随机密码仅在创建成功后展示一次，请复制并安全发送给用户。</p>
              </div>
            )}

            <div className="mt-2 flex justify-end gap-2">
              <SecondaryButton type="button" onClick={onClose}>
                取消
              </SecondaryButton>
              <PrimaryButton type="submit" disabled={loading}>
                {loading ? '创建中…' : '创建用户'}
              </PrimaryButton>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default CreateUserDialog;
