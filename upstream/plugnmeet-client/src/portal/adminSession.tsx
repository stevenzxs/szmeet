import React, { createContext, useContext, useMemo } from 'react';
import type { PortalUser } from './api';
import type { AdminMenuDto } from './adminMenus';
import { getAuthorizedMenus, resolveMenuSectionForRoute, type ManagerSection } from './route';

export interface AdminSessionValue {
  user: PortalUser;
  menus: AdminMenuDto[];
  permissions: string[];
  /** 是否有权限（内置 admin 始终视为拥有全部权限）。 */
  can: (code: string) => boolean;
  hasMenu: (section: ManagerSection) => boolean;
}

/**
 * 静态完整权限集合。仅用于未挂载 AdminSessionProvider 的独立页面/单元测试场景；
 * 真实管理后台始终由 /auth/me 返回的 permissions 驱动（无权限不渲染）。
 */
export const DEFAULT_ADMIN_PERMISSIONS: string[] = [
  'users:read',
  'users:create',
  'users:update',
  'users:reset-password',
  'scheduled:read',
  'scheduled:cancel',
  'history:read',
  'history:recording-download',
  'roles:read',
  'roles:create',
  'roles:update',
  'roles:delete',
  'menus:read',
  'menus:create',
  'menus:update',
  'menus:delete',
  'settings:read',
  'settings:update',
];

const fullSession: AdminSessionValue = {
  user: { id: 0, username: '', email: '', role: 'admin' },
  menus: [],
  permissions: DEFAULT_ADMIN_PERMISSIONS,
  can: () => true,
  hasMenu: () => true,
};

const AdminSessionContext = createContext<AdminSessionValue>(fullSession);

export function createAdminSessionValue(input: {
  user: PortalUser;
  menus: AdminMenuDto[];
  permissions: string[];
}): AdminSessionValue {
  const isAdmin = input.user.role === 'admin';
  const permissions = Array.isArray(input.permissions) ? input.permissions : [];
  const permissionSet = new Set(isAdmin ? DEFAULT_ADMIN_PERMISSIONS : permissions);
  const authorizedMenus = getAuthorizedMenus(input.menus || []);
  const sections = new Set(
    authorizedMenus
      .map((menu) => resolveMenuSectionForRoute(menu))
      .filter((value): value is ManagerSection => value !== null),
  );
  return {
    user: input.user,
    menus: Array.isArray(input.menus) ? input.menus : [],
    permissions: isAdmin ? DEFAULT_ADMIN_PERMISSIONS : permissions,
    can: (code) => isAdmin || permissionSet.has(code),
    hasMenu: (section) => isAdmin || sections.has(section),
  };
}

export const AdminSessionProvider: React.FC<{
  value: AdminSessionValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <AdminSessionContext.Provider value={value}>{children}</AdminSessionContext.Provider>
);

export function useAdminSession(): AdminSessionValue {
  return useContext(AdminSessionContext);
}

export function useAdminPermissions() {
  const session = useAdminSession();
  return useMemo(
    () => ({
      can: session.can,
      permissions: session.permissions,
      hasMenu: session.hasMenu,
    }),
    [session],
  );
}

export function hasPermission(permissions: string[], code: string): boolean {
  return permissions.includes(code);
}
