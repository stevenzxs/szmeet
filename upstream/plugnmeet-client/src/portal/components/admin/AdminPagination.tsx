import React from 'react';
import { ChevronLeft, ChevronRight } from '@ricons/tabler';
import { cn } from '../../../lib/utils';

interface AdminPaginationProps {
  total: number;
  page: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
}

const AdminPagination: React.FC<AdminPaginationProps> = ({
  total,
  page,
  pageSize = 10,
  onPageChange,
}) => {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const pages = Array.from({ length: Math.min(totalPages, 5) }, (_, i) => i + 1);

  return (
    <div className="flex min-h-7 flex-wrap items-center justify-between gap-3 text-xs text-suite-muted dark:text-suite-muted-dark">
      <span>共 {total} 条记录</span>
      <div className="flex items-center gap-2">
        <span>每页 {pageSize} 条</span>
        <button
          type="button"
          aria-label="上一页"
          disabled={page <= 1 || !onPageChange}
          onClick={() => onPageChange?.(page - 1)}
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded disabled:opacity-40"
        >
          <ChevronLeft width={14} height={14} aria-hidden="true" />
        </button>
        {pages.map((p) => (
          <button
            key={p}
            type="button"
            aria-label={`第 ${p} 页`}
            aria-current={p === page ? 'page' : undefined}
            disabled={!onPageChange}
            onClick={() => onPageChange?.(p)}
            className={cn(
              'inline-flex h-6 min-w-6 cursor-pointer items-center justify-center rounded px-1',
              p === page
                ? 'bg-suite-primary-soft font-medium text-suite-primary dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark'
                : 'hover:bg-suite-subtle dark:hover:bg-suite-subtle-dark',
            )}
          >
            {p}
          </button>
        ))}
        <button
          type="button"
          aria-label="下一页"
          disabled={page >= totalPages || !onPageChange}
          onClick={() => onPageChange?.(page + 1)}
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded disabled:opacity-40"
        >
          <ChevronRight width={14} height={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

export default AdminPagination;
