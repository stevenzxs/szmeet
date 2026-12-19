import React from 'react';
import { Search } from '@ricons/tabler';
import { Button } from '../../../components/ui/button';
import { cn } from '../../../lib/utils';

interface AdminFilterBarProps {
  children: React.ReactNode;
  onSearch?: () => void;
  onReset?: () => void;
  searchLabel?: string;
  className?: string;
}

export const filterInputCls =
  'h-[42px] rounded-lg border border-suite-border bg-suite-surface px-3 text-xs text-suite-text outline-none placeholder:text-suite-muted focus:border-suite-primary dark:border-suite-border-dark dark:bg-suite-bg-dark dark:text-suite-text-dark dark:placeholder:text-suite-muted-dark';

export const filterLabelCls =
  'shrink-0 text-xs whitespace-nowrap text-suite-muted dark:text-suite-muted-dark';

const AdminFilterBar: React.FC<AdminFilterBarProps> = ({
  children,
  onSearch,
  onReset,
  searchLabel = '搜索',
  className,
}) => (
  <form
    role="search"
    aria-label={searchLabel}
    onSubmit={(e) => {
      e.preventDefault();
      onSearch?.();
    }}
    className={cn(
      'flex min-h-[76px] flex-wrap items-center gap-3 rounded-[10px] border border-suite-border bg-suite-surface px-4 py-3 dark:border-suite-border-dark dark:bg-suite-surface-dark',
      className,
    )}
  >
    {children}
    <div className="ms-auto flex items-center gap-2.5">
      <Button type="submit">
        <Search width={15} height={15} aria-hidden="true" />
        搜索
      </Button>
      <Button
        type="button"
        variant="ghost"
        onClick={onReset}
        className="text-suite-text dark:text-suite-text-dark"
      >
        重置
      </Button>
    </div>
  </form>
);

export default AdminFilterBar;
