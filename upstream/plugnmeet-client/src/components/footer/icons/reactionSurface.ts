export type ReactionsSurface = 'footer' | 'header';

/**
 * Scope class applied to the reactions control wrapper. The header restyles
 * tooltips via `.header-reactions`; the footer keeps its legacy styling, so
 * the default surface adds no class.
 */
export const reactionsScopeClass = (surface: ReactionsSurface): string =>
  surface === 'header' ? 'header-reactions' : '';

/**
 * Tooltip modifier class. In the header the tooltip must open below the
 * button (`.tooltip-header` overrides the footer's upward placement).
 */
export const reactionsTooltipClass = (surface: ReactionsSurface): string =>
  surface === 'header' ? 'tooltip tooltip-header' : 'tooltip';
