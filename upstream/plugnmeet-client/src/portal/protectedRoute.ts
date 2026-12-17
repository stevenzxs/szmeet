export type ProtectedRouteView = 'checking' | 'route';

export function getProtectedRouteView(isRoot: boolean, hasSession: boolean): ProtectedRouteView {
  return !isRoot && !hasSession ? 'checking' : 'route';
}
