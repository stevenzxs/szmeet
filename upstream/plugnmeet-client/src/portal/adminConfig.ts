export type PermissionType = '菜单权限' | '按钮权限' | '操作权限';

export interface PermissionItem {
  id: string;
  name: string;
  code: string;
  type: PermissionType;
  roles: string;
  updatedAt: string;
}

export const PERMISSIONS_STORAGE_KEY = 'pnm.admin-permissions.v1';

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

export function createLocalId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
