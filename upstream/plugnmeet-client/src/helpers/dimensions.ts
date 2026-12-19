export const APP_DIMENSIONS = {
  sidePanel: {
    minWidth: 280,
    maxWidth: 480,
    defaultWidth: 330,
    minutesWidth: 450,
  },
  verticalWebcams: {
    extendedRestoreMinWidth: 1400,
  },
  breakpoints: {
    pc: 1024, // PC-only drag handle
    wide: 1760, // 3xl in px
  },
} as const;

/** Alias for main-area imports. */
export const MAIN_AREA_DIMENSIONS = {
  sidePanel: APP_DIMENSIONS.sidePanel,
  verticalWebcams: APP_DIMENSIONS.verticalWebcams,
  breakpoints: APP_DIMENSIONS.breakpoints,
} as const;

/**
 * Static Tailwind slices (single source for class strings).
 * Literals live here so the Tailwind scanner still finds them;
 * components interpolate these instead of hardcoding.
 *
 * Left and right docked panels use independent CSS variables so a 330px chat
 * drawer, 330px participants drawer and 450px minutes drawer each reserve the
 * exact space they need without covering the stage.
 */
export const APP_LAYOUT_CLASSES = {
  headerHeight: 'h-16 min-h-16',
  footerHeight: 'h-[108px]',
  notificationsPanel: 'w-[300px] 3xl:w-[340px] h-[calc(100%-176px)] top-[64px]',
  notificationsScroll: 'h-[calc(100vh-214px)]',
  sidePanel: {
    leftWidth: 'md:w-[var(--left-panel-width,330px)]',
    rightWidth: 'md:w-[var(--right-panel-width,330px)]',
    mobileHeight: 'h-[300px]',
    defaultWidth: 330,
    minutesWidth: 450,
  },
  middleAreaOpen: 'pb-[300px] md:pb-0 md:pe-[var(--right-panel-width,330px)]',
  middleAreaLeftOpen: 'pb-[300px] md:pb-0 md:ps-[var(--left-panel-width,330px)]',
  activeSpeakersOpen: 'md:w-[calc(100%-var(--right-panel-width,330px))]',
  activeSpeakersLeftOpen: 'md:ps-[var(--left-panel-width,330px)]',
  verticalWebcams: {
    stripWidth: 'md:w-[212px]',
    stripWidthExtended: 'xl:w-[416px]',
    stripWidthCompact: 'w-[140px]',
    bottomBarHeight: 'h-[110px]',
  },
} as const;
