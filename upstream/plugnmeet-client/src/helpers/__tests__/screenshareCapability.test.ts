import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasDisplayMediaSupport, isScreenshareSupported } from '../screenshareCapability';

afterEach(() => vi.unstubAllGlobals());

describe('screenshare capability detection', () => {
  it('detects standard browser screen capture support', () => {
    vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia: vi.fn() } });
    expect(hasDisplayMediaSupport()).toBe(true);
    expect(isScreenshareSupported(false, false)).toBe(true);
  });

  it('reports unsupported when getDisplayMedia is unavailable', () => {
    vi.stubGlobal('navigator', { mediaDevices: {} });
    expect(hasDisplayMediaSupport()).toBe(false);
    expect(isScreenshareSupported(false, false)).toBe(false);
  });

  it('uses the native publisher bridge capability in hybrid mode', () => {
    vi.stubGlobal('navigator', { mediaDevices: {} });
    expect(isScreenshareSupported(true, true)).toBe(true);
    expect(isScreenshareSupported(true, false)).toBe(false);
  });
});
