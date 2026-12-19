import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg text-xs font-normal transition-colors outline-none focus-visible:ring-2 focus-visible:ring-suite-primary/40 focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-suite-primary text-white hover:bg-suite-primary-hover dark:bg-suite-primary dark:text-white dark:hover:bg-suite-primary-hover',
        soft: 'bg-suite-primary-soft text-suite-primary hover:bg-[#dce9ff] dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark dark:hover:bg-[#26476e]',
        secondary:
          'bg-suite-subtle text-suite-text hover:bg-slate-100 dark:bg-suite-subtle-dark dark:text-suite-text-dark dark:hover:bg-slate-800',
        outline:
          'border border-suite-border bg-suite-surface text-suite-text hover:bg-suite-subtle dark:border-suite-border-dark dark:bg-suite-surface-dark dark:text-suite-text-dark dark:hover:bg-suite-subtle-dark',
        ghost:
          'text-suite-muted hover:bg-suite-subtle hover:text-suite-text dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark dark:hover:text-suite-text-dark',
        destructive:
          'bg-suite-danger text-white hover:bg-red-700 dark:bg-suite-danger dark:hover:bg-red-700',
        dangerGhost:
          'bg-suite-subtle text-suite-danger hover:bg-red-50 dark:bg-suite-subtle-dark dark:text-suite-danger-dark dark:hover:bg-red-950/30',
        link: 'h-auto rounded-none p-0 text-suite-primary hover:underline dark:text-suite-primary-dark',
      },
      size: {
        default: 'h-10 px-4',
        lg: 'h-12 px-5 text-sm',
        sm: 'h-8 rounded-md px-3',
        field: 'h-[46px] px-4',
        icon: 'h-8 w-8 rounded-[7px]',
        iconAction:
          'h-8 w-8 rounded-[7px] bg-suite-primary-soft text-suite-primary hover:bg-[#dce9ff] dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark dark:hover:bg-[#26476e]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        data-slot="button"
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        type={asChild ? undefined : (type ?? 'button')}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
