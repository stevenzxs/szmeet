export function getPortalRoute(hash: string): { route: string; isRoot: boolean } {
  if (!hash) return { route: '/', isRoot: true };
  const route = hash.replace(/^#/, '') || '/';
  if (route === '/manager' || route.startsWith('/manager?')) {
    return { route: '/manager', isRoot: false };
  }
  if (
    route.startsWith('/admin/users') ||
    route.startsWith('/admin/scheduled') ||
    route.startsWith('/admin/permissions') ||
    route.startsWith('/admin/menus') ||
    route.startsWith('/admin/history') ||
    route.startsWith('/admin/settings')
  ) {
    return { route: '/manager', isRoot: false };
  }
  return { route, isRoot: false };
}

export type HomeTab = 'scheduled' | 'history';

export function getHomeTab(hash: string): HomeTab {
  const route = hash.replace(/^#/, '');
  const queryIndex = route.indexOf('?');
  if (queryIndex === -1) return 'scheduled';
  const tab = new URLSearchParams(route.slice(queryIndex + 1)).get('tab');
  return tab === 'history' ? 'history' : 'scheduled';
}

export function getHomeTabHash(tab: HomeTab): string {
  return tab === 'history' ? '#/home?tab=history' : '#/home';
}

export type ManagerSection =
  | 'users'
  | 'scheduled'
  | 'permissions'
  | 'menus'
  | 'history'
  | 'settings';

export const MANAGER_SECTIONS: readonly ManagerSection[] = [
  'users',
  'scheduled',
  'permissions',
  'menus',
  'history',
  'settings',
];

export function getManagerSection(hash: string): ManagerSection {
  const route = hash.replace(/^#/, '');
  if (route.startsWith('/admin/scheduled')) return 'scheduled';
  if (route.startsWith('/admin/permissions')) return 'permissions';
  if (route.startsWith('/admin/menus')) return 'menus';
  if (route.startsWith('/admin/history')) return 'history';
  if (route.startsWith('/admin/settings')) return 'settings';
  const query = route.includes('?') ? route.slice(route.indexOf('?') + 1) : '';
  const section = new URLSearchParams(query).get('section');
  return MANAGER_SECTIONS.includes(section as ManagerSection)
    ? (section as ManagerSection)
    : 'users';
}
