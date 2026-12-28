// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip';
import HelperTooltip from '../../helpers/ui/tooltip';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let container: HTMLDivElement;
let root: Root;

const showTooltip = (focusTarget: HTMLElement) => {
  act(() => {
    focusTarget.focus();
  });
  act(() => {
    vi.advanceTimersByTime(100);
  });
};

describe('tooltip visibility contract (UI-20261226-05)', () => {
  beforeEach(() => {
    Object.assign(globalThis, {
      IS_REACT_ACT_ENVIRONMENT: true,
      ResizeObserver: ResizeObserverStub,
    });
    vi.useFakeTimers();
    container = document.createElement('div');
    container.style.overflow = 'hidden';
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = '';
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('portals tooltip content to document.body above every stacking context, outside overflow clipping', () => {
    act(() => {
      root.render(
        React.createElement(
          TooltipProvider,
          { delayDuration: 0 } as React.ComponentProps<typeof TooltipProvider>,
          React.createElement(
            Tooltip,
            null,
            React.createElement(
              TooltipTrigger,
              { asChild: true },
              React.createElement('button', { type: 'button' }, '复制'),
            ),
            React.createElement(TooltipContent, { side: 'bottom' }, '复制会议号'),
          ),
        ),
      );
    });
    const trigger = container.querySelector('button')!;
    showTooltip(trigger);

    const tooltip = document.querySelector<HTMLElement>('[data-slot="tooltip-content"]');
    expect(tooltip).not.toBeNull();
    expect(tooltip?.textContent).toContain('复制会议号');
    expect(tooltip?.className).toContain('z-[100000]');
    expect(tooltip?.className).toContain('max-w-[min(260px,calc(100vw-16px))]');
    expect(tooltip?.className).toContain('break-words');
    // It is a body-level portal, never a descendant of the clipping container.
    expect(container.contains(tooltip!)).toBe(false);
    expect(tooltip?.closest('[data-radix-popper-content-wrapper]')).not.toBeNull();
    expect(tooltip?.getAttribute('data-side')).toBe('bottom');
    expect(tooltip?.getAttribute('data-align')).toBe('center');
    expect(tooltip?.querySelector('svg polygon')).not.toBeNull();
  });

  it('keeps the reusable helper tooltip portal-based and keyboard focusable', () => {
    act(() => {
      root.render(
        React.createElement(
          TooltipProvider,
          { delayDuration: 0 } as React.ComponentProps<typeof TooltipProvider>,
          React.createElement(
            HelperTooltip,
            { text: '说明文字' } as React.ComponentProps<typeof HelperTooltip>,
            React.createElement('span', null, '指标'),
          ),
        ),
      );
    });
    const trigger = container.querySelector<HTMLElement>('[tabindex="0"]')!;
    expect(trigger).not.toBeNull();
    showTooltip(trigger);

    const tooltip = document.querySelector<HTMLElement>('[data-slot="tooltip-content"]');
    expect(tooltip?.textContent).toContain('说明文字');
    expect(container.contains(tooltip!)).toBe(false);
    expect(tooltip?.getAttribute('data-side')).toBe('bottom');
  });
});
