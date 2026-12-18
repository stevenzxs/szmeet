import React, { useState } from 'react';
import { CalendarEvent, History, Logout, Users } from '@ricons/tabler';
import { logoutToLogin } from '../PortalApp';
import { Brand, ThemeToggle } from '../ui';

interface AdminLayoutProps {
  active: 'users' | 'scheduled' | 'history';
  onSectionChange: (section: 'users' | 'scheduled' | 'history') => void;
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

const AdminLayout: React.FC<AdminLayoutProps> = ({
  active,
  onSectionChange,
  title,
  subtitle,
  actions,
  children,
}) => {
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const navItems = [
    { key: 'users', label: '用户管理', icon: Users },
    { key: 'scheduled', label: '会议预定', icon: CalendarEvent },
    { key: 'history', label: '会议历史', icon: History },
  ];
  return (
    <div
      data-admin-shell
      className="flex h-dvh flex-col overflow-hidden bg-[#F4F7FB] dark:bg-[#171A20] md:flex-row"
    >
      <div
        role="complementary"
        data-admin-sidebar
        className="flex w-full shrink-0 flex-col border-b border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#1D2129] md:h-full md:w-[220px] md:border-b-0 md:border-r md:p-6"
      >
        <div className="mb-3 md:mb-6">
          <Brand subtitle="管理后台" />
        </div>
        <nav className="flex flex-row gap-2 overflow-x-auto md:flex-1 md:flex-col">
          {navItems.map((item) => (
            <button
              type="button"
              key={item.key}
              onClick={() => onSectionChange(item.key as 'users' | 'scheduled' | 'history')}
              aria-current={active === item.key ? 'page' : undefined}
              className={`flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2.5 text-left text-sm transition md:shrink ${
                active === item.key
                  ? 'bg-[#E5F0FF] font-semibold text-[#1478F0] dark:bg-[#253B56] dark:text-[#3B8DFF]'
                  : 'text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <item.icon width={18} height={18} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="mt-3 flex flex-row gap-2 border-t border-slate-100 pt-3 dark:border-slate-800 md:mt-auto md:flex-col md:pt-4">
          <div className="flex-1 md:flex-none">
            <ThemeToggle />
          </div>
          <button
            type="button"
            onClick={() => setShowLogoutConfirm(true)}
            className="inline-flex h-10 items-center gap-2 rounded-lg px-3.5 text-left text-sm text-slate-600 transition hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800 md:w-full"
          >
            <Logout width={18} height={18} aria-hidden="true" />
            退出登录
          </button>
        </div>
      </div>

      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 md:h-full md:p-9">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-bold text-slate-900 dark:text-slate-100">{title}</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
          </div>
        </div>
        {actions}
        {children}
      </main>
      {showLogoutConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-logout-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 dark:bg-[#22262E]">
            <h2
              id="admin-logout-title"
              className="text-lg font-bold text-slate-900 dark:text-slate-100"
            >
              退出登录
            </h2>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              确定要退出当前管理员账户吗？
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm dark:border-slate-700 dark:text-slate-200"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => logoutToLogin(false)}
                className="rounded-lg bg-red-500 px-4 py-2 text-sm font-medium text-white"
              >
                确认退出
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminLayout;
