import React from 'react';
import { cn } from '../../../lib/utils';

interface AdminDataCardProps {
  action?: React.ReactNode;
  toolbar?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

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
