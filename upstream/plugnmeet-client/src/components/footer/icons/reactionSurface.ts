export type ReactionsSurface = 'footer' | 'header';

/**
 * Scope class applied to the reactions control wrapper. The header restyles
 * tooltips via `.header-reactions`; the footer keeps its legacy styling, so
 * the default surface adds no class.
 */
export const reactionsScopeClass = (surface: ReactionsSurface = 'footer'): string =>
  surface === 'header' ? 'header-reactions' : '';

/**
 * Tooltip modifier class. In the header the tooltip must open below the
 * button (`.tooltip-header` overrides the footer's upward placement).
 */
export const reactionsTooltipClass = (surface: ReactionsSurface = 'footer'): string =>
  surface === 'header' ? 'tooltip tooltip-header' : 'tooltip';

const POPOVER_BUTTON_BASE_CLASSES =
  'w-10 md:w-11 3xl:w-[52px] h-10 md:h-11 3xl:h-[52px] rounded-[15px] 3xl:rounded-[18px] border-[3px] 3xl:border-4 cursor-pointer outline-none focus-ring';

/**
 * PopoverButton sizing and border classes. Unlike raise-hand, PopoverButton has
 * no `footer-icon` class, so header rules alone cannot shrink it: header applies
 * `!important` overrides (winning over `md:`/`3xl:` responsive sizes) for a 32x32
 * borderless, unpadded box. Footer keeps the exact legacy button classes.
 */
export const reactionsButtonClass = (surface: ReactionsSurface = 'footer'): string =>
  surface === 'header'
    ? `${POPOVER_BUTTON_BASE_CLASSES} !h-8 !w-8 !min-w-8 !rounded-[10px] !border-0 !p-0`
    : POPOVER_BUTTON_BASE_CLASSES;

const POPOVER_PANEL_POSITION_FOOTER =
  'bottom-full start-1/2 ltr:-translate-x-1/2 rtl:translate-x-1/2 mb-3';
const POPOVER_PANEL_POSITION_HEADER =
  'top-full start-1/2 ltr:-translate-x-1/2 rtl:translate-x-1/2 mt-3';

/**
 * PopoverPanel placement classes. The footer opens upward (`bottom-full`);
 * the header sits at the top of the viewport so its panel must open downward
 * (`top-full`), with `z-50` (same as header dropdown menus, above the `z-[9]`
 * hover tooltip) and LTR/RTL centering on the trigger wrapper.
 */
export const reactionsPanelClass = (surface: ReactionsSurface = 'footer'): string =>
  `absolute ${
    surface === 'header' ? POPOVER_PANEL_POSITION_HEADER : POPOVER_PANEL_POSITION_FOOTER
  } z-50 transition ease-out data-[closed]:scale-95 data-[closed]:opacity-0 data-[enter]:duration-200 data-[leave]:duration-150`;
