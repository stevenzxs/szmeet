import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const screenshareIcon = readFileSync(new URL('../screenshare.tsx', import.meta.url), 'utf8');
const iconsInMenu = readFileSync(
  new URL('../menus/iconsInMenu.tsx', import.meta.url),
  'utf8',
);
const hook = readFileSync(new URL('../hooks/useScreenshare.ts', import.meta.url), 'utf8');
const footer = readFileSync(new URL('../../index.tsx', import.meta.url), 'utf8');

describe('mobile screenshare capability wiring (UI-20261231-02 / 32)', () => {
  it('never hides the footer screenshare icon based on mobile/tablet detection', () => {
    expect(screenshareIcon).not.toContain('isMobileOrTablet && !hybrid');
    expect(screenshareIcon).not.toContain('hidden md:block');
    expect(footer).toContain('<ScreenshareIcon />');
  });

  it('keeps the more-menu entry visible and delegates capability checks to the shared hook', () => {
    expect(iconsInMenu).not.toContain('!(isMobileOrTablet && !hybrid)');
    expect(iconsInMenu).toContain('{isScreenShareAllowed && (');
    expect(iconsInMenu).toContain('toggleScreenShare');
  });

  it('shows the unsupported toast and returns before creating any track', () => {
    expect(hook).toContain('isScreenshareSupported');
    expect(hook).toContain('showScreenshareUnsupportedToast');
    expect(hook).toContain('if (!canShareScreen)');
    const guardIndex = hook.lastIndexOf('if (!canShareScreen)');
    const trackIndex = hook.indexOf('createLocalScreenTracks(option)');
    expect(guardIndex).toBeGreaterThan(-1);
    expect(trackIndex).toBeGreaterThan(guardIndex);
  });
});
