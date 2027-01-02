import React, { useState } from 'react';
import { apiRequest, PortalUser } from '../api';
import { roleDisplayName, type AdminRole } from '../adminRoles';
import { showToast } from '../toast';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import { ErrorBanner, TextField } from '../ui';

export const CHINESE_NAME_MAX = 64;
export const CHINESE_NAME_PLACEHOLDER = '请输入中文名，最长 64 个字符';
export const CHINESE_NAME_HINT = '用于列表与卡片展示；留空时显示 —，最长 64 个字符';
export const CHINESE_NAME_TOO_LONG = '中文名最长 64 个字符';

export function validateChineseName(value: string): string {
  const trimmed = value.trim();
  if (Array.from(trimmed).length > CHINESE_NAME_MAX) return CHINESE_NAME_TOO_LONG;
  return '';
}

const FALLBACK_ROLES: AdminRole[] = [
  {
    id: 'builtin-admin',
    code: 'admin',
    name: '管理员',
    description: '',
    isBuiltin: true,
    status: 'active',
    userCount: 0,
    menuKeys: [],
    permissionCodes: [],
  },
  {
    id: 'builtin-user',
    code: 'user',
    name: '普通用户',
    description: '',
    isBuiltin: true,
    status: 'active',
    userCount: 0,
    menuKeys: [],
    permissionCodes: [],
  },
];

interface CreateUserDialogProps {
  onClose: () => void;
  onCreated: () => void;
  roles?: AdminRole[];
}

const CreateUserDialog: React.FC<CreateUserDialogProps> = ({ onClose, onCreated, roles }) => {
  const [username, setUsername] = useState('');
  const [chineseName, setChineseName] = useState('');
  const [chineseNameError, setChineseNameError] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('user');
  const [mode, setMode] = useState<'manual' | 'random'>('manual');
  const [password, setPassword] = useState('');
  const [createdPassword, setCreatedPassword] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const enabledRoles = (roles && roles.length ? roles : FALLBACK_ROLES).filter(
    (item) => item.status === 'active' || item.code === role,
  );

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
    const nameError = validateChineseName(chineseName);
    setChineseNameError(nameError);
    if (nameError) return;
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
            chineseName: chineseName.trim(),
            email: email.trim(),
            role,
            generate_password: mode === 'random',
            ...(mode === 'manual' ? { password } : {}),
          },
        },
      );
      showToast('用户已创建');
      setCreatedPassword(res.initial_password);
      onCreated();
    } catch (err) {
      const message = err instanceof Error ? err.message : '创建用户失败';
      if (message.includes('中文名')) setChineseNameError(message);
      else setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[520px]" aria-label="新增用户">
        <DialogHeader>
          <DialogTitle className="text-xl">
            {createdPassword ? '用户创建成功' : '新增用户'}
          </DialogTitle>
          <DialogDescription>
            {createdPassword
              ? '请复制初始密码并安全发送给用户'
              : '填写账户信息与初始密码，创建后用户可使用该账户登录'}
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
              placeholder="请输入账户"
            />
            <TextField
              id="new-chinese-name"
              label="中文名（选填）"
              value={chineseName}
              onChange={(e) => {
                setChineseName(e.target.value);
                if (chineseNameError) setChineseNameError('');
              }}
              placeholder={CHINESE_NAME_PLACEHOLDER}
              hint={CHINESE_NAME_HINT}
              error={chineseNameError}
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
            <div className="flex flex-col gap-2">
              <span className="text-xs text-suite-text dark:text-suite-text-dark">
                角色
                <span className="ml-0.5 text-suite-danger dark:text-suite-danger-dark">*</span>
              </span>
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger id="new-user-role" aria-label="角色">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {enabledRoles.map((item) => (
                    <SelectItem key={item.code} value={item.code}>
                      {roleDisplayName(item)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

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
                placeholder="至少 8 位，含字母与数字"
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
                {loading ? '创建中…' : '确定'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default CreateUserDialog;
