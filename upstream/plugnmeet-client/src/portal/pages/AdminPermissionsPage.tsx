import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarEvent,
  History,
  LayoutSidebar,
  Pencil,
  Plus,
  Settings,
  ShieldCheck,
  Trash,
  Users,
} from '@ricons/tabler';
import AdminViewToggle from '../components/AdminViewToggle';
import AdminDataCard, { LoadingOverlay } from '../components/admin/AdminDataCard';
import AdminFilterBar, { filterInputCls, filterLabelCls } from '../components/admin/AdminFilterBar';
import AdminPagination, { clampPage } from '../components/admin/AdminPagination';
import TableIconButton from '../components/admin/TableIconButton';
import { useAdminViewPreference } from '../hooks/useAdminViewPreference';
import {
  PERMISSION_CATALOG,
  createAdminRole,
  deleteAdminRole,
  getAdminPermissions,
  getAdminRoles,
  permissionCatalogCodes,
  updateAdminRole,
  type AdminRole,
  type RolePermissionGroup,
  type RoleStatus,
} from '../adminRoles';
import { refreshAdminMenus, sortMenus, useAdminMenus, type AdminMenuDto } from '../adminMenus';
import { useAdminPermissions } from '../adminSession';
import { showToast } from '../toast';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { Textarea } from '../../components/ui/textarea';
import { cn } from '../../lib/utils';
import { ErrorBanner, TextField } from '../ui';

const PERMISSION_MENU_KEY: Record<string, string> = {
  users: 'users',
  scheduled: 'scheduled',
  history: 'history',
  roles: 'permissions',
  menus: 'menus',
  settings: 'settings',
};

const GROUP_ICONS: Record<string, typeof Users> = {
  用户管理: Users,
  会议预定: CalendarEvent,
  会议历史: History,
  权限管理: ShieldCheck,
  菜单管理: LayoutSidebar,
  系统管理: Settings,
};

const CATALOG_COLUMN_ORDER: string[][] = [
  ['用户管理', '会议历史', '菜单管理'],
  ['会议预定', '权限管理', '系统管理'],
];

type RoleFilterType = 'all' | 'builtin' | 'custom';

function isBuiltinRole(role: AdminRole): boolean {
  return role.isBuiltin || role.code === 'admin' || role.code === 'user';
}

function menuSectionKey(menu: AdminMenuDto): string | null {
  return menu.key && PERMISSION_MENU_KEY[menu.key] ? menu.key : null;
}

function permissionMenuKey(code: string): string | null {
  const prefix = code.split(':')[0];
  return PERMISSION_MENU_KEY[prefix] ?? null;
}

function triState(checked: boolean, partial: boolean): boolean | 'indeterminate' {
  if (checked) return true;
  if (partial) return 'indeterminate';
  return false;
}

const AdminPermissionsPage: React.FC = () => {
  const { can } = useAdminPermissions();
  const [tab, setTab] = useState<'roles' | 'catalog'>('roles');
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [catalog, setCatalog] = useState<RolePermissionGroup[]>(PERMISSION_CATALOG);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [keyword, setKeyword] = useState('');
  const [type, setType] = useState<RoleFilterType>('all');
  const [applied, setApplied] = useState<{ keyword: string; type: RoleFilterType }>({
    keyword: '',
    type: 'all',
  });
  const [page, setPage] = useState(1);
  const { view, setView } = useAdminViewPreference('permissions');
  const pageSize = 10;

  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createDescription, setCreateDescription] = useState('');
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  const [editTarget, setEditTarget] = useState<AdminRole | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editStatus, setEditStatus] = useState<RoleStatus>('active');
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AdminRole | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);

  const [authTarget, setAuthTarget] = useState<AdminRole | null>(null);
  const [authMenuKeys, setAuthMenuKeys] = useState<string[]>([]);
  const [authPermissionCodes, setAuthPermissionCodes] = useState<string[]>([]);
  const [authError, setAuthError] = useState('');
  const [savingAuth, setSavingAuth] = useState(false);
  const [menusReloading, setMenusReloading] = useState(false);
  const { menus } = useAdminMenus();

  const loadRoles = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await getAdminRoles();
      setRoles(list);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '加载角色列表失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRoles();
    void getAdminPermissions().then((groups) => setCatalog(groups));
  }, [loadRoles]);

  const enabledMenus = useMemo(
    () => sortMenus(menus.filter((menu) => menu.status !== '停用' && menu.type !== '按钮')),
    [menus],
  );

  const filtered = useMemo(() => {
    const kw = applied.keyword.trim().toLowerCase();
    return roles.filter((role) => {
      const matchesKeyword =
        !kw ||
        role.name.toLowerCase().includes(kw) ||
        role.code.toLowerCase().includes(kw);
      const matchesType =
        applied.type === 'all' ||
        (applied.type === 'builtin' ? isBuiltinRole(role) : !isBuiltinRole(role));
      return matchesKeyword && matchesType;
    });
  }, [roles, applied]);

  const currentPage = clampPage(page, filtered.length, pageSize);
  const paged = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const canCreate = can('roles:create');
  const canUpdate = can('roles:update');
  const canDelete = can('roles:delete');

  const openCreate = () => {
    setCreateName('');
    setCreateDescription('');
    setCreateError('');
    setCreateOpen(true);
  };

  const submitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = createName.trim();
    if (!name) {
      setCreateError('请输入角色名称');
      return;
    }
    setCreating(true);
    setCreateError('');
    try {
      const created = await createAdminRole({
        name,
        description: createDescription.trim(),
      });
      showToast('角色已创建');
      setCreateOpen(false);
      await loadRoles();
      // 创建成功后接着打开授权弹窗。
      setAuthTarget(
        created.id
          ? created
          : { ...created, name, description: createDescription.trim(), menuKeys: [], permissionCodes: [] },
      );
      setAuthMenuKeys(created.menuKeys || []);
      setAuthPermissionCodes(created.permissionCodes || []);
      setAuthError('');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '创建角色失败';
      setCreateError(message.toLowerCase().includes('exist') || message.includes('已存在') ? '角色名称已存在' : message);
    } finally {
      setCreating(false);
    }
  };

  const openEdit = (role: AdminRole) => {
    if (isBuiltinRole(role)) return;
    setEditTarget(role);
    setEditName(role.name);
    setEditDescription(role.description || '');
    setEditStatus(role.status === 'disabled' ? 'disabled' : 'active');
    setEditError('');
  };

  const submitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    const name = editName.trim();
    if (!name) {
      setEditError('请输入角色名称');
      return;
    }
    setSavingEdit(true);
    setEditError('');
    try {
      await updateAdminRole(editTarget.id, {
        name,
        description: editDescription.trim(),
        status: editStatus,
      });
      showToast('角色已保存');
      setEditTarget(null);
      await loadRoles();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '保存角色失败';
      setEditError(message.toLowerCase().includes('exist') || message.includes('已存在') ? '角色名称已存在' : message);
    } finally {
      setSavingEdit(false);
    }
  };

  const openDelete = (role: AdminRole) => {
    if (isBuiltinRole(role) || role.userCount > 0) return;
    setDeleteTarget(role);
    setDeleteError('');
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    if (deleteTarget.userCount > 0) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteAdminRole(deleteTarget.id);
      showToast('角色已删除');
      setDeleteTarget(null);
      await loadRoles();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '删除角色失败';
      setDeleteError(message);
      showToast(message);
    } finally {
      setDeleting(false);
    }
  };

  const openAuthorize = async (role: AdminRole) => {
    const builtinAdmin = isBuiltinRole(role) && role.code === 'admin';
    const builtinOther = isBuiltinRole(role) && !builtinAdmin;
    setAuthTarget(role);
    setAuthError('');
    if (builtinAdmin) {
      setAuthMenuKeys(enabledMenus.map((menu) => menu.key));
      setAuthPermissionCodes(permissionCatalogCodes(catalog));
    } else if (builtinOther) {
      setAuthMenuKeys([]);
      setAuthPermissionCodes([]);
    } else {
      setAuthMenuKeys(role.menuKeys || []);
      setAuthPermissionCodes(role.permissionCodes || []);
    }
    if (!menus.length) {
      setMenusReloading(true);
      try {
        await refreshAdminMenus();
      } catch {
        // 菜单加载失败时保留当前选择，允许稍后重试。
      } finally {
        setMenusReloading(false);
      }
    }
  };

  // 打开内置 admin 授权时，菜单异步加载完成后补齐全部勾选（只读展示）。
  useEffect(() => {
    if (!authTarget) return;
    if (isBuiltinRole(authTarget) && authTarget.code === 'admin' && enabledMenus.length) {
      setAuthMenuKeys(enabledMenus.map((menu) => menu.key));
    }
  }, [authTarget, enabledMenus]);

  const toggleMenuKey = (key: string) => {
    setAuthMenuKeys((previous) =>
      previous.includes(key) ? previous.filter((item) => item !== key) : [...previous, key],
    );
  };

  const togglePermissionCode = (code: string) => {
    setAuthPermissionCodes((previous) =>
      previous.includes(code) ? previous.filter((item) => item !== code) : [...previous, code],
    );
  };

  const saveAuthorization = async () => {
    if (!authTarget || isBuiltinRole(authTarget)) return;
    setSavingAuth(true);
    setAuthError('');
    try {
      await updateAdminRole(authTarget.id, {
        menuKeys: authMenuKeys,
        permissionCodes: authPermissionCodes,
      });
      showToast('授权已保存');
      setAuthTarget(null);
      await loadRoles();
    } catch (cause) {
      setAuthError(cause instanceof Error ? cause.message : '保存授权失败');
    } finally {
      setSavingAuth(false);
    }
  };

  const authBuiltin = authTarget ? isBuiltinRole(authTarget) : false;
  const authBuiltinAdmin = authBuiltin && authTarget?.code === 'admin';
  const selectedMenuKeys = authBuiltinAdmin
    ? enabledMenus.map((menu) => menu.key)
    : authMenuKeys;
  const selectedPermissionCodes = authBuiltinAdmin
    ? permissionCatalogCodes(catalog)
    : authBuiltin
      ? []
      : authPermissionCodes;
  const allMenuKeys = enabledMenus.map((menu) => menu.key);
  const allSelectedMenus =
    allMenuKeys.length > 0 && allMenuKeys.every((key) => selectedMenuKeys.includes(key));
  const someSelectedMenus = allMenuKeys.some((key) => selectedMenuKeys.includes(key));
  const unmatchedPermissions = selectedPermissionCodes.some((code) => {
    const menuKey = permissionMenuKey(code);
    return menuKey !== null && !selectedMenuKeys.includes(menuKey);
  });
  const catalogCodes = permissionCatalogCodes(catalog);
  const selectedPermissionSet = new Set(selectedPermissionCodes);

  const roleTypeBadge = (role: AdminRole) =>
    isBuiltinRole(role) ? (
      <Badge variant="secondary">内置</Badge>
    ) : (
      <Badge variant="secondary">自定义</Badge>
    );

  const renderActions = (role: AdminRole) => {
    const builtin = isBuiltinRole(role);
    const referenced = role.userCount > 0;
    return (
      <div className="flex items-center gap-2">
        {canUpdate && (
          <TableIconButton
            label="编辑角色"
            icon={Pencil}
            disabled={builtin}
            aria-disabled={builtin || undefined}
            onClick={() => openEdit(role)}
          />
        )}
        {canUpdate && (
          <TableIconButton
            label="配置授权"
            icon={ShieldCheck}
            onClick={() => void openAuthorize(role)}
          />
        )}
        {canDelete && (
          <TableIconButton
            label={referenced ? `该角色下仍有 ${role.userCount} 个用户，无法删除` : '删除角色'}
            icon={Trash}
            danger
            disabled={builtin || referenced}
            aria-disabled={builtin || referenced || undefined}
            onClick={() => openDelete(role)}
          />
        )}
      </div>
    );
  };

  return (
    <Tabs value={tab} onValueChange={(value) => setTab(value as 'roles' | 'catalog')}>
      <TabsList className="mb-1">
        <TabsTrigger value="roles">角色管理</TabsTrigger>
        <TabsTrigger value="catalog">操作权限说明</TabsTrigger>
      </TabsList>

      <TabsContent value="roles" className="flex flex-col gap-[18px]">
        <AdminFilterBar
          searchLabel="搜索角色"
          onSearch={() => {
            setPage(1);
            setApplied({ keyword, type });
          }}
          onReset={() => {
            setKeyword('');
            setType('all');
            setPage(1);
            setApplied({ keyword: '', type: 'all' });
          }}
        >
          <label htmlFor="role-kw" className={filterLabelCls}>
            角色
          </label>
          <Input
            id="role-kw"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="请输入角色名称或 code"
            className={cn(filterInputCls, 'max-sm:w-full sm:w-[200px]')}
          />
          <span className={filterLabelCls}>类型</span>
          <Select value={type} onValueChange={(value) => setType(value as RoleFilterType)}>
            <SelectTrigger aria-label="角色类型" className="max-sm:w-full sm:w-[120px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部</SelectItem>
              <SelectItem value="builtin">内置</SelectItem>
              <SelectItem value="custom">自定义</SelectItem>
            </SelectContent>
          </Select>
        </AdminFilterBar>

        <ErrorBanner message={error} />

        <AdminDataCard
          action={
            canCreate ? (
              <Button onClick={openCreate}>
                <Plus width={15} height={15} aria-hidden="true" />
                新增角色
              </Button>
            ) : undefined
          }
          toolbar={<AdminViewToggle value={view} onChange={setView} label="角色列表显示方式" />}
          footer={
            <AdminPagination
              total={filtered.length}
              page={currentPage}
              pageSize={pageSize}
              onPageChange={setPage}
            />
          }
        >
          <div className="relative" aria-busy={loading}>
            {view === 'table' ? (
              <Table>
                <caption className="sr-only">角色列表</caption>
                <TableHeader>
                  <TableRow className="h-12 border-b-0 hover:bg-transparent">
                    <TableHead>角色名称</TableHead>
                    <TableHead>角色 code</TableHead>
                    <TableHead>类型</TableHead>
                    <TableHead>用户数</TableHead>
                    <TableHead>菜单数 / 权限数</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead>操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!loading && filtered.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={7}
                        className="h-24 text-center text-suite-muted dark:text-suite-muted-dark"
                      >
                        暂无匹配角色
                      </TableCell>
                    </TableRow>
                  ) : (
                    paged.map((role) => (
                      <TableRow key={role.id || role.code}>
                        <TableCell className="font-medium">
                          <span className="inline-flex items-center gap-1.5">
                            {role.name}
                            {isBuiltinRole(role) && (
                              <Badge variant="secondary">内置</Badge>
                            )}
                          </span>
                        </TableCell>
                        <TableCell className="font-mono">{role.code}</TableCell>
                        <TableCell>{isBuiltinRole(role) ? '内置' : '自定义'}</TableCell>
                        <TableCell>{role.userCount}</TableCell>
                        <TableCell>
                          {role.menuKeys.length} / {role.permissionCodes.length}
                        </TableCell>
                        <TableCell>{role.status === 'disabled' ? '停用' : '启用'}</TableCell>
                        <TableCell>{renderActions(role)}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            ) : (
              <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
                {!loading && filtered.length === 0 ? (
                  <p className="py-8 text-center text-xs text-suite-muted sm:col-span-2 xl:col-span-3 dark:text-suite-muted-dark">
                    暂无匹配角色
                  </p>
                ) : (
                  paged.map((role) => (
                    <article
                      key={role.id || role.code}
                      className="flex min-w-0 flex-col gap-2.5 rounded-[10px] border border-suite-border bg-suite-surface p-4 dark:border-suite-border-dark dark:bg-suite-surface-dark"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <h2 className="truncate text-sm font-medium text-suite-text dark:text-suite-text-dark">
                            {role.name}
                          </h2>
                          {roleTypeBadge(role)}
                          <Badge variant={role.status === 'disabled' ? 'secondary' : 'success'}>
                            {role.status === 'disabled' ? '停用' : '启用'}
                          </Badge>
                        </div>
                        {renderActions(role)}
                      </div>
                      <p className="font-mono text-xs text-suite-muted dark:text-suite-muted-dark">
                        {role.code}
                      </p>
                      <p className="text-xs text-suite-muted dark:text-suite-muted-dark">
                        {role.description || '—'}
                      </p>
                      <p className="text-xs text-suite-text dark:text-suite-text-dark">
                        用户数 {role.userCount} · 菜单数 {role.menuKeys.length} / 权限数{' '}
                        {role.permissionCodes.length}
                      </p>
                    </article>
                  ))
                )}
              </div>
            )}
            {loading && <LoadingOverlay />}
          </div>
        </AdminDataCard>
      </TabsContent>

      <TabsContent value="catalog" className="flex flex-col gap-3">
        <div className="rounded-lg border border-suite-border bg-suite-surface px-4 py-3 text-xs text-suite-muted dark:border-suite-border-dark dark:bg-suite-surface-dark dark:text-suite-muted-dark">
          以下为系统内置的操作权限目录，仅在角色授权时勾选；本页只读，不提供编辑或勾选。
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {CATALOG_COLUMN_ORDER.map((column, index) => (
            <div key={index} className="flex flex-col gap-3">
              {column.map((groupName) => {
                const group = catalog.find((item) => item.group === groupName);
                if (!group) return null;
                const Icon = GROUP_ICONS[group.group] ?? ShieldCheck;
                return (
                  <section
                    key={group.group}
                    aria-label={group.group}
                    className="rounded-[10px] border border-suite-border bg-suite-surface p-4 dark:border-suite-border-dark dark:bg-suite-surface-dark"
                  >
                    <header className="mb-2 flex items-center gap-2 text-xs font-medium text-suite-text dark:text-suite-text-dark">
                      <Icon width={15} height={15} aria-hidden="true" />
                      <span>{group.group}</span>
                      <span className="text-suite-muted dark:text-suite-muted-dark">
                        {group.items.length} 项
                      </span>
                    </header>
                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1.6fr)] gap-2 border-b border-suite-border pb-1.5 text-[11px] text-suite-muted dark:border-suite-border-dark dark:text-suite-muted-dark">
                      <span>名称</span>
                      <span>code</span>
                      <span>说明</span>
                    </div>
                    <ul className="divide-y divide-suite-border dark:divide-suite-border-dark">
                      {group.items.map((item) => (
                        <li
                          key={item.code}
                          className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1.6fr)] gap-2 py-2 text-xs"
                        >
                          <span className="text-suite-text dark:text-suite-text-dark">
                            {item.name}
                          </span>
                          <span className="font-mono text-suite-muted dark:text-suite-muted-dark">
                            {item.code}
                          </span>
                          <span className="text-suite-muted dark:text-suite-muted-dark">
                            {item.description}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          ))}
        </div>
        <p className="text-xs text-suite-muted dark:text-suite-muted-dark">
          数据来源：GET /api/v1/admin/permissions（后端代码常量，不建表）；共 6
          个分组、18 项操作权限。授权弹窗中按同一分组与顺序勾选。
        </p>
      </TabsContent>

      {/* 新增角色 */}
      <Dialog open={createOpen} onOpenChange={(open) => !open && setCreateOpen(false)}>
        <DialogContent className="max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="text-lg">新增角色</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitCreate} className="flex flex-col gap-4">
            <ErrorBanner message={createError} />
            <TextField
              id="role-create-name"
              label="角色名称"
              required
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              placeholder="请输入角色名称"
              hint="必填；名称唯一，重名时提示「角色名称已存在」"
            />
            <div className="flex flex-col gap-2">
              <label
                htmlFor="role-create-description"
                className="text-xs text-suite-text dark:text-suite-text-dark"
              >
                描述
              </label>
              <Textarea
                id="role-create-description"
                value={createDescription}
                onChange={(e) => setCreateDescription(e.target.value)}
                placeholder="请输入角色描述（选填，最多 120 字）"
                maxLength={120}
                rows={3}
                className="text-xs"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                取消
              </Button>
              <Button type="submit" disabled={creating}>
                {creating ? '创建中…' : '创建并配置权限'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 编辑角色 */}
      <Dialog open={Boolean(editTarget)} onOpenChange={(open) => !open && setEditTarget(null)}>
        <DialogContent className="max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="text-lg">编辑角色 · {editTarget?.name}</DialogTitle>
          </DialogHeader>
          {editTarget && (
            <form onSubmit={submitEdit} className="flex flex-col gap-4">
              <ErrorBanner message={editError} />
              <TextField
                id="role-edit-name"
                label="角色名称"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="请输入角色名称"
                disabled={isBuiltinRole(editTarget)}
              />
              <div className="flex flex-col gap-2">
                <label
                  htmlFor="role-edit-code"
                  className="text-xs text-suite-text dark:text-suite-text-dark"
                >
                  角色 code
                </label>
                <Input id="role-edit-code" value={editTarget.code} disabled readOnly />
                <p className="text-xs text-suite-muted dark:text-suite-muted-dark">
                  由服务端生成，只读不可修改
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <label
                  htmlFor="role-edit-description"
                  className="text-xs text-suite-text dark:text-suite-text-dark"
                >
                  描述
                </label>
                <Textarea
                  id="role-edit-description"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  placeholder="请输入角色描述（选填，最多 120 字）"
                  maxLength={120}
                  rows={3}
                  className="text-xs"
                  disabled={isBuiltinRole(editTarget)}
                />
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-xs text-suite-text dark:text-suite-text-dark">状态</span>
                <div className="flex items-center gap-4">
                  {(
                    [
                      ['active', '启用'],
                      ['disabled', '停用'],
                    ] as const
                  ).map(([value, label]) => (
                    <label
                      key={value}
                      className="inline-flex items-center gap-1.5 text-xs text-suite-text dark:text-suite-text-dark"
                    >
                      <input
                        type="radio"
                        name="role-edit-status"
                        value={value}
                        checked={editStatus === value}
                        disabled={isBuiltinRole(editTarget)}
                        onChange={() => setEditStatus(value)}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditTarget(null)}
                >
                  {isBuiltinRole(editTarget) ? '关闭' : '取消'}
                </Button>
                {!isBuiltinRole(editTarget) && (
                  <Button type="submit" disabled={savingEdit}>
                    {savingEdit ? '保存中…' : '保存'}
                  </Button>
                )}
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* 删除角色 */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="text-lg">删除角色</DialogTitle>
          </DialogHeader>
          {deleteTarget && (
            <div className="flex flex-col gap-3 text-xs">
              {deleteTarget.userCount > 0 && (
                <div
                  role="alert"
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-suite-danger dark:border-amber-900/60 dark:bg-amber-950/40"
                >
                  该角色下仍有 {deleteTarget.userCount} 个用户，无法删除
                </div>
              )}
              <p className="text-suite-text dark:text-suite-text-dark">
                {deleteTarget.userCount > 0
                  ? `角色「${deleteTarget.name}」当前仍被 ${deleteTarget.userCount} 个用户引用，无法删除。请先在用户管理中为这些用户更换角色，再返回删除。`
                  : `确定要删除角色「${deleteTarget.name}」吗？删除后不可恢复。`}
              </p>
              {deleteTarget.userCount === 0 && (
                <p className="text-suite-muted dark:text-suite-muted-dark">
                  该角色未被任何用户引用，删除后其菜单与操作权限配置将一并移除。
                </p>
              )}
              <ErrorBanner message={deleteError} />
              <DialogFooter>
                <Button variant="outline" onClick={() => setDeleteTarget(null)}>
                  取消
                </Button>
                <Button
                  variant="destructive"
                  disabled={deleting || deleteTarget.userCount > 0}
                  aria-disabled={deleteTarget.userCount > 0 || undefined}
                  onClick={confirmDelete}
                >
                  {deleting ? '删除中…' : '删除'}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 配置授权 */}
      <Dialog open={Boolean(authTarget)} onOpenChange={(open) => !open && setAuthTarget(null)}>
        <DialogContent className="max-h-[88vh] w-[720px] max-w-[95vw] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg">
              <span>配置授权 · {authTarget?.name}</span>
              <Badge variant="secondary">{authBuiltin ? '内置' : '自定义'}</Badge>
            </DialogTitle>
          </DialogHeader>
          {authTarget && (
            <div className="flex flex-col gap-4">
              {authBuiltinAdmin && (
                <div className="rounded-lg border border-suite-border bg-suite-subtle px-3 py-2 text-xs text-suite-text dark:border-suite-border-dark dark:bg-suite-subtle-dark dark:text-suite-text-dark">
                  管理员始终拥有全部菜单与操作权限，不可编辑
                </div>
              )}
              {!authBuiltin && (
                <p className="text-xs text-suite-muted dark:text-suite-muted-dark">
                  勾选菜单后，角色可看到并进入对应后台页面；操作权限控制页面按钮显隐与接口鉴权。
                </p>
              )}

              <section className="rounded-lg border border-suite-border p-3 dark:border-suite-border-dark">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-suite-text dark:text-suite-text-dark">
                      菜单权限
                    </span>
                    {!authBuiltin && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setAuthMenuKeys(allMenuKeys)}
                        >
                          全选
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setAuthMenuKeys([])}
                        >
                          清空
                        </Button>
                      </>
                    )}
                  </div>
                  <span className="text-xs text-suite-muted dark:text-suite-muted-dark">
                    已选 {selectedMenuKeys.length} / {allMenuKeys.length}
                  </span>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="flex items-center gap-2 text-xs font-medium text-suite-text dark:text-suite-text-dark">
                    <Checkbox
                      checked={triState(allSelectedMenus, someSelectedMenus)}
                      disabled={authBuiltin}
                      aria-label="管理后台全选"
                      onCheckedChange={(value) => {
                        if (authBuiltin) return;
                        setAuthMenuKeys(value === true ? allMenuKeys : []);
                      }}
                    />
                    <span>管理后台</span>
                  </label>
                  <div className="ml-5 flex flex-col gap-1.5">
                    {menusReloading && enabledMenus.length === 0 ? (
                      <span className="text-xs text-suite-muted dark:text-suite-muted-dark">
                        加载中…
                      </span>
                    ) : (
                      enabledMenus.map((menu) => (
                        <label
                          key={menu.key}
                          className="flex items-center gap-2 text-xs text-suite-text dark:text-suite-text-dark"
                        >
                          <Checkbox
                            checked={selectedMenuKeys.includes(menu.key)}
                            disabled={authBuiltin}
                            aria-label={menu.name}
                            onCheckedChange={() => {
                              if (authBuiltin) return;
                              toggleMenuKey(menu.key);
                            }}
                          />
                          <span>{menu.name}</span>
                          <span className="font-mono text-suite-muted dark:text-suite-muted-dark">
                            {menu.key}
                          </span>
                        </label>
                      ))
                    )}
                  </div>
                </div>
              </section>

              <section className="rounded-lg border border-suite-border p-3 dark:border-suite-border-dark">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-suite-text dark:text-suite-text-dark">
                    操作权限
                  </span>
                  <span className="text-xs text-suite-muted dark:text-suite-muted-dark">
                    已选 {selectedPermissionCodes.length} / {catalogCodes.length}
                  </span>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {catalog.map((group) => {
                    const groupCodes = group.items.map((item) => item.code);
                    const selectedInGroup = groupCodes.filter((code) =>
                      selectedPermissionSet.has(code),
                    ).length;
                    const groupAll = groupCodes.length > 0 && selectedInGroup === groupCodes.length;
                    const groupSome = selectedInGroup > 0;
                    return (
                      <div key={group.group} className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 text-xs font-medium text-suite-text dark:text-suite-text-dark">
                            <Checkbox
                              checked={triState(groupAll, groupSome)}
                              disabled={authBuiltin}
                              aria-label={`${group.group}全选`}
                              onCheckedChange={(value) => {
                                if (authBuiltin) return;
                                setAuthPermissionCodes((previous) => {
                                  const next = new Set(previous);
                                  if (value === true) groupCodes.forEach((code) => next.add(code));
                                  else groupCodes.forEach((code) => next.delete(code));
                                  return Array.from(next);
                                });
                              }}
                            />
                            <span>{group.group}</span>
                          </label>
                          <span className="text-xs text-suite-muted dark:text-suite-muted-dark">
                            {selectedInGroup}/{groupCodes.length}
                          </span>
                        </div>
                        <div className="ml-5 flex flex-col gap-1.5">
                          {group.items.map((item) => (
                            <label
                              key={item.code}
                              className="flex items-center gap-2 text-xs text-suite-text dark:text-suite-text-dark"
                            >
                              <Checkbox
                                checked={selectedPermissionSet.has(item.code)}
                                disabled={authBuiltin}
                                aria-label={item.name}
                                onCheckedChange={() => {
                                  if (authBuiltin) return;
                                  togglePermissionCode(item.code);
                                }}
                              />
                              <span>{item.name}</span>
                              <span className="font-mono text-suite-muted dark:text-suite-muted-dark">
                                {item.code}
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {unmatchedPermissions && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                  未勾选对应菜单权限时，操作权限仅用于接口鉴权，页面入口不会显示。
                </div>
              )}

              <ErrorBanner message={authError} />

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAuthTarget(null)}
                >
                  {authBuiltin ? '关闭' : '取消'}
                </Button>
                {!authBuiltin && (
                  <Button type="button" disabled={savingAuth} onClick={() => void saveAuthorization()}>
                    {savingAuth ? '保存中…' : '保存'}
                  </Button>
                )}
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Tabs>
  );
};

export default AdminPermissionsPage;
