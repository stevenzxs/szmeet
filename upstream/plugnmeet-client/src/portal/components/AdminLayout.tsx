import React, { useEffect, useState } from 'react';
import { apiRequest, PortalUser } from '../api';
import { logoutToLogin } from '../PortalApp';
import { Brand, ThemeToggle } from '../ui';

export function useAdminUser(): PortalUser | null {
  const [me, setMe] = useState<PortalUser | null>(null);
  useEffect(() => {
    apiRequest<{ user: PortalUser }>('/api/v1/auth/me', { auth: true })
      .then((res) => {
        if (res.user.role !== 'admin') {
          window.location.hash = '#/home';
          return;
        }
        setMe(res.user);
      })
      .catch(() => {});
  }, []);
  return me;
}

interface AdminLayoutProps {
  active: 'users' | 'scheduled' | 'history';
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

const AdminLayout: React.FC<AdminLayoutProps> = ({ active, title, subtitle, actions, children }) => {
  const navItems = [
    { key: 'users', label: '用户管理', href: '#/admin/users' },
    { key: 'scheduled', label: '会议预定', href: '#/admin/scheduled' },
    { key: 'history', label: '会议历史', href: '#/admin/history' },
  ];
  return (
    <div className="flex min-h-screen bg-[#F4F7FB] dark:bg-[#171A20]">
      <div role="complementary" className="flex w-56 shrink-0 flex-col gap-2 border-r border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-[#1D2129]">
        <div className="mb-6">
          <Brand subtitle="管理后台" />
        </div>
        {navItems.map((item) => (
          <a
            key={item.key}
            href={item.href}
            className={`rounded-lg px-3.5 py-2.5 text-sm transition ${
              active === item.key
                ? 'bg-[#E5F0FF] font-semibold text-[#1478F0] dark:bg-[#253B56] dark:text-[#3B8DFF]'
                : 'text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {item.label}
          </a>
        ))}
        <a href="#/home" className="mt-2 rounded-lg px-3.5 py-2.5 text-sm text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800">
          ← 返回会议首页
        </a>
      </div>

      <main className="min-w-0 flex-1 p-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">{title}</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <button
              type="button"
              onClick={logoutToLogin}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              退出登录
            </button>
          </div>
        </div>
        {actions}
        {children}
      </main>
    </div>
  );
};

export default AdminLayout;
