import { describe, expect, it } from 'vitest';

import {
  reactionsButtonClass,
  reactionsPanelClass,
  reactionsScopeClass,
  reactionsTooltipClass,
  type ReactionsSurface,
} from '../reactionSurface';

// Coverage note: these tests pin the surface-class helpers only. They do
// not render ReactionsIcon (repo vitest runs in node env without
// @testing-library/react), so wiring regressions in reactions.tsx itself
// are caught by typecheck and the visual check, not by this suite.

const LEGACY_POPOVER_BUTTON_BASE =
  'w-10 md:w-11 3xl:w-[52px] h-10 md:h-11 3xl:h-[52px] rounded-[15px] 3xl:rounded-[18px] border-[3px] 3xl:border-4 cursor-pointer outline-none focus-ring';

const LEGACY_POPOVER_PANEL_CLASSES =
  'absolute bottom-full start-1/2 ltr:-translate-x-1/2 rtl:translate-x-1/2 mb-3 z-50 transition ease-out data-[closed]:scale-95 data-[closed]:opacity-0 data-[enter]:duration-200 data-[leave]:duration-150';

const tokens = (classes: string): string[] => classes.split(/\s+/).filter(Boolean);

describe('reaction surface classes', () => {
  it('scopes tooltips downward for the header surface', () => {
    expect(reactionsScopeClass('header')).toBe('header-reactions');
    expect(reactionsTooltipClass('header')).toBe('tooltip tooltip-header');
  });

  it('keeps the footer default unchanged', () => {
    expect(reactionsScopeClass('footer')).toBe('');
    expect(reactionsTooltipClass('footer')).toBe('tooltip');
  });

  it('defaults undefined surface to footer inside each helper', () => {
    const surface: ReactionsSurface | undefined = undefined;
    expect(reactionsScopeClass(surface)).toBe(reactionsScopeClass('footer'));
    expect(reactionsTooltipClass(surface)).toBe(reactionsTooltipClass('footer'));
    expect(reactionsButtonClass(surface)).toBe(reactionsButtonClass('footer'));
    expect(reactionsPanelClass(surface)).toBe(reactionsPanelClass('footer'));
    expect(reactionsScopeClass()).toBe('');
    expect(reactionsTooltipClass()).toBe('tooltip');
  });

  it('sizes the header popover button to a 32px borderless box matching raise-hand', () => {
    const buttonTokens = tokens(reactionsButtonClass('header'));
    expect(buttonTokens).toContain('!h-8');
    expect(buttonTokens).toContain('!w-8');
    expect(buttonTokens).toContain('!min-w-8');
    expect(buttonTokens).toContain('!border-0');
    expect(buttonTokens).toContain('!p-0');
    expect(buttonTokens).toContain('!rounded-[10px]');
  });

  it('keeps the footer popover button classes identical to the legacy footer button', () => {
    const footerClasses = reactionsButtonClass('footer');
    expect(footerClasses).toBe(LEGACY_POPOVER_BUTTON_BASE);
    const footerTokens = tokens(footerClasses);
    for (const override of ['!h-8', '!w-8', '!min-w-8', '!border-0', '!p-0']) {
      expect(footerTokens).not.toContain(override);
    }
    expect(reactionsButtonClass(undefined)).toBe(LEGACY_POPOVER_BUTTON_BASE);
  });

  it('opens the header popover panel downward above tooltips and centered in LTR and RTL', () => {
    const panelTokens = tokens(reactionsPanelClass('header'));
    expect(panelTokens).toContain('absolute');
    expect(panelTokens).toContain('top-full');
    expect(panelTokens).not.toContain('bottom-full');
    expect(panelTokens).toContain('mt-3');
    expect(panelTokens).not.toContain('mb-3');
    expect(panelTokens).toContain('z-50');
    expect(panelTokens).toContain('start-1/2');
    expect(panelTokens).toContain('ltr:-translate-x-1/2');
    expect(panelTokens).toContain('rtl:translate-x-1/2');
  });

  it('keeps the footer popover panel opening upward identical to legacy', () => {
    const footerPanel = reactionsPanelClass('footer');
    expect(footerPanel).toBe(LEGACY_POPOVER_PANEL_CLASSES);
    const footerTokens = tokens(footerPanel);
    expect(footerTokens).toContain('bottom-full');
    expect(footerTokens).not.toContain('top-full');
    expect(footerTokens).toContain('mb-3');
    expect(footerTokens).not.toContain('mt-3');
    expect(reactionsPanelClass(undefined)).toBe(LEGACY_POPOVER_PANEL_CLASSES);
  });
});
