import { describe, expect, it } from 'vitest';
import { getHomeTab, getHomeTabHash, getManagerSection, getPortalRoute } from '../route';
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

  it('preserves a history tab query on the home hash route', () => {
    expect(getPortalRoute('#/home?tab=history')).toEqual({
      route: '/home?tab=history',
      isRoot: false,
    });
  });
});

describe('getManagerSection', () => {
  it('defaults to users and resolves supported section queries', () => {
    expect(getManagerSection('#/manager')).toBe('users');
    expect(getManagerSection('#/manager?section=users')).toBe('users');
    expect(getManagerSection('#/manager?section=scheduled')).toBe('scheduled');
    expect(getManagerSection('#/manager?section=permissions')).toBe('permissions');
    expect(getManagerSection('#/manager?section=menus')).toBe('menus');
    expect(getManagerSection('#/manager?section=history')).toBe('history');
  });

  it('maps legacy admin routes and defaults invalid sections to users', () => {
    expect(getManagerSection('#/admin/users')).toBe('users');
    expect(getManagerSection('#/admin/scheduled')).toBe('scheduled');
    expect(getManagerSection('#/admin/permissions')).toBe('permissions');
    expect(getManagerSection('#/admin/menus')).toBe('menus');
    expect(getManagerSection('#/admin/history')).toBe('history');
    expect(getManagerSection('#/manager?section=unknown')).toBe('users');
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
    expect(adminManager).toContain('section ===');
    expect(adminManager).toContain('initialSection');
    expect(adminManager).toContain('onSectionChange={setSection}');
    expect(adminManager).toContain('role="status"');
    expect(adminManager).toContain('role="alert"');
    expect(adminManager).toContain('verifyAdmin()');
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
