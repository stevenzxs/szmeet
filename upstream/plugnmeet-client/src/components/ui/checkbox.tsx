import * as React from 'react';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { Check } from '@ricons/tabler';
import { cn } from '../../lib/utils';

const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    data-slot="checkbox"
    ref={ref}
    className={cn(
      'peer inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border border-suite-border bg-suite-surface shadow-sm transition-colors outline-none',
      'focus-visible:ring-2 focus-visible:ring-suite-primary/40 disabled:cursor-not-allowed disabled:opacity-50',
      'data-[state=checked]:border-suite-primary data-[state=checked]:bg-suite-primary data-[state=checked]:text-white',
      'dark:border-suite-border-dark dark:bg-suite-bg-dark dark:data-[state=checked]:border-suite-primary dark:data-[state=checked]:bg-suite-primary',
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator className="flex items-center justify-center text-current">
      <Check width={12} height={12} strokeWidth={2.5} aria-hidden="true" />
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName;

export { Checkbox };
