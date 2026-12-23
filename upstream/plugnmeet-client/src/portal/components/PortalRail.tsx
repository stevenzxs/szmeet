import React, { useEffect, useState } from 'react';
import { FileText, History, Logout, Settings, Video } from '@ricons/tabler';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../../components/ui/tooltip';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';
import { logoAssetUrl } from '../../helpers/logoUrls';
import { apiRequest, getSessionToken, PortalUser } from '../api';
import { logoutToLogin } from '../PortalApp';
import { ThemeToggle } from '../ui';

interface PortalRailProps {
  className?: string;
}

interface RailItem {
  key: 'meeting' | 'history' | 'minutes';
  label: string;
  icon: typeof Video;
  href: string;
}

const RAIL_ITEMS: RailItem[] = [
  { key: 'meeting', label: '会议', icon: Video, href: '#/home' },
  { key: 'history', label: '历史', icon: History, href: '#/home?tab=history' },
  { key: 'minutes', label: '纪要', icon: FileText, href: '#/home?tab=history&view=minutes' },
];

function resolveActiveItem(hash: string): RailItem['key'] {
  if (hash.includes('view=minutes')) return 'minutes';
  if (hash.includes('tab=history')) return 'history';
  return 'meeting';
}

const PortalRail: React.FC<PortalRailProps> = ({ className }) => {
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [user, setUser] = useState<PortalUser | null>(null);
  const [activeItem, setActiveItem] = useState<RailItem['key']>(() =>
    typeof window === 'undefined' ? 'meeting' : resolveActiveItem(window.location.hash),
  );

  useEffect(() => {
    const onHash = () => setActiveItem(resolveActiveItem(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!getSessionToken()) return;
    let cancelled = false;
    apiRequest<{ user: PortalUser }>('/api/v1/auth/me', { auth: true })
      .then((res) => {
        if (!cancelled) setUser(res.user);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const openSettings = () => {
    if (user?.role === 'admin') {
      window.location.hash = '#/manager';
      return;
    }
    setShowAccount(true);
  };

  return (
    <TooltipProvider delayDuration={120}>
      <nav
        aria-label="主导航"
        className={cn(
          'z-40 flex w-[72px] shrink-0 flex-col items-center justify-between border-r border-suite-border bg-suite-surface py-5 dark:border-suite-border-dark dark:bg-suite-surface-dark',
          className,
        )}
      >
        <div className="flex flex-col items-center gap-6">
          <Tooltip>
            <TooltipTrigger asChild>
              <a
                href="#/home"
                aria-label="会聚会议首页"
                className="flex h-10 w-10 items-center justify-center rounded-xl"
              >
                <img
                  src={logoAssetUrl('./assets', 'main-logo-light.png')}
                  alt=""
                  className="h-10 w-10 rounded-xl object-contain"
                />
              </a>
            </TooltipTrigger>
            <TooltipContent side="right">会聚会议</TooltipContent>
          </Tooltip>

          <div className="flex flex-col items-center gap-3">
            {RAIL_ITEMS.map((item) => {
              const active = activeItem === item.key;
              const Icon = item.icon;
              return (
                <Tooltip key={item.key}>
                  <TooltipTrigger asChild>
                    <a
                      href={item.href}
                      aria-label={item.label}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex h-11 w-11 items-center justify-center rounded-lg transition-colors',
                        active
                          ? 'bg-suite-primary-soft text-suite-primary dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark'
                          : 'text-suite-muted hover:bg-suite-subtle hover:text-suite-text dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark dark:hover:text-suite-text-dark',
                      )}
                    >
                      <Icon width={18} height={18} aria-hidden="true" />
                    </a>
                  </TooltipTrigger>
                  <TooltipContent side="right">{item.label}</TooltipContent>
                </Tooltip>
              );
            })}

            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={user?.role === 'admin' ? '管理后台' : '账户设置'}
                  onClick={openSettings}
                  className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-suite-muted transition-colors hover:bg-suite-subtle hover:text-suite-text dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark dark:hover:text-suite-text-dark"
                >
                  <Settings width={18} height={18} aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {user?.role === 'admin' ? '设置' : '账户设置'}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        <div className="flex flex-col items-center gap-2">
          <ThemeToggle className="px-2" />
          <button
            type="button"
            aria-label="退出登录"
            onClick={() => setShowLogoutConfirm(true)}
            className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-xs whitespace-nowrap text-suite-danger transition-colors hover:bg-red-50 dark:text-suite-danger-dark dark:hover:bg-red-950/30"
          >
            <Logout width={15} height={15} aria-hidden="true" />
            <span>登出</span>
          </button>
        </div>
      </nav>

      <Dialog open={showLogoutConfirm} onOpenChange={setShowLogoutConfirm}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg">退出登录</DialogTitle>
            <DialogDescription>确定要退出当前账户吗？退出后需要重新登录。</DialogDescription>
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

      <Dialog open={showAccount} onOpenChange={setShowAccount}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg">账户信息</DialogTitle>
            <DialogDescription>当前登录的会聚会议账户</DialogDescription>
          </DialogHeader>
          <dl className="flex flex-col gap-2 text-xs">
            <div className="flex justify-between rounded-md bg-suite-subtle px-3 py-2 dark:bg-suite-subtle-dark">
              <dt className="text-suite-muted dark:text-suite-muted-dark">账户名</dt>
              <dd className="font-medium">{user?.username ?? '-'}</dd>
            </div>
            <div className="flex justify-between rounded-md bg-suite-subtle px-3 py-2 dark:bg-suite-subtle-dark">
              <dt className="text-suite-muted dark:text-suite-muted-dark">邮箱</dt>
              <dd className="font-medium">{user?.email ?? '-'}</dd>
            </div>
            <div className="flex justify-between rounded-md bg-suite-subtle px-3 py-2 dark:bg-suite-subtle-dark">
              <dt className="text-suite-muted dark:text-suite-muted-dark">角色</dt>
              <dd className="font-medium">{user?.role === 'admin' ? '管理员' : '普通用户'}</dd>
            </div>
          </dl>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAccount(false)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TooltipProvider>
  );
};

export default PortalRail;
