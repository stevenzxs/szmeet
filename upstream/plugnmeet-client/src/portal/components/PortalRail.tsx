import React from 'react';
import { logoutToLogin } from '../PortalApp';
import { togglePortalTheme } from '../theme';

interface PortalRailProps {
  isAdmin?: boolean;
  active?: 'home' | 'history' | 'admin';
}

const PortalRail: React.FC<PortalRailProps> = ({ isAdmin, active = 'home' }) => {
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
      <a href="#/home" className="mb-8 flex h-11 w-11 items-center justify-center rounded-xl bg-[#1478F0] text-base font-bold text-white dark:bg-[#3B8DFF]">
        会
      </a>
      <div className="flex flex-1 flex-col items-center gap-3">
        {items.filter((i) => i.show).map((item) => {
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
              <span aria-hidden className="text-base">{item.icon}</span>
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
          <span aria-hidden className="text-base">☾</span>
          主题
        </button>
        <button
          type="button"
          aria-label="退出登录"
          onClick={logoutToLogin}
          className="flex w-14 flex-col items-center gap-1 rounded-xl py-2.5 text-xs text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <span aria-hidden className="text-base">↪</span>
          登出
        </button>
      </div>
    </nav>
  );
};

export default PortalRail;
