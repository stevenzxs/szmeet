import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest, PortalUser } from '../api';
import CreateUserDialog from '../components/CreateUserDialog';
import AdminViewToggle from '../components/AdminViewToggle';
import { useAdminViewPreference } from '../hooks/useAdminViewPreference';
import { ErrorBanner, PrimaryButton, SecondaryButton } from '../ui';

interface UserListResponse {
  status: boolean;
  total: number;
  page: number;
  page_size: number;
  users: PortalUser[];
}

const AdminUsersPage: React.FC<{ adminUser: PortalUser }> = ({ adminUser }) => {
  const [users, setUsers] = useState<PortalUser[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<PortalUser | null>(null);
  const [resetTarget, setResetTarget] = useState<PortalUser | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const { view, setView } = useAdminViewPreference('users');
  const pageSize = 20;

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
      if (keyword.trim()) params.set('keyword', keyword.trim());
      if (status) params.set('status', status);
      const res = await apiRequest<UserListResponse>(`/api/v1/admin/users?${params.toString()}`, {
        auth: true,
      });
      setUsers(res.users);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载用户列表失败');
    } finally {
      setLoading(false);
    }
  }, [page, keyword, status]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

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

  const resetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (newPassword.length < 8 || newPassword.length > 72) {
      setError('新密码长度需为 8-72 位');
      return;
    }
    try {
      await apiRequest(`/api/v1/admin/users/${resetTarget.id}`, {
        method: 'PATCH',
        auth: true,
        body: { new_password: newPassword },
      });
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '重置密码失败');
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <>
      <ErrorBanner message={error} />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <input
            aria-label="搜索账户或邮箱"
            value={keyword}
            onChange={(e) => {
              setPage(1);
              setKeyword(e.target.value);
            }}
            placeholder="搜索账户或邮箱…"
            className="h-10 w-full max-w-64 rounded-lg border border-slate-200 bg-white px-3.5 text-sm outline-none focus:border-[#1478F0] dark:border-slate-700 dark:bg-[#22262E] dark:text-slate-100"
          />
          <select
            aria-label="状态筛选"
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none dark:border-slate-700 dark:bg-[#22262E] dark:text-slate-100"
          >
            <option value="">全部状态</option>
            <option value="active">正常</option>
            <option value="disabled">已禁用</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AdminViewToggle value={view} onChange={setView} label="用户列表显示方式" />
          <PrimaryButton type="button" onClick={() => setShowCreate(true)}>
            ＋ 新增用户
          </PrimaryButton>
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-slate-100 bg-white shadow-sm dark:border-slate-800 dark:bg-[#22262E]">
        {view === 'table' ? (
          <div className="overflow-x-auto rounded-xl">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">用户账户列表</caption>
              <thead className="border-b border-slate-100 bg-slate-50/60 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3.5">账户</th>
                  <th className="px-5 py-3.5">邮箱</th>
                  <th className="px-5 py-3.5">角色</th>
                  <th className="px-5 py-3.5">状态</th>
                  <th className="px-5 py-3.5">注册时间</th>
                  <th className="px-5 py-3.5">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-slate-400">
                      加载中…
                    </td>
                  </tr>
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-slate-400">
                      暂无匹配用户
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} className="text-slate-700 dark:text-slate-200">
                      <td className="px-5 py-3.5 font-medium">
                        {u.username}
                        {u.id === adminUser.id ? '（我）' : ''}
                      </td>
                      <td className="px-5 py-3.5 text-slate-500 dark:text-slate-400">{u.email}</td>
                      <td className="px-5 py-3.5">{u.role === 'admin' ? '管理员' : '普通用户'}</td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-medium ${u.status === 'disabled' ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${u.status === 'disabled' ? 'bg-red-500' : 'bg-emerald-500'}`}
                          />
                          {u.status === 'disabled' ? '已禁用' : '正常'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500 dark:text-slate-400">
                        {u.created_at
                          ? new Date(u.created_at).toLocaleString('zh-CN', { hour12: false })
                          : '-'}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3 text-xs">
                          <button
                            type="button"
                            onClick={() => setConfirmTarget(u)}
                            aria-label={`${u.status === 'disabled' ? '启用' : '禁用'}用户 ${u.username}`}
                            className={
                              u.status === 'disabled'
                                ? 'text-emerald-600 hover:underline'
                                : 'text-red-500 hover:underline'
                            }
                          >
                            {u.status === 'disabled' ? '启用' : '禁用'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setResetTarget(u)}
                            className="text-[#1478F0] hover:underline dark:text-[#3B8DFF]"
                          >
                            重置密码
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {loading ? (
              <p className="py-8 text-center text-sm text-slate-400 sm:col-span-2 xl:col-span-3">
                加载中…
              </p>
            ) : users.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-400 sm:col-span-2 xl:col-span-3">
                暂无匹配用户
              </p>
            ) : (
              users.map((u) => (
                <article
                  key={u.id}
                  className="min-w-0 rounded-lg border border-slate-100 p-4 dark:border-slate-700"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h2 className="break-all font-semibold text-slate-900 dark:text-slate-100">
                      {u.username}
                      {u.id === adminUser.id ? '（我）' : ''}
                    </h2>
                    <span
                      className={`text-xs ${u.status === 'disabled' ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}`}
                    >
                      {u.status === 'disabled' ? '已禁用' : '正常'}
                    </span>
                  </div>
                  <dl className="mt-3 space-y-2 text-sm">
                    <div>
                      <dt className="text-xs text-slate-500">邮箱</dt>
                      <dd className="break-all text-slate-700 dark:text-slate-200">{u.email}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">角色</dt>
                      <dd>{u.role === 'admin' ? '管理员' : '普通用户'}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">注册时间</dt>
                      <dd className="text-right text-xs">
                        {u.created_at
                          ? new Date(u.created_at).toLocaleString('zh-CN', { hour12: false })
                          : '-'}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-4 flex gap-4 border-t border-slate-100 pt-3 text-xs dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => setConfirmTarget(u)}
                      className={u.status === 'disabled' ? 'text-emerald-600' : 'text-red-500'}
                    >
                      {u.status === 'disabled' ? '启用' : '禁用'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setResetTarget(u)}
                      className="text-[#1478F0] dark:text-[#3B8DFF]"
                    >
                      重置密码
                    </button>
                  </div>
                </article>
              ))
            )}
          </div>
        )}
        <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span>共 {total} 个用户</span>
          <div className="flex items-center gap-2">
            <SecondaryButton
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="h-8 px-3 text-xs"
            >
              上一页
            </SecondaryButton>
            <span>
              {page} / {totalPages}
            </span>
            <SecondaryButton
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="h-8 px-3 text-xs"
            >
              下一页
            </SecondaryButton>
          </div>
        </div>
      </div>
      <p className="mt-8 text-xs text-slate-500 dark:text-slate-400">管理员 · 系统管理</p>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        切换用户管理、会议预定、会议历史时，仅更新主内容区，侧栏与后台框架保持稳定
      </p>

      {showCreate && (
        <CreateUserDialog onClose={() => setShowCreate(false)} onCreated={() => void loadUsers()} />
      )}

      {confirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 dark:bg-[#22262E]">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {confirmTarget.status === 'disabled' ? '启用账户' : '禁用账户'}
            </h2>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              确定要{confirmTarget.status === 'disabled' ? '启用' : '禁用'}账户{' '}
              <strong>{confirmTarget.username}</strong> 吗？
              {confirmTarget.status !== 'disabled' && ' 禁用后该用户将无法登录。'}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <SecondaryButton type="button" onClick={() => setConfirmTarget(null)}>
                取消
              </SecondaryButton>
              <PrimaryButton type="button" onClick={toggleStatus}>
                {confirmTarget.status === 'disabled' ? '确认启用' : '确认禁用'}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}

      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={resetPassword}
            className="w-full max-w-sm rounded-2xl bg-white p-6 dark:bg-[#22262E]"
          >
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              重置密码 · {resetTarget.username}
            </h2>
            <input
              aria-label="新密码"
              type="text"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="输入 8-72 位新密码"
              className="mt-4 h-11 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-[#1478F0] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <div className="mt-5 flex justify-end gap-2">
              <SecondaryButton
                type="button"
                onClick={() => {
                  setResetTarget(null);
                  setNewPassword('');
                }}
              >
                取消
              </SecondaryButton>
              <PrimaryButton type="submit">确认重置</PrimaryButton>
            </div>
          </form>
        </div>
      )}
    </>
  );
};

export default AdminUsersPage;
