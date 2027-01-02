import { describe, expect, it } from 'vitest';
import {
  buildLoginHash,
  getAuthorizedMenus,
  getHomeTab,
  getHomeTabHash,
  getManagerSection,
  getPortalRoute,
  getPostLoginHash,
  resolveManagerSection,
  sanitizePortalRedirect,
  type AuthorizedMenuLike,
} from '../route';
import { readFileSync } from 'node:fs';

describe('getPortalRoute', () => {
  it('treats an empty hash as the root entry', () => {
    expect(getPortalRoute('')).toEqual({ route: '/', isRoot: true });
  });

  it('preserves explicit hash routes', () => {
    expect(getPortalRoute('#/login')).toEqual({ route: '/login', isRoot: false });
    expect(getPortalRoute('#/register')).toEqual({ route: '/register', isRoot: false });
    expect(getPortalRoute('#/admin/users')).toEqual({ route: '/manager', isRoot: false });
  });

  it('normalizes manager and legacy admin hashes to one route', () => {
    expect(getPortalRoute('#/manager')).toEqual({ route: '/manager', isRoot: false });
    expect(getPortalRoute('#/admin/users')).toEqual({ route: '/manager', isRoot: false });
    expect(getPortalRoute('#/admin/scheduled')).toEqual({ route: '/manager', isRoot: false });
    expect(getPortalRoute('#/admin/permissions')).toEqual({ route: '/manager', isRoot: false });
    expect(getPortalRoute('#/admin/menus')).toEqual({ route: '/manager', isRoot: false });
    expect(getPortalRoute('#/admin/history')).toEqual({ route: '/manager', isRoot: false });
  });

  it('normalizes login/register hashes carrying a redirect query', () => {
    expect(getPortalRoute('#/login?redirect=%23%2Fjoin%2F123456789')).toEqual({
      route: '/login',
      isRoot: false,
    });
    expect(getPortalRoute('#/register?redirect=%23%2Fjoin%2F123456789')).toEqual({
      route: '/register',
      isRoot: false,
    });
  });

  it('preserves a history tab query on the home hash route', () => {
    expect(getPortalRoute('#/home?tab=history')).toEqual({
      route: '/home?tab=history',
      isRoot: false,
    });
  });
});

describe('getManagerSection', () => {
  it('returns null when the hash has no explicit supported section', () => {
    expect(getManagerSection('#/manager')).toBeNull();
    expect(getManagerSection('#/manager?section=unknown')).toBeNull();
    expect(getManagerSection('#/manager?section=users')).toBe('users');
    expect(getManagerSection('#/manager?section=scheduled')).toBe('scheduled');
    expect(getManagerSection('#/manager?section=permissions')).toBe('permissions');
    expect(getManagerSection('#/manager?section=menus')).toBe('menus');
    expect(getManagerSection('#/manager?section=history')).toBe('history');
    expect(getManagerSection('#/manager?section=settings')).toBe('settings');
  });

  it('maps legacy admin routes', () => {
    expect(getManagerSection('#/admin/users')).toBe('users');
    expect(getManagerSection('#/admin/scheduled')).toBe('scheduled');
    expect(getManagerSection('#/admin/permissions')).toBe('permissions');
    expect(getManagerSection('#/admin/menus')).toBe('menus');
    expect(getManagerSection('#/admin/history')).toBe('history');
  });

  it('resolves the default section from authorized menus by sort then builtin order', () => {
    const menus: AuthorizedMenuLike[] = [
      { key: 'settings', path: '/admin/settings', sort: 5, type: '菜单', status: '正常' },
      { key: 'scheduled', path: '/admin/scheduled', sort: 1, type: '菜单', status: '正常' },
      { key: 'users', path: '/admin/users', sort: 1, type: '菜单', status: '正常' },
      { key: 'off', path: '/admin/history', sort: 0, type: '菜单', status: '停用' },
    ];
    const authorized = getAuthorizedMenus(menus);
    expect(authorized.map((m) => m.key)).toEqual(['users', 'scheduled', 'settings']);
    expect(resolveManagerSection(null, menus)).toBe('users');
    expect(resolveManagerSection('settings', menus)).toBe('settings');
    // Unauthorized requested section falls back to the smallest authorized menu.
    expect(resolveManagerSection('permissions', menus)).toBe('users');
    expect(resolveManagerSection(null, [])).toBeNull();
  });
});

describe('admin manager shell contract', () => {
  const adminLayout = readFileSync(
    new URL('../components/AdminLayout.tsx', import.meta.url),
    'utf8',
  );

  it('uses internal section controls without replacing the route hash', () => {
    expect(adminLayout).toContain('onSectionChange');
    expect(adminLayout).toContain('type="button"');
    expect(adminLayout).not.toContain("href: '#/admin/");
    expect(adminLayout).toContain("aria-current={isActive ? 'page' : undefined}");
  });

  it('keeps the shell around the selected section content', () => {
    const adminManager = readFileSync(
      new URL('../pages/AdminManagerPage.tsx', import.meta.url),
      'utf8',
    );
    expect(adminManager).toContain('<AdminLayout');
    expect(adminManager).toContain('resolvedSection');
    expect(adminManager).toContain('initialSection');
    expect(adminManager).toContain('resolveManagerSection');
    expect(adminManager).toContain('onSectionChange={handleSectionChange}');
    expect(adminManager).toContain('role="status"');
    expect(adminManager).toContain('role="alert"');
    expect(adminManager).toContain('verifyAdmin()');
  });
});

describe('portal login redirect safety (TC-FB-003 / TC-FB-004)', () => {
  it('keeps an invite join target across the login hash', () => {
    const loginHash = buildLoginHash('#/join/123456789');
    expect(loginHash).toBe('#/login?redirect=%23%2Fjoin%2F123456789');
    expect(getPostLoginHash(loginHash)).toBe('#/join/123456789');
    expect(getPostLoginHash('#/login')).toBe('#/home');
  });

  it('rejects external, protocol-relative and auth-loop targets', () => {
    for (const unsafe of [
      'https://evil.example/phish',
      '//evil.example/phish',
      '#//evil.example',
      'javascript:alert(1)',
      '/login',
      '/login?redirect=%23%2Fjoin%2F123456789',
      '/register',
      '/join/123\\evil',
    ]) {
      expect(sanitizePortalRedirect(unsafe)).toBeNull();
    }
    expect(sanitizePortalRedirect('/join/123456789')).toBe('#/join/123456789');
    expect(buildLoginHash('https://evil.example')).toBe('#/login');
    expect(getPostLoginHash('#/login?redirect=https%3A%2F%2Fevil.example')).toBe('#/home');
  });
});

describe('getHomeTab', () => {
  it('selects history from the home hash query', () => {
    expect(getHomeTab('#/home?tab=history')).toBe('history');
    expect(getHomeTab('#/home?tab=history&view=minutes')).toBe('history');
  });

  it('defaults to scheduled for other hashes', () => {
    expect(getHomeTab('#/home')).toBe('scheduled');
    expect(getHomeTab('#/home?tab=other')).toBe('scheduled');
  });

  it('requires an exact tab query value instead of substring matching', () => {
    expect(getHomeTab('#/home?tab=historyx')).toBe('scheduled');
    expect(getHomeTab('#/home?foo=tab=history')).toBe('scheduled');
    expect(getHomeTab('#/home?tab=')).toBe('scheduled');
    expect(getHomeTab('')).toBe('scheduled');
  });

  it('builds canonical home hashes per tab', () => {
    expect(getHomeTabHash('history')).toBe('#/home?tab=history');
    expect(getHomeTabHash('scheduled')).toBe('#/home');
  });
});
