import React, { useState, useSyncExternalStore } from 'react';
import { logoutToLogin } from '../PortalApp';
import { getPortalTheme, togglePortalTheme } from '../theme';

interface PortalRailProps {
  className?: string;
}

const PortalRail: React.FC<PortalRailProps> = ({ className }) => {
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const theme = useSyncExternalStore(
    (onChange) => {
      window.addEventListener('storage', onChange);
      window.addEventListener('portal-theme-change', onChange);
      return () => {
        window.removeEventListener('storage', onChange);
        window.removeEventListener('portal-theme-change', onChange);
      };
    },
    () => getPortalTheme(),
    () => 'light',
  );
  return (
    <nav
      aria-label="主导航"
      className={`flex w-[88px] shrink-0 flex-col items-center justify-between border-r border-slate-200/80 bg-white px-[18px] py-4 dark:border-slate-800 dark:bg-[#1D2129] ${className ?? ''}`}
    >
      <a
        href="#/home"
        className="mb-8 flex h-11 w-11 items-center justify-center rounded-xl bg-[#1478F0] text-base font-bold text-white dark:bg-[#3B8DFF]"
      >
        会
      </a>
      <div className="flex flex-col items-center gap-3">
        <button
          type="button"
          aria-label="切换主题"
          onClick={() => {
            togglePortalTheme();
            window.dispatchEvent(new Event('portal-theme-change'));
          }}
          className="flex w-14 flex-col items-center gap-1 rounded-xl py-2.5 text-xs text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <span aria-hidden className="text-base">
            {theme === 'dark' ? '☾' : '☀'}
          </span>
          {theme === 'dark' ? '深色' : '浅色'}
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
