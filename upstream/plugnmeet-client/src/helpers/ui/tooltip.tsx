import React, { type ReactNode } from 'react';
import {
  Tooltip as TooltipRoot,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../../components/ui/tooltip';

const Tooltip = ({ text, children }: { text?: string; children: ReactNode }) => {
  if (!text) return <>{children}</>;

  return (
    <TooltipProvider delayDuration={200}>
      <TooltipRoot>
        <TooltipTrigger asChild>
          <span tabIndex={0} className="inline-flex focus-ring">
            {children}
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom" collisionPadding={8}>
          {text}
        </TooltipContent>
      </TooltipRoot>
    </TooltipProvider>
  );
};

export default Tooltip;
