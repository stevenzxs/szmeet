import { describe, expect, it } from 'vitest';

import {
  reactionsScopeClass,
  reactionsTooltipClass,
  type ReactionsSurface,
} from '../reactionSurface';

describe('reaction surface classes', () => {
  it('scopes tooltips downward for the header surface', () => {
    expect(reactionsScopeClass('header')).toBe('header-reactions');
    expect(reactionsTooltipClass('header')).toBe('tooltip tooltip-header');
  });

  it('keeps the footer default unchanged', () => {
    expect(reactionsScopeClass('footer')).toBe('');
    expect(reactionsTooltipClass('footer')).toBe('tooltip');
  });

  it('uses the footer default when no surface is given', () => {
    const surface: ReactionsSurface | undefined = undefined;
    expect(reactionsScopeClass(surface ?? 'footer')).toBe('');
    expect(reactionsTooltipClass(surface ?? 'footer')).toBe('tooltip');
  });
});
