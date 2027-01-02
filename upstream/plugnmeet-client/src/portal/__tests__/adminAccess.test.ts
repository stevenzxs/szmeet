import { describe, expect, it } from 'vitest';
import { checkAdminAccess } from '../adminAccess';
import { getProtectedRouteView } from '../protectedRoute';
import { ApiError } from '../api';
import type { PortalUser } from '../api';

const admin: PortalUser = { id: 1, username: 'admin', email: 'a@example.com', role: 'admin' };
const regular: PortalUser = { id: 2, username: 'member', email: 'm@example.com', role: 'user' };

describe('checkAdminAccess', () => {
  it('authorizes an administrator returned by the session endpoint', async () => {
    await expect(checkAdminAccess(async () => admin)).resolves.toEqual({
      state: 'authorized',
      user: admin,
    });
  });

  it('authorizes any signed-in account into the manager shell (menus/permissions drive access)', async () => {
    await expect(checkAdminAccess(async () => regular)).resolves.toEqual({
      state: 'authorized',
      user: regular,
    });
  });

  it('returns a visible error when session validation fails', async () => {
    await expect(
      checkAdminAccess(async () => {
        throw new Error('network unavailable');
      }),
    ).resolves.toEqual({
      state: 'error',
      message: 'network unavailable',
    });
  });

  it('identifies an expired session as requiring sign-in instead of retry', async () => {
    await expect(
      checkAdminAccess(async () => {
        throw new ApiError(401, 'expired');
      }),
    ).resolves.toEqual({
      state: 'unauthorized',
      message: 'expired',
    });
  });
});

describe('getProtectedRouteView', () => {
  it('shows a checking state before redirecting an unauthenticated protected route', () => {
    expect(getProtectedRouteView(false, false)).toBe('checking');
  });

  it('shows the route once a protected session exists', () => {
    expect(getProtectedRouteView(false, true)).toBe('route');
  });

  it('does not change the root-route session gate', () => {
    expect(getProtectedRouteView(true, false)).toBe('route');
  });
});
