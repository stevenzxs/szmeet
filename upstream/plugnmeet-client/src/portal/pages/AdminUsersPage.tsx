import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Ban, Check, Loader, Pencil, Plus, Trash } from '@ricons/tabler';
import { apiRequest, PortalUser } from '../api';
import CreateUserDialog from '../components/CreateUserDialog';
import AdminViewToggle from '../components/AdminViewToggle';
import AdminDataCard from '../components/admin/AdminDataCard';
import AdminFilterBar, { filterInputCls, filterLabelCls } from '../components/admin/AdminFilterBar';
import AdminPagination from '../components/admin/AdminPagination';
import TableIconButton from '../components/admin/TableIconButton';
import { useAdminViewPreference } from '../hooks/useAdminViewPreference';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';
import { ErrorBanner } from '../ui';

interface UserListResponse {
  status: boolean;
  total: number;
  page: number;
  page_size: number;
  users: PortalUser[];
}

function formatDate(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 加载反馈遮罩：保留当前行/卡片挂载，仅叠加局部半透明遮罩（UI-20261224-05 主推荐方案）。 */
const LoadingOverlay: React.FC = () => (
  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 rounded-[10px] bg-suite-surface/60 dark:bg-suite-surface-dark/60">
    <Loader
      width={18}
      height={18}
      aria-hidden="true"
      className="animate-spin text-suite-primary dark:text-suite-primary-dark"
    />
    <span role="status" className="text-xs text-suite-muted dark:text-suite-muted-dark">
      加载中…
    </span>
  </div>
);

const AdminUsersPage: React.FC<{ adminUser: PortalUser }> = ({ adminUser }) => {
  const [users, setUsers] = useState<PortalUser[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [emailFilter, setEmailFilter] = useState('');
  const [role, setRole] = useState('all');
  const [status, setStatus] = useState('all');
  const [applied, setApplied] = useState({ keyword: '', email: '', role: 'all', status: 'all' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<PortalUser | null>(null);
  const [editTarget, setEditTarget] = useState<PortalUser | null>(null);
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<'admin' | 'user'>('user');
  const [editPassword, setEditPassword] = useState('');
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PortalUser | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const { view, setView } = useAdminViewPreference('users');
  const pageSize = 10;

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
      if (applied.keyword.trim()) params.set('keyword', applied.keyword.trim());
      if (applied.status !== 'all') params.set('status', applied.status);
      if (applied.role !== 'all') params.set('role', applied.role);
      const res = await apiRequest<UserListResponse>(`/api/v1/admin/users?${params.toString()}`, {
        auth: true,
      });
      setUsers(res.users || []);
      setTotal(res.total ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载用户列表失败');
    } finally {
      setLoading(false);
    }
  }, [page, applied]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const filteredUsers = useMemo(() => {
    const em = applied.email.trim().toLowerCase();
    if (!em) return users;
    return users.filter((u) => u.email.toLowerCase().includes(em));
  }, [users, applied.email]);

  const applyFilters = () => {
    setPage(1);
    setApplied({ keyword, email: emailFilter, role, status });
  };

  const resetFilters = () => {
    setKeyword('');
    setEmailFilter('');
    setRole('all');
    setStatus('all');
    setPage(1);
    setApplied({ keyword: '', email: '', role: 'all', status: 'all' });
  };

  const toggleStatus = async () => {
    if (!confirmTarget) return;
    const next = confirmTarget.status === 'disabled' ? 'active' : 'disabled';
    try {
      await apiRequest(`/api/v1/admin/users/${confirmTarget.id}`, {
        method: 'PATCH',
        auth: true,
        body: { status: next },
      });
      setConfirmTarget(null);
      void loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新状态失败');
      setConfirmTarget(null);
    }
  };

  const openEdit = (u: PortalUser) => {
    setEditTarget(u);
    setEditEmail(u.email);
    setEditRole(u.role);
    setEditPassword('');
    setEditError('');
  };

  const closeEdit = () => {
    setEditTarget(null);
    setEditEmail('');
    setEditPassword('');
    setEditError('');
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    const pwd = editPassword.trim();
    if (pwd && (pwd.length < 8 || pwd.length > 72)) {
      setEditError('新密码长度需为 8-72 位');
      return;
    }
    setSavingEdit(true);
    setEditError('');
    try {
      await apiRequest(`/api/v1/admin/users/${editTarget.id}`, {
        method: 'PATCH',
        auth: true,
        body: { email: editEmail.trim(), role: editRole, ...(pwd ? { new_password: pwd } : {}) },
      });
      closeEdit();
      void loadUsers();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : '保存用户失败');
    } finally {
      setSavingEdit(false);
    }
  };

  const openDelete = (u: PortalUser) => {
    setDeleteTarget(u);
    setDeleteError('');
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await apiRequest(`/api/v1/admin/users/${deleteTarget.id}`, {
        method: 'DELETE',
        auth: true,
      });
      setDeleteTarget(null);
      // 当前页删空且非第 1 页时回退一页，否则原地刷新（搜索态结果自然清空）。
      if (page > 1 && filteredUsers.length === 1) setPage(page - 1);
      else void loadUsers();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : '删除用户失败');
    } finally {
      setDeleting(false);
    }
  };

  const statusText = (u: PortalUser) => (u.status === 'disabled' ? '已禁用' : '正常');
  const roleText = (u: PortalUser) => (u.role === 'admin' ? '管理员' : '普通用户');

  return (
    <div className="flex flex-col gap-[18px]">
      <AdminFilterBar onSearch={applyFilters} onReset={resetFilters} searchLabel="搜索用户">
        <label htmlFor="user-kw" className={filterLabelCls}>
          用户
        </label>
        <Input
          id="user-kw"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="请输入关键词"
          className={cnFilterWidth('max-sm:w-full sm:w-[170px]')}
        />
        <label htmlFor="user-email" className={filterLabelCls}>
          邮箱
        </label>
        <Input
          id="user-email"
          value={emailFilter}
          onChange={(e) => setEmailFilter(e.target.value)}
          placeholder="请输入邮箱"
          className={cnFilterWidth('max-sm:w-full sm:w-[170px]')}
        />
        <span className={filterLabelCls}>角色</span>
        <Select value={role} onValueChange={setRole}>
          <SelectTrigger aria-label="角色筛选" className="max-sm:w-full sm:w-[110px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部</SelectItem>
            <SelectItem value="admin">管理员</SelectItem>
            <SelectItem value="user">普通用户</SelectItem>
          </SelectContent>
        </Select>
        <span className={filterLabelCls}>状态</span>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger aria-label="状态筛选" className="max-sm:w-full sm:w-[110px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部</SelectItem>
            <SelectItem value="active">正常</SelectItem>
            <SelectItem value="disabled">已禁用</SelectItem>
          </SelectContent>
        </Select>
      </AdminFilterBar>

      <ErrorBanner message={error} />

      <AdminDataCard
        action={
          <Button onClick={() => setShowCreate(true)}>
            <Plus width={15} height={15} aria-hidden="true" />
            新增用户
          </Button>
        }
        toolbar={<AdminViewToggle value={view} onChange={setView} label="用户列表显示方式" />}
        footer={
          <AdminPagination total={total} page={page} pageSize={pageSize} onPageChange={setPage} />
        }
      >
        <div className="relative" aria-busy={loading}>
          {view === 'table' ? (
            <Table>
              <caption className="sr-only">用户账户列表</caption>
              <TableHeader>
                <TableRow className="h-12 border-b-0 hover:bg-transparent">
                  <TableHead>账户</TableHead>
                  <TableHead>邮箱</TableHead>
                  <TableHead>角色</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>注册时间</TableHead>
                  <TableHead>操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!loading && filteredUsers.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="h-24 text-center text-suite-muted dark:text-suite-muted-dark"
                    >
                      暂无匹配用户
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredUsers.map((u) => {
                    const isSelf = u.id === adminUser.id;
                    const disabled = u.status === 'disabled';
                    return (
                      <TableRow key={u.id}>
                        <TableCell className="font-medium">
                          {u.username}
                          {isSelf ? '（我）' : ''}
                        </TableCell>
                        <TableCell>{u.email}</TableCell>
                        <TableCell>{roleText(u)}</TableCell>
                        <TableCell>
                          <span
                            className={
                              disabled
                                ? 'text-suite-danger dark:text-suite-danger-dark'
                                : 'text-suite-text dark:text-suite-text-dark'
                            }
                          >
                            {statusText(u)}
                          </span>
                        </TableCell>
                        <TableCell>{formatDate(u.created_at)}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <TableIconButton
                              label={`编辑用户 ${u.username}`}
                              icon={Pencil}
                              onClick={() => openEdit(u)}
                            />
                            {!isSelf && (
                              <>
                                <TableIconButton
                                  label={`${disabled ? '启用' : '禁用'}用户 ${u.username}`}
                                  icon={disabled ? Check : Ban}
                                  onClick={() => setConfirmTarget(u)}
                                />
                                <TableIconButton
                                  label={`删除用户 ${u.username}`}
                                  icon={Trash}
                                  danger
                                  onClick={() => openDelete(u)}
                                />
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          ) : (
            <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
              {!loading && filteredUsers.length === 0 ? (
                <p className="py-8 text-center text-xs text-suite-muted sm:col-span-2 xl:col-span-3 dark:text-suite-muted-dark">
                  暂无匹配用户
                </p>
              ) : (
                filteredUsers.map((u) => {
                  const isSelf = u.id === adminUser.id;
                  const disabled = u.status === 'disabled';
                  return (
                    <article
                      key={u.id}
                      className="flex min-w-0 flex-col gap-2.5 rounded-[10px] border border-suite-border bg-suite-surface p-4 dark:border-suite-border-dark dark:bg-suite-surface-dark"
                    >
                      <div className="flex h-[30px] items-center justify-between gap-2">
                        <h2 className="truncate text-sm text-suite-text dark:text-suite-text-dark">
                          {u.username}
                          {isSelf ? '（我）' : ''}
                        </h2>
                        <div className="flex items-center gap-1">
                          <TableIconButton
                            label={`编辑用户 ${u.username}`}
                            icon={Pencil}
                            onClick={() => openEdit(u)}
                          />
                          {!isSelf && (
                            <>
                              <TableIconButton
                                label={`${disabled ? '启用' : '禁用'}用户 ${u.username}`}
                                icon={disabled ? Check : Ban}
                                onClick={() => setConfirmTarget(u)}
                              />
                              <TableIconButton
                                label={`删除用户 ${u.username}`}
                                icon={Trash}
                                danger
                                onClick={() => openDelete(u)}
                              />
                            </>
                          )}
                        </div>
                      </div>
                      <dl className="flex flex-col gap-[7px]">
                        <div className="flex h-[26px] items-center justify-between gap-2 rounded-[5px] bg-suite-subtle px-2 dark:bg-suite-subtle-dark">
                          <dt className="shrink-0 text-suite-muted dark:text-suite-muted-dark">
                            邮箱
                          </dt>
                          <dd className="truncate font-medium">{u.email}</dd>
                        </div>
                        <div className="flex h-[26px] items-center justify-between rounded-[5px] bg-suite-subtle px-2 dark:bg-suite-subtle-dark">
                          <dt className="text-suite-muted dark:text-suite-muted-dark">角色</dt>
                          <dd className="font-medium">{roleText(u)}</dd>
                        </div>
                        <div className="flex h-[26px] items-center justify-between rounded-[5px] bg-suite-subtle px-2 dark:bg-suite-subtle-dark">
                          <dt className="text-suite-muted dark:text-suite-muted-dark">状态</dt>
                          <dd
                            className={
                              disabled
                                ? 'font-medium text-suite-danger dark:text-suite-danger-dark'
                                : 'font-medium text-suite-success dark:text-suite-success-dark'
                            }
                          >
                            {statusText(u)}
                          </dd>
                        </div>
                        <div className="flex h-[26px] items-center justify-between rounded-[5px] bg-suite-subtle px-2 dark:bg-suite-subtle-dark">
                          <dt className="text-suite-muted dark:text-suite-muted-dark">注册时间</dt>
                          <dd className="font-medium">{formatDate(u.created_at)}</dd>
                        </div>
                      </dl>
                    </article>
                  );
                })
              )}
            </div>
          )}
          {loading && <LoadingOverlay />}
        </div>
      </AdminDataCard>

      {showCreate && (
        <CreateUserDialog onClose={() => setShowCreate(false)} onCreated={() => void loadUsers()} />
      )}

      <Dialog
        open={Boolean(confirmTarget)}
        onOpenChange={(open) => !open && setConfirmTarget(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg">
              {confirmTarget?.status === 'disabled' ? '启用账户' : '禁用账户'}
            </DialogTitle>
            <DialogDescription>
              确定要{confirmTarget?.status === 'disabled' ? '启用' : '禁用'}账户{' '}
              <strong>{confirmTarget?.username}</strong> 吗？
              {confirmTarget?.status !== 'disabled' && ' 禁用后该用户将无法登录。'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmTarget(null)}>
              取消
            </Button>
            <Button variant="destructive" onClick={toggleStatus}>
              {confirmTarget?.status === 'disabled' ? '确认启用' : '确认禁用'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(editTarget)} onOpenChange={(open) => !open && closeEdit()}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg">编辑用户 · {editTarget?.username}</DialogTitle>
            <DialogDescription>修改账户邮箱、角色，或设置新密码（选填）</DialogDescription>
          </DialogHeader>
          <form onSubmit={saveEdit} className="flex flex-col gap-4">
            <ErrorBanner message={editError} />
            <div className="flex flex-col gap-2">
              <label
                htmlFor="edit-user-email"
                className="text-xs text-suite-text dark:text-suite-text-dark"
              >
                邮箱
              </label>
              <Input
                id="edit-user-email"
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                placeholder="name@example.com"
              />
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-xs text-suite-text dark:text-suite-text-dark">角色</span>
              <Select value={editRole} onValueChange={(v) => setEditRole(v as 'admin' | 'user')}>
                <SelectTrigger id="edit-user-role" aria-label="角色">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">管理员</SelectItem>
                  <SelectItem value="user">普通用户</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-2">
              <label
                htmlFor="edit-user-password"
                className="text-xs text-suite-text dark:text-suite-text-dark"
              >
                新密码（选填）
              </label>
              <Input
                id="edit-user-password"
                type="text"
                aria-label="新密码（选填）"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                placeholder="留空则不修改密码"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeEdit}>
                取消
              </Button>
              <Button type="submit" disabled={savingEdit}>
                {savingEdit ? '保存中…' : '保存'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg">删除用户</DialogTitle>
            <DialogDescription>
              确定要删除用户 {deleteTarget?.username} 吗？删除后该账号将无法登录且不可恢复。
            </DialogDescription>
          </DialogHeader>
          <ErrorBanner message={deleteError} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              取消
            </Button>
            <Button variant="destructive" disabled={deleting} onClick={confirmDelete}>
              {deleting ? '删除中…' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

function cnFilterWidth(extra: string): string {
  return `${filterInputCls} ${extra}`;
}

export default AdminUsersPage;
