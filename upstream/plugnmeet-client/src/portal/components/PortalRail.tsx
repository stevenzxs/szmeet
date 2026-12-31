import React, { useState } from 'react';
import { Logout } from '@ricons/tabler';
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
import { logoutToLogin } from '../PortalApp';
import { sidebarIconLabelClass, ThemeToggle } from '../ui';

interface PortalRailProps {
  className?: string;
}

const PortalRail: React.FC<PortalRailProps> = ({ className }) => {
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  return (
    <TooltipProvider delayDuration={120}>
      <nav
        aria-label="主导航"
        className={cn(
          'z-40 flex w-[72px] shrink-0 flex-col items-center justify-between border-r border-suite-border bg-suite-surface py-5 dark:border-suite-border-dark dark:bg-suite-surface-dark',
          className,
        )}
      >
        <div className="flex flex-col items-center">
          <Tooltip>
            <TooltipTrigger asChild>
              <a
                href="#/home"
                aria-label="云会议首页"
                className="flex h-10 w-10 items-center justify-center rounded-xl"
              >
                <img
                  src={logoAssetUrl('./assets', 'main-logo-light.png')}
                  alt=""
                  className="h-10 w-10 rounded-xl object-contain"
                />
              </a>
            </TooltipTrigger>
            <TooltipContent side="right">云会议</TooltipContent>
          </Tooltip>
        </div>

        <div className="flex flex-col gap-2">
          <ThemeToggle iconOnly={false} />
          <button
            type="button"
            aria-label="退出登录"
            title="登出"
            onClick={() => setShowLogoutConfirm(true)}
            className={cn(
              sidebarIconLabelClass,
              'h-10 cursor-pointer rounded-lg text-suite-danger transition-colors hover:bg-red-50 dark:text-suite-danger-dark dark:hover:bg-red-950/30',
            )}
          >
            <Logout aria-hidden="true" />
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
    </TooltipProvider>
  );
};

export default PortalRail;
