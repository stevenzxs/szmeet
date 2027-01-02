import { apiRequest } from './api';

export type RoleStatus = 'active' | 'disabled';

export interface AdminRole {
  id: string;
  code: string;
  name: string;
  description: string;
  isBuiltin: boolean;
  status: RoleStatus;
  userCount: number;
  menuKeys: string[];
  permissionCodes: string[];
}

export interface RolePermissionItem {
  code: string;
  name: string;
  description: string;
}

export interface RolePermissionGroup {
  group: string;
  items: RolePermissionItem[];
}

/** GET /api/v1/admin/permissions 的后端代码常量目录；接口不可用时作为兜底展示。 */
export const PERMISSION_CATALOG: RolePermissionGroup[] = [
  {
    group: '用户管理',
    items: [
      { code: 'users:read', name: '查看用户', description: '查看用户列表与详情' },
      { code: 'users:create', name: '新增用户', description: '创建新的管理后台用户' },
      { code: 'users:update', name: '编辑用户', description: '编辑用户资料、启停与角色' },
      { code: 'users:reset-password', name: '重置密码', description: '重置指定用户的登录密码' },
    ],
  },
  {
    group: '会议预定',
    items: [
      { code: 'scheduled:read', name: '查看预定', description: '查看已预定的会议列表' },
      { code: 'scheduled:cancel', name: '取消预定', description: '取消尚未开始的预定会议' },
    ],
  },
  {
    group: '会议历史',
    items: [
      { code: 'history:read', name: '查看历史', description: '查看已结束会议历史记录' },
      { code: 'history:recording-download', name: '下载录像', description: '下载会议录制文件' },
    ],
  },
  {
    group: '权限管理',
    items: [
      { code: 'roles:read', name: '查看角色', description: '查看角色列表与操作权限目录' },
      { code: 'roles:create', name: '新增角色', description: '创建自定义角色' },
      { code: 'roles:update', name: '编辑角色', description: '编辑角色资料并配置授权' },
      { code: 'roles:delete', name: '删除角色', description: '删除未被引用的自定义角色' },
    ],
  },
  {
    group: '菜单管理',
    items: [
      { code: 'menus:read', name: '查看菜单', description: '查看后台菜单配置' },
      { code: 'menus:create', name: '新增菜单', description: '新增目录、菜单或按钮' },
      { code: 'menus:update', name: '编辑菜单', description: '编辑菜单名称、路由与状态' },
      { code: 'menus:delete', name: '删除菜单', description: '删除未使用的菜单项' },
    ],
  },
  {
    group: '系统管理',
    items: [
      { code: 'settings:read', name: '查看设置', description: '查看外观、SMTP 与会议纪要设置' },
      { code: 'settings:update', name: '更新设置', description: '修改并保存系统设置' },
    ],
  },
];

export const ALL_PERMISSION_CODES: string[] = PERMISSION_CATALOG.flatMap((group) =>
  group.items.map((item) => item.code),
);

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function normalizeRole(raw: Record<string, unknown>): AdminRole {
  const status = raw.status === 'disabled' || raw.status === '停用' ? 'disabled' : 'active';
  return {
    id: String(raw.id ?? raw.ID ?? ''),
    code: String(raw.code ?? raw.Code ?? ''),
    name: String(raw.name ?? raw.Name ?? ''),
    description: String(raw.description ?? raw.Description ?? ''),
    isBuiltin: Boolean(raw.isBuiltin ?? raw.is_builtin ?? raw.IsBuiltin ?? false),
    status,
    userCount: Number(raw.userCount ?? raw.user_count ?? raw.UserCount ?? 0) || 0,
    menuKeys: asStringArray(raw.menuKeys ?? raw.menu_keys),
    permissionCodes: asStringArray(raw.permissionCodes ?? raw.permission_codes),
  };
}

export async function getAdminRoles(): Promise<AdminRole[]> {
  const res = await apiRequest<{
    status?: boolean;
    roles?: unknown;
    data?: unknown;
  }>('/api/v1/admin/roles', { auth: true });
  const list = Array.isArray(res)
    ? res
    : Array.isArray(res?.roles)
      ? res.roles
      : Array.isArray(res?.data)
        ? res.data
        : [];
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map(normalizeRole);
}

export interface CreateRoleInput {
  name: string;
  description?: string;
  menuKeys?: string[];
  permissionCodes?: string[];
}

export interface UpdateRoleInput {
  name?: string;
  description?: string;
  status?: RoleStatus;
  menuKeys?: string[];
  permissionCodes?: string[];
}

export async function createAdminRole(input: CreateRoleInput): Promise<AdminRole> {
  const res = await apiRequest<{ role?: Record<string, unknown> } & Record<string, unknown>>(
    '/api/v1/admin/roles',
    { method: 'POST', auth: true, body: input },
  );
  return normalizeRole((res?.role ?? res) as Record<string, unknown>);
}

export async function updateAdminRole(
  id: string,
  patch: UpdateRoleInput,
): Promise<AdminRole | null> {
  const res = await apiRequest<{ role?: Record<string, unknown> } & Record<string, unknown>>(
    `/api/v1/admin/roles/${encodeURIComponent(id)}`,
    { method: 'PATCH', auth: true, body: patch },
  );
  const role = res?.role ?? (res && 'id' in res ? res : undefined);
  return role ? normalizeRole(role as Record<string, unknown>) : null;
}

export async function deleteAdminRole(id: string): Promise<void> {
  await apiRequest(`/api/v1/admin/roles/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    auth: true,
  });
}

export async function getAdminPermissions(): Promise<RolePermissionGroup[]> {
  try {
    const res = await apiRequest<{ groups?: unknown; permissions?: unknown } | unknown[]>(
      '/api/v1/admin/permissions',
      { auth: true },
    );
    const raw = Array.isArray(res)
      ? res
      : Array.isArray((res as { groups?: unknown })?.groups)
        ? (res as { groups: unknown[] }).groups
        : Array.isArray((res as { permissions?: unknown })?.permissions)
          ? (res as { permissions: unknown[] }).permissions
          : null;
    if (!raw) return PERMISSION_CATALOG;
    const groups: RolePermissionGroup[] = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      // 支持两种形态：{group, items:[...]} 或 {code,name,description,group} 平铺列表。
      if (typeof record.group === 'string' && Array.isArray(record.items)) {
        groups.push({
          group: record.group,
          items: (record.items as Record<string, unknown>[]).map((entry) => ({
            code: String(entry.code ?? ''),
            name: String(entry.name ?? ''),
            description: String(entry.description ?? ''),
          })),
        });
      } else if (typeof record.code === 'string') {
        const groupName = String(record.group ?? '其他');
        const existing = groups.find((g) => g.group === groupName);
        const entry: RolePermissionItem = {
          code: record.code,
          name: String(record.name ?? record.code),
          description: String(record.description ?? ''),
        };
        if (existing) existing.items.push(entry);
        else groups.push({ group: groupName, items: [entry] });
      }
    }
    return groups.length ? groups : PERMISSION_CATALOG;
  } catch {
    return PERMISSION_CATALOG;
  }
}

export function permissionCatalogCodes(catalog: RolePermissionGroup[] = PERMISSION_CATALOG): string[] {
  return catalog.flatMap((group) => group.items.map((item) => item.code));
}

export function roleDisplayName(role: Pick<AdminRole, 'name' | 'code'>): string {
  return role.name ? `${role.name}（${role.code}）` : role.code;
}
