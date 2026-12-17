import React, { useState } from 'react';
import { logoutToLogin } from '../PortalApp';
import { togglePortalTheme } from '../theme';

interface PortalRailProps {
  isAdmin?: boolean;
  active?: 'home' | 'history' | 'admin';
}

const PortalRail: React.FC<PortalRailProps> = ({ isAdmin, active = 'home' }) => {
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const items = [
    { key: 'home', label: '会议', href: '#/home', icon: '▣', show: true },
    { key: 'history', label: '历史', href: '#/home?tab=history', icon: '◷', show: true },
    { key: 'admin', label: '后台', href: '#/admin/users', icon: '⚙', show: Boolean(isAdmin) },
  ];
  return (
    <nav
      aria-label="主导航"
      className="flex w-[76px] shrink-0 flex-col items-center border-r border-slate-200/80 bg-white py-4 dark:border-slate-800 dark:bg-[#1D2129]"
    >
      <a
        href="#/home"
        className="mb-8 flex h-11 w-11 items-center justify-center rounded-xl bg-[#1478F0] text-base font-bold text-white dark:bg-[#3B8DFF]"
      >
        会
      </a>
      <div className="flex flex-1 flex-col items-center gap-3">
        {items
          .filter((i) => i.show)
          .map((item) => {
            const isActive = active === item.key;
            return (
              <a
                key={item.key}
                href={item.href}
                aria-label={item.key === 'admin' ? '管理后台' : item.label}
                className={`flex w-14 flex-col items-center gap-1 rounded-xl py-2.5 text-xs transition ${
                  isActive
                    ? 'bg-[#E5F0FF] font-semibold text-[#1478F0] dark:bg-[#253B56] dark:text-[#3B8DFF]'
                    : 'text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                <span aria-hidden className="text-base">
                  {item.icon}
                </span>
                {item.label}
              </a>
            );
          })}
      </div>
      <div className="flex flex-col items-center gap-3">
        <button
          type="button"
          aria-label="切换主题"
          onClick={() => togglePortalTheme()}
          className="flex w-14 flex-col items-center gap-1 rounded-xl py-2.5 text-xs text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <span aria-hidden className="text-base">
            ☾
          </span>
          主题
        </button>
        <button
          type="button"
          aria-label="退出登录"
          onClick={() => setShowLogoutConfirm(true)}
          className="flex w-14 flex-col items-center gap-1 rounded-xl py-2.5 text-xs text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <span aria-hidden className="text-base">
            ↪
          </span>
          登出
        </button>
      </div>
      {showLogoutConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="portal-logout-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 dark:bg-[#22262E]">
            <h2
              id="portal-logout-title"
              className="text-lg font-bold text-slate-900 dark:text-slate-100"
            >
              退出登录
            </h2>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              确定要退出当前账户吗？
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
    </nav>
  );
};

export default PortalRail;
