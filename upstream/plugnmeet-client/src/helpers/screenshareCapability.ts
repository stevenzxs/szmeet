/**
 * Screen capture capability detection.
 *
 * Hybrid clients delegate publishing to the native host, so capability comes
 * from the native publisher bridge. Browser/web clients need the standard
 * `navigator.mediaDevices.getDisplayMedia` API. When support is missing the
 * entry stays visible and usable-looking, but clicking it must not create a
 * LiveKit track.
 */
export function hasDisplayMediaSupport(): boolean {
  if (typeof navigator === 'undefined') return false;
  return typeof navigator.mediaDevices?.getDisplayMedia === 'function';
}

export function isScreenshareSupported(hybrid: boolean, nativeAvailable: boolean): boolean {
  if (hybrid) return nativeAvailable;
  return hasDisplayMediaSupport();
}
