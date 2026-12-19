export type PermissionType = '菜单权限' | '按钮权限' | '操作权限';

export interface PermissionItem {
  id: string;
  name: string;
  code: string;
  type: PermissionType;
  roles: string;
  updatedAt: string;
}

export type MenuType = '目录' | '菜单' | '按钮';

export interface MenuItem {
  id: string;
  name: string;
  path: string;
  type: MenuType;
  sort: number;
  status: '正常' | '停用';
  parentId?: string;
}

export const PERMISSIONS_STORAGE_KEY = 'pnm.admin-permissions.v1';
export const MENUS_STORAGE_KEY = 'pnm.admin-menus.v1';

export const DEFAULT_PERMISSIONS: PermissionItem[] = [
  {
    id: 'perm-user-read',
    name: '用户查看',
    code: 'user:read',
    type: '菜单权限',
    roles: '管理员、运营',
    updatedAt: '12月18日',
  },
  {
    id: 'perm-user-update',
    name: '用户编辑',
    code: 'user:update',
    type: '按钮权限',
    roles: '管理员',
    updatedAt: '12月17日',
  },
  {
    id: 'perm-role-assign',
    name: '角色授权',
    code: 'role:assign',
    type: '操作权限',
    roles: '管理员',
    updatedAt: '12月16日',
  },
];

export const DEFAULT_MENUS: MenuItem[] = [
  {
    id: 'menu-meetings',
    name: '会议管理',
    path: '/meetings',
    type: '目录',
    sort: 1,
    status: '正常',
  },
  { id: 'menu-users', name: '用户管理', path: '/users', type: '菜单', sort: 2, status: '正常' },
  {
    id: 'menu-permissions',
    name: '权限管理',
    path: '/permissions',
    type: '菜单',
    sort: 3,
    status: '正常',
  },
  {
    id: 'menu-settings',
    name: '系统设置',
    path: '/settings',
    type: '目录',
    sort: 4,
    status: '正常',
  },
];

function readList<T>(key: string, fallback: T[], storage?: Storage): T[] {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

function writeList<T>(key: string, items: T[], storage?: Storage): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore restricted storage; in-memory state remains usable.
  }
}

export const loadPermissions = (storage?: Storage): PermissionItem[] =>
  readList(PERMISSIONS_STORAGE_KEY, DEFAULT_PERMISSIONS, storage);

export const savePermissions = (items: PermissionItem[], storage?: Storage): void =>
  writeList(PERMISSIONS_STORAGE_KEY, items, storage);

export const loadMenus = (storage?: Storage): MenuItem[] =>
  readList(MENUS_STORAGE_KEY, DEFAULT_MENUS, storage);

export const saveMenus = (items: MenuItem[], storage?: Storage): void =>
  writeList(MENUS_STORAGE_KEY, items, storage);

export function createLocalId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
