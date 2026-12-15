import React, { useRef } from 'react';
import clsx from 'clsx';

interface ToolbarButtonProps {
  label: string;
  icon?: React.ReactNode;
  /** When wrapping an upstream icon component that owns its own <button> and modals. */
  children?: React.ReactNode;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  badge?: React.ReactNode;
  onClick?: () => void;
  className?: string;
  ariaLabel?: string;
  title?: string;
  toolbarKey?: string;
}

/**
 * Product meeting toolbar item: icon on top, label below.
 * Supports active, danger and disabled states for both light and dark themes.
 * When wrapping an upstream icon button, clicking the label or padding
 * forwards the click to the inner button so the whole item is interactive.
 */
const ToolbarButton = ({
  label,
  icon,
  children,
  active = false,
  danger = false,
  disabled = false,
  badge,
  onClick,
  className,
  ariaLabel,
  title,
  toolbarKey,
}: ToolbarButtonProps) => {
  const innerRef = useRef<HTMLDivElement>(null);

  const wrapperClasses = clsx(
    'product-toolbar-item group relative flex w-[62px] md:w-[68px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 transition-colors',
    {
      'bg-[#E5F0FF] text-[#1478F0] dark:bg-[#253B56] dark:text-[#3B8DFF]': active && !danger,
      'bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400': danger,
      'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800':
        !active && !danger && !disabled,
      'cursor-not-allowed opacity-45': disabled,
      'cursor-pointer': !disabled,
    },
    className,
  );

  const labelEl = (
    <span className="pointer-events-none max-w-full truncate text-[11px] font-medium leading-4 tracking-tight">
      {label}
    </span>
  );

  if (children) {
    const forwardClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (disabled) return;
      const target = e.target as HTMLElement;
      // Let direct clicks on the upstream button or its popup menus pass through natively.
      if (target.closest('button, a, input, [role="menu"], [role="menuitem"], [role="dialog"]')) {
        return;
      }
      innerRef.current?.querySelector('button')?.click();
    };

    return (
      <div
        role="presentation"
        className={wrapperClasses}
        title={title}
        data-toolbar-key={toolbarKey}
        data-active={active ? 'true' : 'false'}
        onClick={forwardClick}
      >
        <div
          ref={innerRef}
          className="relative flex h-10 w-11 items-center justify-center [&_.footer-icon]:!m-0 [&_.footer-icon]:!block [&_.footer-icon]:!border-0 [&_.footer-icon]:!shadow-none [&_.footer-icon-bg]:!shadow-none [&_.tooltip]:hidden"
        >
          {children}
          {badge}
        </div>
        {labelEl}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel ?? label}
      aria-pressed={active}
      title={title ?? ariaLabel ?? label}
      data-toolbar-key={toolbarKey}
      data-active={active ? 'true' : 'false'}
      className={wrapperClasses}
    >
      <span className="pointer-events-none relative flex h-9 w-9 items-center justify-center">
        {icon}
        {badge}
      </span>
      {labelEl}
    </button>
  );
};

export default ToolbarButton;
