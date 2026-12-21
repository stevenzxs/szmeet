import * as React from 'react';
import { cn } from '../../lib/utils';

const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        'flex min-h-[80px] w-full rounded-lg border border-suite-border bg-suite-surface px-3 py-2 text-xs text-suite-text transition-colors outline-none',
        'placeholder:text-suite-muted focus-visible:border-suite-primary focus-visible:ring-2 focus-visible:ring-suite-primary/15',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'dark:border-suite-border-dark dark:bg-suite-bg-dark dark:text-suite-text-dark dark:placeholder:text-suite-muted-dark dark:focus-visible:border-suite-primary-dark',
        className,
      )}
      {...props}
    />
  ),
);
Textarea.displayName = 'Textarea';

export { Textarea };
