import { ApiError, type PortalUser } from './api';

export type AdminAccess =
  | { state: 'authorized'; user: PortalUser }
  | { state: 'forbidden' }
  | { state: 'unauthorized'; message: string }
  | { state: 'error'; message: string };

export async function checkAdminAccess(loadUser: () => Promise<PortalUser>): Promise<AdminAccess> {
  try {
    const user = await loadUser();
    // Any signed-in account can enter the manager shell; the sidebar and
    // actions are driven by the authorized menus/permissions from /auth/me.
    // Accounts with no authorized menus see the empty state instead of being
    // redirected away.
    return { state: 'authorized', user };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return { state: 'unauthorized', message: error.message };
    }
    return {
      state: 'error',
      message: error instanceof Error ? error.message : '管理员身份验证失败，请重试。',
    };
  }
}
