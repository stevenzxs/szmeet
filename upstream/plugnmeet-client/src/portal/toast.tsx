import React, { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Check } from '@ricons/tabler';
import { cn } from '../lib/utils';
import { getToasts, subscribeToasts } from './toastStore';

export { showToast } from './toastStore';

/**
 * Message 轻提示浮层视口（UI-20261224-06）：portal 到 body 的 fixed 顶部居中容器，
 * 不占文档流（页面零抖动），带 role="status" + aria-live，悬浮于页面内容之上。
 */
export const ToastViewport: React.FC = () => {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      data-portal-toast-viewport
      className="pointer-events-none fixed inset-x-0 top-6 z-[99999] flex flex-col items-center gap-2"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          aria-live="polite"
          className={cn(
            'pointer-events-auto flex max-w-[90vw] items-center gap-2.5 rounded-xl border px-4 py-2.5 shadow-lg transition-all duration-200',
            'border-suite-border bg-suite-surface text-suite-text dark:border-suite-border-dark dark:bg-suite-surface-dark dark:text-suite-text-dark',
            t.leaving ? 'translate-y-1 opacity-0' : 'translate-y-0 opacity-100',
          )}
        >
          <Check
            width={16}
            height={16}
            aria-hidden="true"
            className="shrink-0 text-suite-success dark:text-suite-success-dark"
          />
          <span className="text-sm">{t.message}</span>
        </div>
      ))}
    </div>,
    document.body,
  );
};

export default ToastViewport;
