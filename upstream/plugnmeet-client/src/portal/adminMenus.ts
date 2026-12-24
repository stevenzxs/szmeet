import { useSyncExternalStore } from 'react';
import { apiRequest } from './api';
import type { ManagerSection } from './route';

export type MenuTypeValue = '目录' | '菜单' | '按钮';
export type MenuStatusValue = '正常' | '停用';

/** 后端菜单对象（snake_case，契约见 docs/ui/UI-CHANGES.md UI-20261224-05）。 */
export interface AdminMenuDto {
  id: string;
  key: string;
  name: string;
  path: string;
  type: string;
  sort: number;
  status: string;
  parent_id: string | null;
}

/** 历史 localStorage 菜单缓存键，UI-20261224-05 起仅用于清理，不再作为数据源。 */
export const LEGACY_MENUS_STORAGE_KEY = 'pnm.admin-menus.v1';

export function clearLegacyMenus(storage?: Storage): void {
  try {
    storage?.removeItem(LEGACY_MENUS_STORAGE_KEY);
  } catch {
    // 存储不可用时忽略，后端数据源不受影响。
  }
}

export function sortMenus<T extends { sort: number }>(menus: T[]): T[] {
  return [...menus].sort((a, b) => a.sort - b.sort);
}

const NAV_KEY_SECTIONS: Record<string, ManagerSection> = {
  users: 'users',
  scheduled: 'scheduled',
  permissions: 'permissions',
  menus: 'menus',
  history: 'history',
  settings: 'settings',
};

/** 将菜单映射到内置管理模块；无法映射的自定义菜单不进入左侧导航（避免死路由）。 */
export function resolveMenuSection(menu: { key: string; path: string }): ManagerSection | null {
  if (NAV_KEY_SECTIONS[menu.key]) return NAV_KEY_SECTIONS[menu.key];
  const path = menu.path || '';
  const match = path.match(/\/admin\/([a-z-]+)/);
  if (match && NAV_KEY_SECTIONS[match[1]]) return NAV_KEY_SECTIONS[match[1]];
  const query = path.includes('?') ? path.slice(path.indexOf('?') + 1) : '';
  const section = new URLSearchParams(query).get('section');
  if (section && NAV_KEY_SECTIONS[section]) return NAV_KEY_SECTIONS[section];
  return null;
}

export interface AdminNavItem {
  key: string;
  name: string;
  section: ManagerSection;
}

/** 左侧导航渲染规则：非按钮、未停用、按 sort 升序，仅保留可映射到内置模块的菜单。 */
export function deriveNavMenus(menus: AdminMenuDto[]): AdminNavItem[] {
  return sortMenus(menus)
    .filter((menu) => menu.type !== '按钮' && menu.status !== '停用')
    .map((menu) => ({ key: menu.key, name: menu.name, section: resolveMenuSection(menu) }))
    .filter((item): item is AdminNavItem => item.section !== null);
}

let menusState: AdminMenuDto[] = [];
let menusLoaded = false;
let refreshSequence = 0;
const listeners = new Set<() => void>();

function emitMenusChange(): void {
  listeners.forEach((listener) => listener());
}

export function subscribeAdminMenus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAdminMenusSnapshot(): AdminMenuDto[] {
  return menusState;
}

export function getAdminMenusLoadedSnapshot(): boolean {
  return menusLoaded;
}

export interface AdminMenusState {
  menus: AdminMenuDto[];
  loaded: boolean;
}

/** AdminLayout 与 AdminMenusPage 共用的响应式菜单状态源（UI-20261224-05）。 */
export function useAdminMenus(): AdminMenusState {
  const menus = useSyncExternalStore(subscribeAdminMenus, getAdminMenusSnapshot, () => []);
  const loaded = useSyncExternalStore(
    subscribeAdminMenus,
    getAdminMenusLoadedSnapshot,
    () => false,
  );
  return { menus, loaded };
}

export interface AdminMenuPatch {
  name?: string;
  path?: string;
  sort?: number;
  status?: MenuStatusValue;
  type?: MenuTypeValue;
}

/** 从后端拉取菜单并通知全部订阅者（左侧导航 + 菜单管理表格同时刷新）。 */
export async function refreshAdminMenus(): Promise<AdminMenuDto[]> {
  const sequence = ++refreshSequence;
  const res = await apiRequest<{ status: boolean; menus?: AdminMenuDto[] }>('/api/v1/admin/menus', {
    auth: true,
  });
  // 后发先至的响应直接丢弃：保存后触发的刷新必须覆盖挂载时的首次拉取，反之不可。
  if (sequence !== refreshSequence) return menusState;
  menusState = Array.isArray(res.menus) ? res.menus : [];
  menusLoaded = true;
  emitMenusChange();
  return menusState;
}

export function patchAdminMenu(id: string, patch: AdminMenuPatch) {
  return apiRequest<{ status: boolean; menu: AdminMenuDto }>(
    `/api/v1/admin/menus/${encodeURIComponent(id)}`,
    { method: 'PATCH', auth: true, body: patch },
  );
}

export function createAdminMenu(input: AdminMenuPatch & { parent_id?: string | null }) {
  return apiRequest<{ status: boolean; menu: AdminMenuDto }>('/api/v1/admin/menus', {
    method: 'POST',
    auth: true,
    body: input,
  });
}
