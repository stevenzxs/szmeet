import React from 'react';
import { LayoutGrid, List } from '@ricons/tabler';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../components/ui/tooltip';
import { cn } from '../../lib/utils';
import { AdminView } from '../viewPreference';

interface AdminViewToggleProps {
  value: AdminView;
  onChange: (view: AdminView) => void;
  label: string;
}

const AdminViewToggle: React.FC<AdminViewToggleProps> = ({ value, onChange, label }) => (
  <div
    role="group"
    aria-label={label}
    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-suite-subtle p-1 dark:bg-suite-subtle-dark"
  >
    {(['table', 'cards'] as const).map((view) => {
      const Icon = view === 'table' ? List : LayoutGrid;
      return (
        <Tooltip key={view}>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={view === 'table' ? '表格' : '卡片'}
              aria-pressed={value === view}
              onClick={() => onChange(view)}
              className={cn(
                'flex h-[30px] w-[34px] cursor-pointer items-center justify-center rounded-md transition-colors',
                value === view
                  ? 'bg-suite-surface text-suite-primary shadow-sm dark:bg-suite-surface-dark dark:text-suite-primary-dark'
                  : 'text-suite-muted hover:text-suite-text dark:text-suite-muted-dark dark:hover:text-suite-text-dark',
              )}
            >
              <Icon width={16} height={16} aria-hidden="true" />
              <span className="sr-only">{view === 'table' ? '表格' : '卡片'}</span>
            </button>
          </TooltipTrigger>
          <TooltipContent>{view === 'table' ? '表格' : '卡片'}</TooltipContent>
        </Tooltip>
      );
    })}
  </div>
);

export default AdminViewToggle;
