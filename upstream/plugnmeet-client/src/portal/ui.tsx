import React from 'react';
import { AlertCircle, Moon, Sun } from '@ricons/tabler';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { Input } from '../components/ui/input';
import { cn } from '../lib/utils';
import { logoAssetUrl } from '../helpers/logoUrls';
import { updateTheme } from './systemSettings';
import { useAdminPermissions } from './adminSession';
import { usePortalTheme } from './theme';

export const sidebarIconLabelClass =
  'portal-sidebar-icon-label inline-flex shrink-0 items-center justify-start gap-[6px] px-2 whitespace-nowrap [&>svg]:size-4 [&>svg]:shrink-0 [&>span]:text-xs';

export const ThemeToggle: React.FC<{
  className?: string;
  iconOnly?: boolean;
  /** 仅管理后台外壳传 true：本地即时切换的同时持久化到后端主题接口。 */
  syncServerTheme?: boolean;
}> = ({ className, iconOnly = true, syncServerTheme = false }) => {
  const [theme, setTheme] = usePortalTheme();
  const { can } = useAdminPermissions();
  const dark = theme === 'dark';
  return (
    <button
      type="button"
      aria-label={dark ? '切换为浅色主题' : '切换为深色主题'}
      onClick={() => {
        const next = dark ? 'light' : 'dark';
        setTheme(next);
        if (syncServerTheme && can('settings:update')) {
          // 失败不阻断本地切换（本地已是即时真值），避免未捕获 Promise 报错。
          void updateTheme(next).catch(() => undefined);
        }
      }}
      className={cn(
        'inline-flex h-10 shrink-0 cursor-pointer items-center rounded-lg text-suite-muted transition-colors hover:bg-suite-subtle hover:text-suite-text dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark dark:hover:text-suite-text-dark',
        iconOnly ? 'w-10 justify-center' : sidebarIconLabelClass,
        className,
      )}
    >
      {dark ? (
        <Sun width={16} height={16} aria-hidden="true" />
      ) : (
        <Moon width={16} height={16} aria-hidden="true" />
      )}
      {!iconOnly && <span>{dark ? '浅色' : '深色'}</span>}
    </button>
  );
};

export const Brand: React.FC<{ subtitle?: string; className?: string }> = ({
  subtitle = 'MEETING SUITE',
  className,
}) => (
  <div className={cn('flex items-center gap-3', className)}>
    <img
      src={logoAssetUrl('./assets', 'main-logo-light.png')}
      alt=""
      className="h-10 w-10 shrink-0 rounded-xl object-contain"
    />
    <div className="flex min-w-0 flex-col gap-0.5">
      <div className="text-lg leading-tight font-bold text-suite-text dark:text-suite-text-dark">
        云会议
      </div>
      {subtitle && (
        <div className="text-xs leading-tight font-medium tracking-wide text-suite-muted dark:text-suite-muted-dark">
          {subtitle}
        </div>
      )}
    </div>
  </div>
);

export const TextField: React.FC<
  {
    label: string;
    required?: boolean;
    error?: string;
    hint?: string;
  } & React.InputHTMLAttributes<HTMLInputElement>
> = ({ label, required, error, hint, id, className, ...props }) => (
  <div className="flex flex-col gap-2">
    <label htmlFor={id} className="text-xs text-suite-text dark:text-suite-text-dark">
      {label}
      {required && <span className="ml-0.5 text-suite-danger dark:text-suite-danger-dark">*</span>}
    </label>
    <Input
      id={id}
      aria-invalid={error ? true : undefined}
      className={cn(
        'h-12',
        error && 'border-suite-danger dark:border-suite-danger-dark',
        className,
      )}
      {...props}
    />
    {hint && !error && (
      <p className="text-xs text-suite-muted dark:text-suite-muted-dark">{hint}</p>
    )}
    {error && <p className="text-xs text-suite-danger dark:text-suite-danger-dark">{error}</p>}
  </div>
);

export const CheckboxField: React.FC<{
  id: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: React.ReactNode;
  className?: string;
}> = ({ id, checked, onCheckedChange, label, className }) => (
  <label
    htmlFor={id}
    className={cn(
      'inline-flex cursor-pointer items-center gap-2 text-xs text-suite-muted select-none dark:text-suite-muted-dark',
      className,
    )}
  >
    <Checkbox id={id} checked={checked} onCheckedChange={(v) => onCheckedChange(v === true)} />
    <span>{label}</span>
  </label>
);

export const PrimaryButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({
  children,
  className,
  ...props
}) => (
  <Button size="lg" className={cn('w-auto', className)} {...props}>
    {children}
  </Button>
);

export const SecondaryButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({
  children,
  className,
  ...props
}) => (
  <Button variant="outline" size="default" className={className} {...props}>
    {children}
  </Button>
);

export const ErrorBanner: React.FC<{ message?: string }> = ({ message }) =>
  message ? (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs leading-relaxed text-suite-danger dark:border-red-900/60 dark:bg-red-950/40 dark:text-suite-danger-dark"
    >
      <AlertCircle width={15} height={15} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  ) : null;
