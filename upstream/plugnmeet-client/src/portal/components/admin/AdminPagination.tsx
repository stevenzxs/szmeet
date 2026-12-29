import React from 'react';
import { ChevronLeft, ChevronRight } from '@ricons/tabler';
import { cn } from '../../../lib/utils';

interface AdminPaginationProps {
  total: number;
  page: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
}

/**
 * 以当前页为中心的滑动窗口（最多 windowSize 页）。
 * total <= pageSize 时返回 null，表示整体不渲染分页栏；
 * 总页数不足 windowSize 时返回全部页码 1..totalPages。
 */
export function getPaginationPages(
  total: number,
  page: number,
  pageSize = 10,
  windowSize = 5,
): number[] | null {
  if (total <= pageSize) return null;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, page), totalPages);
  const start = Math.max(
    1,
    Math.min(current - Math.floor(windowSize / 2), totalPages - windowSize + 1),
  );
  const end = Math.min(totalPages, start + windowSize - 1);
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

/** 把页码夹紧到 [1, 最后一页]；本地切片分页的页面在筛选缩容后用它避免空页死胡同。 */
export function clampPage(page: number, total: number, pageSize = 10): number {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return Math.min(Math.max(1, page), totalPages);
}

const AdminPagination: React.FC<AdminPaginationProps> = ({
  total,
  page,
  pageSize = 10,
  onPageChange,
}) => {
  const pages = getPaginationPages(total, page, pageSize);
  if (!pages) return null;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="flex min-h-7 flex-wrap items-center justify-between gap-3 text-xs text-suite-muted dark:text-suite-muted-dark">
      <span>共 {total} 条记录</span>
      <div className="flex items-center gap-2">
        <span>每页 {pageSize} 条</span>
        <button
          type="button"
          aria-label="上一页"
          disabled={page <= 1}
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
          disabled={page >= totalPages}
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
