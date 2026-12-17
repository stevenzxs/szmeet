import { describe, expect, it } from 'vitest';
import { getHomeTab, getPortalRoute } from '../route';

describe('getPortalRoute', () => {
  it('treats an empty hash as the root entry', () => {
    expect(getPortalRoute('')).toEqual({ route: '/', isRoot: true });
  });

  it('preserves explicit hash routes', () => {
    expect(getPortalRoute('#/login')).toEqual({ route: '/login', isRoot: false });
    expect(getPortalRoute('#/register')).toEqual({ route: '/register', isRoot: false });
    expect(getPortalRoute('#/admin/users')).toEqual({ route: '/admin/users', isRoot: false });
  });

  it('preserves a history tab query on the home hash route', () => {
    expect(getPortalRoute('#/home?tab=history')).toEqual({
      route: '/home?tab=history',
      isRoot: false,
    });
  });
});

describe('getHomeTab', () => {
  it('selects history from the home hash query', () => {
    expect(getHomeTab('#/home?tab=history')).toBe('history');
  });

  it('defaults to scheduled for other hashes', () => {
    expect(getHomeTab('#/home')).toBe('scheduled');
    expect(getHomeTab('#/home?tab=other')).toBe('scheduled');
  });
});
