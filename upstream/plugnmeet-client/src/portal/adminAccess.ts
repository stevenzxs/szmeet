import { ApiError, type PortalUser } from './api';

export type AdminAccess =
  | { state: 'authorized'; user: PortalUser }
  | { state: 'forbidden' }
  | { state: 'unauthorized'; message: string }
  | { state: 'error'; message: string };

export async function checkAdminAccess(loadUser: () => Promise<PortalUser>): Promise<AdminAccess> {
  try {
    const user = await loadUser();
    return user.role === 'admin' ? { state: 'authorized', user } : { state: 'forbidden' };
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
