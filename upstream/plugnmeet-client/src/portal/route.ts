export function getPortalRoute(hash: string): { route: string; isRoot: boolean } {
  if (!hash) return { route: '/', isRoot: true };
  const route = hash.replace(/^#/, '') || '/';
  if (route === '/manager' || route.startsWith('/manager?')) {
    return { route: '/manager', isRoot: false };
  }
  if (route === '/login' || route.startsWith('/login?')) {
    return { route: '/login', isRoot: false };
  }
  if (route === '/register' || route.startsWith('/register?')) {
    return { route: '/register', isRoot: false };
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

/** Built-in tie-break order when two authorized menus share the same sort value. */
export const MANAGER_SECTION_ORDER: readonly ManagerSection[] = [
  'users',
  'scheduled',
  'permissions',
  'menus',
  'history',
  'settings',
];

const SECTION_BY_KEY: Record<string, ManagerSection> = {
  users: 'users',
  scheduled: 'scheduled',
  permissions: 'permissions',
  menus: 'menus',
  history: 'history',
  settings: 'settings',
};

export function resolveMenuSectionForRoute(menu: {
  key?: string;
  path?: string;
}): ManagerSection | null {
  if (menu.key && SECTION_BY_KEY[menu.key]) return SECTION_BY_KEY[menu.key];
  const path = menu.path || '';
  const match = path.match(/\/admin\/([a-z-]+)/);
  if (match && SECTION_BY_KEY[match[1]]) return SECTION_BY_KEY[match[1]];
  const query = path.includes('?') ? path.slice(path.indexOf('?') + 1) : '';
  const section = new URLSearchParams(query).get('section');
  if (section && SECTION_BY_KEY[section]) return SECTION_BY_KEY[section];
  return null;
}

/**
 * Parses the requested manager section from the hash. Returns null when no
 * explicit supported section is present (unknown/default now resolves from
 * the current user's authorized menus instead of hard-coded `users`).
 */
export function getManagerSection(hash: string): ManagerSection | null {
  const route = hash.replace(/^#/, '');
  if (route.startsWith('/admin/scheduled')) return 'scheduled';
  if (route.startsWith('/admin/permissions')) return 'permissions';
  if (route.startsWith('/admin/menus')) return 'menus';
  if (route.startsWith('/admin/history')) return 'history';
  if (route.startsWith('/admin/settings')) return 'settings';
  if (route.startsWith('/admin/users')) return 'users';
  const query = route.includes('?') ? route.slice(route.indexOf('?') + 1) : '';
  const section = new URLSearchParams(query).get('section');
  return MANAGER_SECTIONS.includes(section as ManagerSection) ? (section as ManagerSection) : null;
}

export interface AuthorizedMenuLike {
  key?: string;
  path?: string;
  name?: string;
  sort?: number;
  type?: string;
  status?: string;
  section?: ManagerSection;
}

/** Enabled, authorized menus ordered by sort asc, then built-in order. */
export function getAuthorizedMenus<T extends AuthorizedMenuLike>(menus: T[]): T[] {
  return menus
    .filter((menu) => menu.status !== '停用' && menu.type !== '按钮')
    .filter((menu) => Boolean(menu.section ?? resolveMenuSectionForRoute(menu)))
    .map((menu, index) => ({ menu, index }))
    .sort((a, b) => {
      const sortDiff = (a.menu.sort ?? 0) - (b.menu.sort ?? 0);
      if (sortDiff !== 0) return sortDiff;
      const sectionA = a.menu.section ?? resolveMenuSectionForRoute(a.menu);
      const sectionB = b.menu.section ?? resolveMenuSectionForRoute(b.menu);
      const orderA = MANAGER_SECTION_ORDER.indexOf(sectionA as ManagerSection);
      const orderB = MANAGER_SECTION_ORDER.indexOf(sectionB as ManagerSection);
      const rankA = orderA === -1 ? Number.MAX_SAFE_INTEGER : orderA;
      const rankB = orderB === -1 ? Number.MAX_SAFE_INTEGER : orderB;
      if (rankA !== rankB) return rankA - rankB;
      return a.index - b.index;
    })
    .map(({ menu }) => menu);
}

/**
 * Chooses the section to show. The requested section wins only when it is
 * present in the authorized menus; otherwise the smallest-sort authorized
 * menu is selected (null when the user has no accessible menu).
 */
export function resolveManagerSection(
  section: ManagerSection | null | undefined,
  authorizedMenus: AuthorizedMenuLike[],
): ManagerSection | null {
  const ordered = getAuthorizedMenus(authorizedMenus);
  const sections = ordered
    .map((menu) => menu.section ?? resolveMenuSectionForRoute(menu))
    .filter((value): value is ManagerSection => value !== null);
  if (section && sections.includes(section)) return section;
  return sections[0] ?? null;
}

/**
 * Validates an internal portal redirect target from a hash/query value.
 * Only same-document hash routes are allowed; external URLs, protocol-relative
 * paths, backslashes and auth pages themselves are rejected to prevent open
 * redirects and login loops.
 */
export function sanitizePortalRedirect(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value) return null;
  if (value.startsWith('#')) value = value.slice(1);
  if (!value.startsWith('/') || value.startsWith('//')) return null;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) || value.includes('://')) return null;
  if (
    value === '/login' ||
    value.startsWith('/login?') ||
    value === '/register' ||
    value.startsWith('/register?')
  ) {
    return null;
  }
  return `#${value}`;
}

/** Builds the login hash while keeping a safe view of the originally requested target. */
export function buildLoginHash(redirectHash?: string | null): string {
  const target = sanitizePortalRedirect(redirectHash);
  if (!target) return '#/login';
  const encoded = encodeURIComponent(target).replace(/%2F/gi, '/');
  return `#/login?redirect=${encoded}`;
}

/** Returns the safe post-login target from the current login hash, defaulting to home. */
export function getPostLoginHash(loginHash: string): string {
  const raw = loginHash.replace(/^#/, '');
  const queryIndex = raw.indexOf('?');
  if (queryIndex === -1) return '#/home';
  const params = new URLSearchParams(raw.slice(queryIndex + 1));
  return sanitizePortalRedirect(params.get('redirect')) ?? '#/home';
}
