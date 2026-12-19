import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const badgeVariants = cva(
  'inline-flex h-6 shrink-0 items-center justify-center gap-1 rounded-xl px-[9px] text-xs font-medium whitespace-nowrap',
  {
    variants: {
      variant: {
        default:
          'bg-suite-primary-soft text-suite-primary dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark',
        secondary:
          'bg-suite-subtle text-suite-muted dark:bg-suite-subtle-dark dark:text-suite-muted-dark',
        success:
          'bg-emerald-50 text-suite-success dark:bg-emerald-950/40 dark:text-suite-success-dark',
        warning:
          'bg-amber-50 text-suite-warning dark:bg-suite-warning-soft-dark dark:text-suite-warning-dark',
        danger: 'bg-red-50 text-suite-danger dark:bg-red-950/40 dark:text-suite-danger-dark',
        outline:
          'border border-suite-border text-suite-text dark:border-suite-border-dark dark:text-suite-text-dark',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
