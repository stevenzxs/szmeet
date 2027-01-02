import React, { useState } from 'react';
import {
  CalendarEvent,
  History,
  LayoutSidebar,
  Lock,
  Logout,
  Settings,
  ShieldCheck,
  Users,
} from '@ricons/tabler';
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
import type { AdminNavItem } from '../adminMenus';
import { logoutToLogin } from '../PortalApp';
import type { ManagerSection } from '../route';
import { Brand, sidebarIconLabelClass, ThemeToggle } from '../ui';

interface AdminLayoutProps {
  active: ManagerSection | null;
  navItems: AdminNavItem[];
  navLoading?: boolean;
  onSectionChange: (section: ManagerSection) => void;
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

const sectionIcons: Record<ManagerSection, typeof Users> = {
  users: Users,
  scheduled: CalendarEvent,
  permissions: ShieldCheck,
  menus: LayoutSidebar,
  history: History,
  settings: Settings,
};

const AdminLayout: React.FC<AdminLayoutProps> = ({
  active,
  navItems,
  navLoading = false,
  onSectionChange,
  title,
  subtitle,
  actions,
  children,
}) => {
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const currentNav = navItems.find((item) => item.section === active);
  const currentTitle = currentNav?.name || title || '管理后台';
  const hasNoMenus = !navLoading && navItems.length === 0;
  const logoutButton = (
    <button
      type="button"
      aria-label="退出登录"
      onClick={() => setShowLogoutConfirm(true)}
      className={cn(
        sidebarIconLabelClass,
        'h-10 cursor-pointer rounded-lg text-suite-danger transition-colors hover:bg-red-50 dark:text-suite-danger-dark dark:hover:bg-red-950/30',
      )}
    >
      <Logout aria-hidden="true" />
      <span>登出</span>
    </button>
  );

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
              <ThemeToggle iconOnly={false} syncServerTheme />
              {logoutButton}
            </div>
          </div>

          <nav
            aria-label="管理后台菜单"
            className="flex flex-row gap-2 overflow-x-auto md:flex-1 md:flex-col"
          >
            {navLoading ? (
              <div className="flex w-full flex-row gap-2 md:flex-col" aria-hidden="true">
                {[0, 1, 2].map((index) => (
                  <div
                    key={index}
                    className="h-11 min-w-[96px] animate-pulse rounded-lg bg-suite-subtle dark:bg-suite-subtle-dark"
                  />
                ))}
              </div>
            ) : (
              navItems.map((item) => {
                const Icon = sectionIcons[item.section];
                const isActive = active === item.section;
                return (
                  <button
                    type="button"
                    key={item.key}
                    onClick={() => onSectionChange(item.section)}
                    aria-current={isActive ? 'page' : undefined}
                    className={cn(
                      sidebarIconLabelClass,
                      'h-11 min-w-max cursor-pointer rounded-lg text-left transition-colors',
                      isActive
                        ? 'bg-suite-primary-soft text-suite-primary dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark'
                        : 'text-suite-muted hover:bg-suite-subtle hover:text-suite-text dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark dark:hover:text-suite-text-dark',
                    )}
                  >
                    <Icon aria-hidden="true" />
                    <span>{item.name}</span>
                  </button>
                );
              })
            )}
          </nav>

          <div className="mt-auto hidden flex-col gap-1 md:flex">
            <ThemeToggle iconOnly={false} syncServerTheme />
            {logoutButton}
          </div>
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-suite-border bg-suite-surface px-6 dark:border-suite-border-dark dark:bg-suite-surface-dark">
            <div className="flex min-w-0 items-center gap-2 text-xs">
              <h1 className="truncate font-normal text-suite-text dark:text-suite-text-dark">
                {hasNoMenus ? '管理后台' : currentTitle}
              </h1>
              <span className="sr-only">{subtitle}</span>
            </div>
            {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
          </header>

          <main className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 md:p-6">
            {hasNoMenus ? (
              <div
                role="status"
                className="flex min-h-full flex-col items-center justify-center gap-3 text-center"
              >
                <span
                  aria-hidden="true"
                  className="flex h-12 w-12 items-center justify-center rounded-full bg-suite-subtle text-suite-muted dark:bg-suite-subtle-dark dark:text-suite-muted-dark"
                >
                  <Lock width={22} height={22} />
                </span>
                <h2 className="text-sm font-medium text-suite-text dark:text-suite-text-dark">
                  暂无可访问的管理菜单
                </h2>
                <p className="text-xs text-suite-muted dark:text-suite-muted-dark">
                  请联系管理员为您的角色分配菜单权限。
                </p>
              </div>
            ) : (
              children
            )}
          </main>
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
