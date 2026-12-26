import React from 'react';
import { Loader } from '@ricons/tabler';
import { cn } from '../../../lib/utils';

interface AdminDataCardProps {
  action?: React.ReactNode;
  toolbar?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

/**
 * 列表加载反馈遮罩（UI-20261226-03 / TC-AM-009）：保留原行/卡片挂载，仅叠加
 * 局部半透明遮罩（spinner + 加载中…），不整块替换单行、不清空行，避免卡片高度塌缩。
 * 用法：父容器 `<div className="relative" aria-busy={loading}>` + `{loading && <LoadingOverlay />}`。
 */
export const LoadingOverlay: React.FC = () => (
  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 rounded-[10px] bg-suite-surface/60 dark:bg-suite-surface-dark/60">
    <Loader
      width={18}
      height={18}
      aria-hidden="true"
      className="animate-spin text-suite-primary dark:text-suite-primary-dark"
    />
    <span role="status" className="text-xs text-suite-muted dark:text-suite-muted-dark">
      加载中…
    </span>
  </div>
);

const AdminDataCard: React.FC<AdminDataCardProps> = ({
  action,
  toolbar,
  children,
  footer,
  className,
}) => (
  <section
    className={cn(
      'flex flex-col gap-3.5 rounded-[10px] border border-suite-border bg-suite-surface p-[18px] dark:border-suite-border-dark dark:bg-suite-surface-dark',
      className,
    )}
  >
    {(action || toolbar) && (
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">{action}</div>
        {toolbar && <div className="flex items-center gap-2">{toolbar}</div>}
      </div>
    )}
    {children}
    {footer}
  </section>
);

export default AdminDataCard;
