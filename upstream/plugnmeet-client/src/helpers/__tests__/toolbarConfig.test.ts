import { describe, expect, it } from 'vitest';
import {
  getVisibleToolbarItems,
  PRODUCT_TOOLBAR_ORDER,
  ToolbarFeatureFlags,
} from '../toolbarConfig';

const allAllowed: ToolbarFeatureFlags = {
  isAdmin: false,
  allowWebcams: true,
  adminOnlyWebcams: false,
  allowScreenshare: true,
  adminOnlyScreenshare: false,
  allowChat: true,
  allowWhiteboard: true,
  allowPolls: true,
};

describe('toolbarConfig', () => {
  it('defines the exact product toolbar order', () => {
    expect(PRODUCT_TOOLBAR_ORDER).toEqual([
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
    ]);
    expect(getVisibleToolbarItems(allAllowed)).toEqual(PRODUCT_TOOLBAR_ORDER);
  });

  it('hides chat when allowChat is false', () => {
    const visible = getVisibleToolbarItems({ ...allAllowed, allowChat: false });
    expect(visible).not.toContain('chat');
    expect(visible).toEqual([
      'mic',
      'webcam',
      'screenshare',
      'invite',
      'participants',
      'layout',
      'whiteboard',
      'polls',
      'minutes',
      'leave',
    ]);
  });

  it('enforces admin-only media permissions for non-admins', () => {
    const visible = getVisibleToolbarItems({
      ...allAllowed,
      allowWebcams: false,
      allowScreenshare: true,
      adminOnlyScreenshare: true,
      allowWhiteboard: false,
      allowPolls: false,
    });
    expect(visible).toEqual([
      'mic',
      'invite',
      'participants',
      'chat',
      'layout',
      'minutes',
      'leave',
    ]);
  });

  it('keeps admin-only media visible for room admins', () => {
    const visible = getVisibleToolbarItems({
      ...allAllowed,
      isAdmin: true,
      adminOnlyWebcams: true,
      adminOnlyScreenshare: true,
    });
    expect(visible).toEqual(PRODUCT_TOOLBAR_ORDER);
  });
});
