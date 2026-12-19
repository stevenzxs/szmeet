import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

import { store, useAppDispatch } from '../../../store';
import { updateIsEnabledExtendedVerticalCamView } from '../../../store/slices/bottomIconsActivitySlice';
import { APP_LAYOUT_CLASSES, MAIN_AREA_DIMENSIONS } from '../../../helpers/dimensions';

export const SIDE_PANEL_MIN_WIDTH = MAIN_AREA_DIMENSIONS.sidePanel.minWidth;
export const SIDE_PANEL_MAX_WIDTH = MAIN_AREA_DIMENSIONS.sidePanel.maxWidth;

const DEFAULT_WIDTH = APP_LAYOUT_CLASSES.sidePanel.defaultWidth;
const PC_BREAKPOINT_PX = MAIN_AREA_DIMENSIONS.breakpoints.pc;
const DEFAULT_STORAGE_KEY = 'pnm-sidePanel-width';

export interface ISidePanelDragHandleProps {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void;
}

interface IUseSidePanelResizeOptions {
  isRecorder: boolean;
  side?: 'left' | 'right';
  /** Default width in px when the user has not customized this panel (330 or 450). */
  defaultWidth?: number;
  /** CSS custom property written on #main-area, e.g. --left-panel-width / --right-panel-width. */
  cssVar?: string;
  /** Session storage key so chat, participants and minutes remember widths independently. */
  storageKey?: string;
  onResizeEnd?: () => void;
}

const clampWidth = (width: number) =>
  Math.min(SIDE_PANEL_MAX_WIDTH, Math.max(SIDE_PANEL_MIN_WIDTH, Math.round(width)));

const loadStoredWidth = (key: string): number | null => {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) {
      return null;
    }
    const parsed = Number(raw);
    if (
      !Number.isFinite(parsed) ||
      parsed < SIDE_PANEL_MIN_WIDTH ||
      parsed > SIDE_PANEL_MAX_WIDTH
    ) {
      return null;
    }
    return Math.round(parsed);
  } catch {
    return null;
  }
};

const persistWidth = (key: string, width: number | null) => {
  try {
    if (width == null) {
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, String(width));
    }
  } catch {
    // storage may be unavailable (private mode); resizing still works.
  }
};

/**
 * PC-only draggable side panel width. Fully disabled for the recorder,
 * which keeps its fixed layout (no stored width, no CSS var, no handle).
 *
 * `null` means "not customized for this panel" so the panel's `defaultWidth`
 * (330px for chat/participants, 450px for minutes) applies. The resolved width
 * is exposed on `#main-area` via `cssVar`, keeping the panel, middle-area
 * padding and active-speaker offset in sync.
 */
export const useSidePanelResize = ({
  isRecorder,
  side = 'right',
  defaultWidth = DEFAULT_WIDTH,
  cssVar = '--side-panel-width',
  storageKey = DEFAULT_STORAGE_KEY,
  onResizeEnd,
}: IUseSidePanelResizeOptions) => {
  const dispatch = useAppDispatch();
  const [panelWidth, setPanelWidth] = useState<number | null>(() =>
    isRecorder ? null : loadStoredWidth(storageKey),
  );
  const [isResizing, setIsResizing] = useState<boolean>(false);

  const widthRef = useRef<number | null>(panelWidth);
  widthRef.current = panelWidth;
  const defaultWidthRef = useRef(defaultWidth);
  defaultWidthRef.current = defaultWidth;
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startWidth: number;
    prevWidth: number | null;
  } | null>(null);
  const pendingRef = useRef<number | null>(null);
  const isRecorderRef = useRef(isRecorder);
  isRecorderRef.current = isRecorder;
  const sideRef = useRef(side);
  sideRef.current = side;
  const onResizeEndRef = useRef(onResizeEnd);
  onResizeEndRef.current = onResizeEnd;

  // Reload the stored preference when switching between panels that share a side.
  useEffect(() => {
    if (isRecorder) {
      setPanelWidth(null);
      return;
    }
    setPanelWidth(loadStoredWidth(storageKey));
  }, [storageKey, isRecorder]);

  const setMainAreaVar = useCallback(
    (width: number | null, fallbackWidth?: number) => {
      const el = document.getElementById('main-area');
      if (!el) {
        return;
      }
      el.style.setProperty(cssVar, `${width ?? fallbackWidth ?? defaultWidthRef.current}px`);
    },
    [cssVar],
  );

  // Keep the var in sync for committed changes, panel switches and resets.
  // During a drag the var is updated directly for 60fps without re-renders.
  useEffect(() => {
    if (isRecorder) {
      document.getElementById('main-area')?.style.removeProperty(cssVar);
      return;
    }
    setMainAreaVar(panelWidth, defaultWidth);
  }, [panelWidth, defaultWidth, setMainAreaVar, isRecorder, cssVar]);

  const cleanupDragStyles = useCallback(() => {
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }, []);

  // Safety net if the component unmounts mid-drag.
  useEffect(() => cleanupDragStyles, [cleanupDragStyles]);

  const handleDragStart = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (isRecorderRef.current) {
        return;
      }
      if (e.pointerType === 'mouse' && e.button !== 0) {
        return;
      }
      if (window.innerWidth < PC_BREAKPOINT_PX) {
        return;
      }
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);

      const prevWidth = widthRef.current;
      const startWidth = prevWidth ?? defaultWidthRef.current;
      dragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startWidth,
        prevWidth,
      };
      pendingRef.current = startWidth;
      setPanelWidth(startWidth);
      setIsResizing(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      if (
        !isRecorderRef.current &&
        store.getState().bottomIconsActivity.isEnabledExtendedVerticalCamView
      ) {
        dispatch(updateIsEnabledExtendedVerticalCamView(false));
      }
    },
    [dispatch],
  );

  const handleDragMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) {
        return;
      }
      // Right-docked panel widens toward the left in LTR; left-docked widens toward the right.
      const isRTL = document.documentElement.dir === 'rtl';
      const dx = e.clientX - drag.startX;
      const next = clampWidth(
        drag.startWidth + ((sideRef.current === 'left') !== isRTL ? dx : -dx),
      );
      pendingRef.current = next;
      setMainAreaVar(next);
    },
    [setMainAreaVar],
  );

  const handleDragEnd = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) {
        return;
      }
      const next = pendingRef.current ?? drag.startWidth;
      dragRef.current = null;
      pendingRef.current = null;
      cleanupDragStyles();
      setIsResizing(false);
      setPanelWidth(next);
      persistWidth(storageKey, next);
      onResizeEndRef.current?.();
    },
    [cleanupDragStyles, storageKey],
  );

  const handleDragCancel = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) {
        return;
      }
      const prevWidth = drag.prevWidth;
      dragRef.current = null;
      pendingRef.current = null;
      cleanupDragStyles();
      setIsResizing(false);
      setPanelWidth(prevWidth);
      persistWidth(storageKey, prevWidth);
    },
    [cleanupDragStyles, storageKey],
  );

  const nudgeWidth = useCallback(
    (delta: number) => {
      if (isRecorderRef.current) {
        return;
      }
      if (window.innerWidth < PC_BREAKPOINT_PX) {
        return;
      }
      const next = clampWidth((widthRef.current ?? defaultWidthRef.current) + delta);
      setPanelWidth(next);
      persistWidth(storageKey, next);
    },
    [storageKey],
  );

  const resetWidth = useCallback(() => {
    if (isRecorderRef.current) {
      return;
    }
    setPanelWidth(null);
    persistWidth(storageKey, null);
  }, [storageKey]);

  const dragHandleProps: ISidePanelDragHandleProps | null = isRecorder
    ? null
    : {
        onPointerDown: handleDragStart,
        onPointerMove: handleDragMove,
        onPointerUp: handleDragEnd,
        onPointerCancel: handleDragCancel,
      };

  return {
    panelWidth: panelWidth ?? defaultWidth,
    isResizing,
    dragHandleProps,
    nudgeWidth,
    resetWidth,
  };
};
