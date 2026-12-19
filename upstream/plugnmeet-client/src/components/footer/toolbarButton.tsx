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
 * Product meeting toolbar item: icon on top, label below (108px control bar).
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
    'product-toolbar-item group relative flex w-[68px] md:w-[72px] shrink-0 flex-col items-center justify-center gap-1.5 rounded-lg px-1 py-2 transition-colors',
    {
      'bg-suite-primary-soft text-suite-primary dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark':
        active && !danger,
      'text-suite-danger hover:bg-red-50 dark:text-suite-danger-dark dark:hover:bg-red-950/30':
        danger && !active,
      'bg-red-50 text-suite-danger dark:bg-red-950/40 dark:text-suite-danger-dark':
        danger && active,
      'text-suite-text hover:bg-suite-subtle dark:text-suite-text-dark dark:hover:bg-suite-subtle-dark':
        !active && !danger && !disabled,
      'cursor-not-allowed opacity-45': disabled,
      'cursor-pointer': !disabled,
    },
    className,
  );

  const labelEl = (
    <span className="pointer-events-none max-w-full truncate text-xs leading-4 font-medium whitespace-nowrap">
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
          className={clsx(
            'pointer-events-none relative flex h-6 w-8 items-center justify-center [&_svg]:!h-[18px] [&_svg]:!w-[18px]',
            '[&_.footer-icon]:!pointer-events-auto [&_.footer-icon]:!relative [&_.footer-icon]:!m-0 [&_.footer-icon]:!flex [&_.footer-icon]:!h-6 [&_.footer-icon]:!w-7 [&_.footer-icon]:!min-w-0 [&_.footer-icon]:!rounded-none [&_.footer-icon]:!border-0 [&_.footer-icon]:!bg-transparent [&_.footer-icon]:!shadow-none',
            '[&_.footer-icon-bg]:!h-6 [&_.footer-icon-bg]:!w-full [&_.footer-icon-bg]:!rounded-none [&_.footer-icon-bg]:!border-0 [&_.footer-icon-bg]:!bg-transparent [&_.footer-icon-bg]:!shadow-none [&_.footer-icon-bg]:!text-current',
            '[&_.whiteboard]:!pointer-events-auto [&_.whiteboard]:!block [&_.whiteboard]:!h-6 [&_.whiteboard]:!w-7 [&_.whiteboard]:!min-w-0',
            '[&_.tooltip]:!hidden [&_button]:!text-current',
            '[&_.menu]:!pointer-events-auto [&_.menu]:!absolute [&_.menu]:-top-1.5 [&_.menu]:-right-3.5',
            '[&_.device-menu-trigger]:!h-4 [&_.device-menu-trigger]:!w-4 [&_.device-menu-trigger]:!min-w-0 [&_.device-menu-trigger]:!border-0 [&_.device-menu-trigger]:!bg-transparent [&_.device-menu-trigger]:!p-0 [&_.device-menu-trigger_svg]:!h-3 [&_.device-menu-trigger_svg]:!w-3',
          )}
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
      <span className="pointer-events-none relative flex h-6 w-6 items-center justify-center [&_svg]:h-[18px] [&_svg]:w-[18px]">
        {icon}
        {badge}
      </span>
      {labelEl}
    </button>
  );
};

export default ToolbarButton;
