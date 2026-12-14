export const PRODUCT_TOOLBAR_ORDER = [
  'mic',
  'webcam',
  'screenshare',
  'invite',
  'participants',
  'chat',
  'layout',
  'whiteboard',
  'polls',
  'minutes',
  'leave',
] as const;

export type ToolbarItemKey = (typeof PRODUCT_TOOLBAR_ORDER)[number];

export interface ToolbarFeatureFlags {
  isAdmin: boolean;
  allowWebcams: boolean;
  adminOnlyWebcams?: boolean;
  allowScreenshare: boolean;
  adminOnlyScreenshare?: boolean;
  allowChat: boolean;
  allowWhiteboard: boolean;
  allowPolls: boolean;
}

/**
 * Filters the product toolbar by room feature permissions without changing
 * the canonical product order. LiveKit media lock states remain handled by
 * the underlying upstream icon components.
 */
export function getVisibleToolbarItems(features: ToolbarFeatureFlags): ToolbarItemKey[] {
  return PRODUCT_TOOLBAR_ORDER.filter((key) => {
    switch (key) {
      case 'webcam':
        return features.allowWebcams && !(features.adminOnlyWebcams && !features.isAdmin);
      case 'screenshare':
        return (
          features.allowScreenshare && !(features.adminOnlyScreenshare && !features.isAdmin)
        );
      case 'chat':
        return features.allowChat;
      case 'whiteboard':
        return features.allowWhiteboard;
      case 'polls':
        return features.allowPolls;
      default:
        return true;
    }
  });
}
