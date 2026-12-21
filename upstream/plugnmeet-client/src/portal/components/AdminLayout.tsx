import React, { useState } from 'react';
import { CalendarEvent, History, LayoutSidebar, Logout, Settings, ShieldCheck, Users } from '@ricons/tabler';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { TooltipProvider } from '../../components/ui/tooltip';
import { cn } from '../../lib/utils';
import { logoutToLogin } from '../PortalApp';
import type { ManagerSection } from '../route';
import { Brand, ThemeToggle } from '../ui';

interface AdminLayoutProps {
  active: ManagerSection;
  onSectionChange: (section: ManagerSection) => void;
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

const navItems = [
  { key: 'users', label: '用户管理', icon: Users },
  { key: 'scheduled', label: '会议预定', icon: CalendarEvent },
  { key: 'permissions', label: '权限管理', icon: ShieldCheck },
  { key: 'menus', label: '菜单管理', icon: LayoutSidebar },
  { key: 'history', label: '会议历史', icon: History },
  { key: 'settings', label: '系统管理', icon: Settings },
] as const;

const AdminLayout: React.FC<AdminLayoutProps> = ({
  active,
  onSectionChange,
  title,
  subtitle,
  actions,
  children,
}) => {
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  return (
    <TooltipProvider delayDuration={120}>
      <div
        data-admin-shell
        className="flex h-dvh flex-col overflow-hidden bg-suite-bg dark:bg-suite-bg-dark md:flex-row"
      >
        <div
          role="complementary"
          data-admin-sidebar
          className="flex w-full shrink-0 flex-col border-b border-suite-border bg-suite-surface p-4 dark:border-suite-border-dark dark:bg-suite-surface-dark md:h-full md:w-[160px] md:border-b-0 md:border-r"
        >
          <div className="mb-4 flex items-center justify-between md:mb-6 md:block">
            <Brand />
            <div className="flex items-center gap-1 md:hidden">
              <ThemeToggle />
              <button
                type="button"
                aria-label="退出登录"
                onClick={() => setShowLogoutConfirm(true)}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg px-2 text-xs text-suite-danger dark:text-suite-danger-dark"
              >
                <Logout width={15} height={15} aria-hidden="true" />
                登出
              </button>
            </div>
          </div>

          <nav
            aria-label="管理后台菜单"
            className="flex flex-row gap-2 overflow-x-auto md:flex-1 md:flex-col"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = active === item.key;
              return (
                <button
                  type="button"
                  key={item.key}
                  onClick={() => onSectionChange(item.key)}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'flex h-11 shrink-0 cursor-pointer items-center gap-3 rounded-lg px-3 text-left text-xs whitespace-nowrap transition-colors',
                    isActive
                      ? 'bg-suite-primary-soft text-suite-primary dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark'
                      : 'text-suite-muted hover:bg-suite-subtle hover:text-suite-text dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark dark:hover:text-suite-text-dark',
                  )}
                >
                  <Icon width={17} height={17} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="mt-auto hidden flex-col items-start gap-1 md:flex">
            <ThemeToggle className="px-2" />
            <button
              type="button"
              aria-label="退出登录"
              onClick={() => setShowLogoutConfirm(true)}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs text-suite-danger transition-colors hover:bg-red-50 dark:text-suite-danger-dark dark:hover:bg-red-950/30"
            >
              <Logout width={15} height={15} aria-hidden="true" />
              登出
            </button>
          </div>
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-suite-border bg-suite-surface px-6 dark:border-suite-border-dark dark:bg-suite-surface-dark">
            <div className="flex min-w-0 items-center gap-2 text-xs">
              <span className="shrink-0 text-suite-muted dark:text-suite-muted-dark">
                系统管理 /
              </span>
              <h1 className="truncate font-normal text-suite-text dark:text-suite-text-dark">
                {title}
              </h1>
              <span className="sr-only">{subtitle}</span>
            </div>
            {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
          </header>

          <main className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 md:p-6">{children}</main>
        </div>

        <Dialog open={showLogoutConfirm} onOpenChange={setShowLogoutConfirm}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="text-lg">退出登录</DialogTitle>
              <DialogDescription>确定要退出当前管理员账户吗？</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowLogoutConfirm(false)}>
                取消
              </Button>
              <Button variant="destructive" onClick={() => logoutToLogin(false)}>
                确认退出
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  );
};

export default AdminLayout;
