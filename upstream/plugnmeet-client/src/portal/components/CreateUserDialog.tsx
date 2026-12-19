import React, { useState } from 'react';
import { apiRequest, PortalUser } from '../api';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { ErrorBanner, TextField } from '../ui';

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
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md" aria-label="新增普通用户">
        <DialogHeader>
          <DialogTitle className="text-xl">
            {createdPassword ? '用户创建成功' : '新增普通用户'}
          </DialogTitle>
          <DialogDescription>
            {createdPassword
              ? '请复制初始密码并安全发送给用户'
              : '仅可创建普通用户角色，初始密码支持手动设置或随机生成'}
          </DialogDescription>
        </DialogHeader>

        {createdPassword ? (
          <div className="flex flex-col gap-4">
            <p className="text-xs text-suite-muted dark:text-suite-muted-dark">
              账户 <strong>{username}</strong> 已创建。初始密码仅展示这一次：
            </p>
            <div
              id="created-password"
              className="rounded-lg border border-dashed border-suite-primary/50 bg-suite-primary-soft px-4 py-3 text-center font-mono text-lg font-bold tracking-wider text-suite-primary select-all dark:border-suite-primary-dark/50 dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark"
            >
              {createdPassword}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => copyText(createdPassword)}>
                {copied ? '已复制' : '复制密码'}
              </Button>
              <Button onClick={onClose}>完成</Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <ErrorBanner message={error} />
            <TextField
              id="new-username"
              label="账户"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="输入登录账户名"
            />
            <TextField
              id="new-email"
              label="邮箱"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
            />

            <div
              role="group"
              aria-label="密码设置方式"
              className="flex h-9 items-center gap-1 rounded-lg bg-suite-subtle p-1 dark:bg-suite-subtle-dark"
            >
              {(['manual', 'random'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                  className={`flex h-full flex-1 cursor-pointer items-center justify-center rounded-md text-xs transition-colors ${
                    mode === m
                      ? 'bg-suite-surface font-medium text-suite-primary shadow-sm dark:bg-suite-surface-dark dark:text-suite-primary-dark'
                      : 'text-suite-muted hover:text-suite-text dark:text-suite-muted-dark dark:hover:text-suite-text-dark'
                  }`}
                >
                  {m === 'manual' ? '手动设置密码' : '生成随机密码'}
                </button>
              ))}
            </div>

            {mode === 'manual' ? (
              <TextField
                id="new-password"
                label="初始密码"
                type="text"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="8-72 位密码"
              />
            ) : (
              <div className="rounded-lg border border-dashed border-suite-primary/40 bg-suite-primary-soft/60 px-3.5 py-3 text-xs leading-relaxed text-suite-muted dark:border-suite-primary-dark/40 dark:bg-suite-primary-soft-dark/60 dark:text-suite-muted-dark">
                点击“创建用户”后，系统将由服务端生成 16
                位随机密码，并仅在创建成功后展示一次，请届时复制并安全发送给用户。
              </div>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                取消
              </Button>
              <Button type="submit" disabled={loading}>
                {loading ? '创建中…' : '创建用户'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default CreateUserDialog;
