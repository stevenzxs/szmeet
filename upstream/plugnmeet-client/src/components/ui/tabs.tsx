import * as React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { cn } from '../../lib/utils';

const Tabs = TabsPrimitive.Root;

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    data-slot="tabs-list"
    ref={ref}
    className={cn(
      'inline-flex h-9 items-center gap-1 rounded-lg bg-suite-subtle p-1 dark:bg-suite-subtle-dark',
      className,
    )}
    {...props}
  />
));
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    data-slot="tabs-trigger"
    ref={ref}
    className={cn(
      'inline-flex flex-1 cursor-pointer items-center justify-center rounded-md px-3 py-1 text-xs font-normal whitespace-nowrap text-suite-muted transition-colors outline-none',
      'focus-visible:ring-2 focus-visible:ring-suite-primary/40 disabled:pointer-events-none disabled:opacity-50',
      'data-[state=active]:bg-suite-surface data-[state=active]:text-suite-text data-[state=active]:shadow-sm',
      'dark:text-suite-muted-dark dark:data-[state=active]:bg-suite-surface-dark dark:data-[state=active]:text-suite-text-dark',
      className,
    )}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    data-slot="tabs-content"
    ref={ref}
    className={cn('mt-2 outline-none', className)}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };
