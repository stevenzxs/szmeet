import React, { ReactNode } from 'react';
import { Transition } from '@headlessui/react';
import clsx from 'clsx';
import {
  SIDE_PANEL_MAX_WIDTH,
  SIDE_PANEL_MIN_WIDTH,
  type ISidePanelDragHandleProps,
} from './hooks/useSidePanelResize';
import { APP_LAYOUT_CLASSES } from '../../helpers/dimensions';

interface SidePanelProps {
  isActive: boolean;
  anyPanelActive: boolean;
  panelClass: string;
  children: ReactNode;
  onToggle: (isOpen: boolean) => void;
  ariaLabel: string;
  side?: 'left' | 'right';
  dockClassName?: string;
  dragHandleProps?: ISidePanelDragHandleProps | null;
  panelWidthForA11y?: number | null;
  onNudgeWidth?: (delta: number) => void;
  onResetWidth?: () => void;
}

const SidePanel = ({
  isActive,
  anyPanelActive,
  panelClass,
  children,
  onToggle,
  ariaLabel,
  side = 'right',
  dockClassName,
  dragHandleProps = null,
  panelWidthForA11y = null,
  onNudgeWidth,
  onResetWidth,
}: SidePanelProps) => {
  // On panel switch the old panel unmounts instantly; a real close keeps the slide-out.
  const instantLeave = !isActive && anyPanelActive;
  const isLeft = side === 'left';
  return (
    <Transition
      show={isActive}
      enter="transform transition ease-in-out duration-300"
      enterFrom={
        isLeft
          ? 'translate-y-full md:translate-y-0 ltr:md:-translate-x-full rtl:md:translate-x-full'
          : 'translate-y-full md:translate-y-0 md:ltr:translate-x-full md:rtl:-translate-x-full'
      }
      enterTo="translate-y-0 md:translate-x-0"
      leave={instantLeave ? '' : 'transform transition ease-in-out duration-300'}
      leaveFrom={instantLeave ? '' : 'translate-y-0 md:translate-x-0'}
      leaveTo={
        instantLeave
          ? ''
          : isLeft
            ? 'translate-y-full md:translate-y-0 ltr:md:-translate-x-full rtl:md:translate-x-full'
            : 'translate-y-full md:translate-y-0 md:ltr:translate-x-full md:rtl:-translate-x-full'
      }
      afterEnter={() => onToggle(true)}
      afterLeave={() => onToggle(false)}
    >
      <div
        className={clsx(
          panelClass,
          'group/sidepanel absolute z-20 w-full',
          dockClassName ??
            clsx(
              'bottom-0 md:h-full',
              isLeft
                ? APP_LAYOUT_CLASSES.sidePanel.leftWidth
                : APP_LAYOUT_CLASSES.sidePanel.rightWidth,
              APP_LAYOUT_CLASSES.sidePanel.mobileHeight,
              isLeft ? 'start-0' : 'end-0',
            ),
        )}
        role="complementary"
        aria-label={ariaLabel}
      >
        {/* PC-only drag handle on the inner edge. Hidden on
            mobile/tablet where the panel is a bottom sheet. */}
        {dragHandleProps ? (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize side panel"
            aria-valuemin={SIDE_PANEL_MIN_WIDTH}
            aria-valuemax={SIDE_PANEL_MAX_WIDTH}
            aria-valuenow={panelWidthForA11y ?? undefined}
            tabIndex={0}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 20 : 10;
              const isRTL = document.documentElement.dir === 'rtl';
              // Outward arrow widens the panel regardless of dock side.
              const widenKey = isLeft !== isRTL ? 'ArrowRight' : 'ArrowLeft';
              if (e.key === widenKey) {
                e.preventDefault();
                onNudgeWidth?.(step);
              } else if (e.key === (widenKey === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight')) {
                e.preventDefault();
                onNudgeWidth?.(-step);
              } else if (e.key === 'Home') {
                e.preventDefault();
                onNudgeWidth?.(SIDE_PANEL_MIN_WIDTH - (panelWidthForA11y ?? 0));
              } else if (e.key === 'End') {
                e.preventDefault();
                onNudgeWidth?.(SIDE_PANEL_MAX_WIDTH - (panelWidthForA11y ?? 0));
              }
            }}
            onDoubleClick={() => onResetWidth?.()}
            title="Drag to resize (double-click to reset)"
            className={clsx(
              'absolute top-0 bottom-0 z-30 hidden w-[12px] cursor-col-resize touch-none outline-none select-none md:block',
              isLeft ? 'end-0 -me-[6px]' : 'start-0 -ms-[6px]',
            )}
            {...dragHandleProps}
          >
            <span
              aria-hidden="true"
              className="absolute top-0 bottom-0 start-1/2 w-[3px] -translate-x-1/2 rounded bg-transparent transition-colors group-hover/sidepanel:bg-suite-primary/50 focus-visible:bg-suite-primary dark:group-hover/sidepanel:bg-suite-primary-dark/60 rtl:translate-x-1/2"
            />
          </div>
        ) : null}
        {children}
      </div>
    </Transition>
  );
};

export default SidePanel;
