import React from 'react';
import { Button } from '../../../components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../components/ui/tooltip';
import { cn } from '../../../lib/utils';

interface TableIconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: typeof import('@ricons/tabler').Pencil;
  danger?: boolean;
}

const TableIconButton: React.FC<TableIconButtonProps> = ({
  label,
  icon: Icon,
  danger = false,
  className,
  ...props
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        variant="soft"
        size="iconAction"
        aria-label={label}
        className={cn(
          'h-8 w-8 rounded-[7px] [&_svg]:h-4 [&_svg]:w-4',
          danger &&
            'text-suite-danger hover:bg-red-50 dark:text-suite-danger-dark dark:hover:bg-red-950/30',
          className,
        )}
        {...props}
      >
        <Icon width={16} height={16} aria-hidden="true" />
      </Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);

export default TableIconButton;
