export function getPortalRoute(hash: string): { route: string; isRoot: boolean } {
  if (!hash) return { route: '/', isRoot: true };
  return { route: hash.replace(/^#/, '') || '/', isRoot: false };
}

export function getHomeTab(hash: string): 'scheduled' | 'history' {
  return hash.includes('tab=history') ? 'history' : 'scheduled';
}
