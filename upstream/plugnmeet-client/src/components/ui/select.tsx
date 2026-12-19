import * as React from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown } from '@ricons/tabler';
import { cn } from '../../lib/utils';

const Select = SelectPrimitive.Root;
const SelectGroup = SelectPrimitive.Group;
const SelectValue = SelectPrimitive.Value;

const SelectTrigger = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Trigger
    data-slot="select-trigger"
    ref={ref}
    className={cn(
      'flex h-[42px] w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-suite-border bg-suite-surface px-3 text-xs whitespace-nowrap text-suite-text transition-colors outline-none',
      'focus-visible:border-suite-primary focus-visible:ring-2 focus-visible:ring-suite-primary/15 disabled:cursor-not-allowed disabled:opacity-50',
      'data-[placeholder]:text-suite-muted dark:border-suite-border-dark dark:bg-suite-bg-dark dark:text-suite-text-dark dark:data-[placeholder]:text-suite-muted-dark',
      '[&_svg]:pointer-events-none [&_svg]:shrink-0',
      className,
    )}
    {...props}
  >
    {children}
    <SelectPrimitive.Icon asChild>
      <ChevronDown
        width={14}
        height={14}
        className="text-suite-muted dark:text-suite-muted-dark"
        aria-hidden="true"
      />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
));
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName;

const SelectContent = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, position = 'popper', ...props }, ref) => (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      data-slot="select-content"
      ref={ref}
      position={position}
      className={cn(
        'z-[9999] max-h-64 min-w-[8rem] overflow-hidden rounded-lg border border-suite-border bg-suite-surface text-suite-text shadow-lg',
        'dark:border-suite-border-dark dark:bg-suite-surface-dark dark:text-suite-text-dark',
        position === 'popper' && 'w-[var(--radix-select-trigger-width)]',
        className,
      )}
      {...props}
    >
      <SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport>
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
));
SelectContent.displayName = SelectPrimitive.Content.displayName;

const SelectItem = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Item
    data-slot="select-item"
    ref={ref}
    className={cn(
      'relative flex h-8 w-full cursor-pointer items-center rounded-md pr-8 pl-2.5 text-xs outline-none select-none',
      'focus:bg-suite-primary-soft focus:text-suite-primary data-[state=checked]:text-suite-primary',
      'dark:focus:bg-suite-primary-soft-dark dark:focus:text-suite-primary-dark dark:data-[state=checked]:text-suite-primary-dark',
      className,
    )}
    {...props}
  >
    <span className="absolute right-2 flex h-4 w-4 items-center justify-center">
      <SelectPrimitive.ItemIndicator>
        <Check width={14} height={14} aria-hidden="true" />
      </SelectPrimitive.ItemIndicator>
    </span>
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
));
SelectItem.displayName = SelectPrimitive.Item.displayName;

export { Select, SelectGroup, SelectValue, SelectTrigger, SelectContent, SelectItem };
