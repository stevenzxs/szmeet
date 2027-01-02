import React, { useMemo, useState } from 'react';
import { Pencil, Plus } from '@ricons/tabler';
import {
  createAdminMenu,
  patchAdminMenu,
  refreshAdminMenus,
  sortMenus,
  useAdminMenus,
  type AdminMenuDto,
  type MenuStatusValue,
  type MenuTypeValue,
} from '../adminMenus';
import AdminViewToggle from '../components/AdminViewToggle';
import AdminDataCard from '../components/admin/AdminDataCard';
import AdminFilterBar, { filterInputCls, filterLabelCls } from '../components/admin/AdminFilterBar';
import AdminPagination, { clampPage } from '../components/admin/AdminPagination';
import TableIconButton from '../components/admin/TableIconButton';
import { useAdminPermissions } from '../adminSession';
import { useAdminViewPreference } from '../hooks/useAdminViewPreference';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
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
import { cn } from '../../lib/utils';
import { ErrorBanner, TextField } from '../ui';

const MENU_TYPES: MenuTypeValue[] = ['目录', '菜单', '按钮'];

interface MenuFormState {
  id?: string;
  key?: string;
  name: string;
  path: string;
  type: MenuTypeValue;
  sort: number;
  status: MenuStatusValue;
  parent_id?: string | null;
}

const toFormState = (menu: AdminMenuDto): MenuFormState => ({
  id: menu.id,
  key: menu.key,
  name: menu.name,
  path: menu.path,
  type: (menu.type as MenuTypeValue) || '菜单',
  sort: menu.sort,
  status: (menu.status as MenuStatusValue) || '正常',
  parent_id: menu.parent_id ?? null,
});

const AdminMenusPage: React.FC = () => {
  const { menus, loaded } = useAdminMenus();
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState('all');
  const [applied, setApplied] = useState({ keyword: '', status: 'all' });
  const [editing, setEditing] = useState<MenuFormState | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { view, setView } = useAdminViewPreference('menus');
  const { can } = useAdminPermissions();
  const canCreate = can('menus:create');
  const canUpdate = can('menus:update');
  const [page, setPage] = useState(1);

  const sorted = useMemo(() => sortMenus(menus), [menus]);

  const filtered = useMemo(() => {
    const kw = applied.keyword.trim().toLowerCase();
    return sorted.filter(
      (it) =>
        (!kw || it.name.toLowerCase().includes(kw) || it.path.toLowerCase().includes(kw)) &&
        (applied.status === 'all' || it.status === applied.status),
    );
  }, [sorted, applied]);

  // 菜单为全量前端数据，按当前页切片渲染；每页 10 条，≤10 条时分页组件整体不渲染。
  // 筛选缩容导致当前页越界时夹紧页码，避免空白表格死胡同。
  const pageSize = 10;
  const currentPage = clampPage(page, filtered.length, pageSize);
  const paged = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const openCreate = (parent?: AdminMenuDto) => {
    const maxSort = sorted.reduce((acc, it) => Math.max(acc, it.sort), 0);
    setError('');
    setEditing({
      name: '',
      path: '',
      type: parent ? '菜单' : '目录',
      sort: maxSort + 1,
      status: '正常',
      ...(parent ? { parent_id: parent.id } : {}),
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!editing.name.trim() || !editing.path.trim()) {
      setError('请输入菜单名称与路由地址');
      return;
    }
    setSaving(true);
    setError('');
    const body = {
      name: editing.name.trim(),
      path: editing.path.trim(),
      type: editing.type,
      sort: editing.sort,
      status: editing.status,
    };
    try {
      if (editing.id) {
        await patchAdminMenu(editing.id, body);
      } else {
        await createAdminMenu({
          ...body,
          ...(editing.parent_id ? { parent_id: editing.parent_id } : {}),
        });
      }
      setEditing(null);
      await refreshAdminMenus();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存菜单失败');
    } finally {
      setSaving(false);
    }
  };

  const isCoreMenu = editing?.key === 'menus';

  return (
    <div className="flex flex-col gap-[18px]">
      <AdminFilterBar
        searchLabel="搜索菜单"
        onSearch={() => {
          setPage(1);
          setApplied({ keyword, status });
        }}
        onReset={() => {
          setKeyword('');
          setStatus('all');
          setPage(1);
          setApplied({ keyword: '', status: 'all' });
        }}
      >
        <label htmlFor="menu-kw" className={filterLabelCls}>
          菜单名称
        </label>
        <Input
          id="menu-kw"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="请输入关键词"
          className={cn(filterInputCls, 'max-sm:w-full sm:w-[170px]')}
        />
        <span className={filterLabelCls}>状态</span>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger aria-label="菜单状态" className="max-sm:w-full sm:w-30">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部</SelectItem>
            <SelectItem value="正常">正常</SelectItem>
            <SelectItem value="停用">停用</SelectItem>
          </SelectContent>
        </Select>
      </AdminFilterBar>

      <ErrorBanner message={error} />

      <AdminDataCard
        action={
          canCreate ? (
            <Button onClick={() => openCreate()}>
              <Plus width={15} height={15} aria-hidden="true" />
              新增菜单
            </Button>
          ) : undefined
        }
        toolbar={<AdminViewToggle value={view} onChange={setView} label="菜单列表显示方式" />}
        footer={
          <AdminPagination
            total={filtered.length}
            page={currentPage}
            pageSize={10}
            onPageChange={setPage}
          />
        }
      >
        {view === 'table' ? (
          <Table>
            <caption className="sr-only">菜单列表</caption>
            <TableHeader>
              <TableRow className="h-12 border-b-0">
                <TableHead>菜单名称</TableHead>
                <TableHead>路由地址</TableHead>
                <TableHead>类型</TableHead>
                <TableHead>排序</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!loaded ? (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="h-24 text-center text-suite-muted dark:text-suite-muted-dark"
                  >
                    加载中…
                  </TableCell>
                </TableRow>
              ) : filtered.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="h-24 text-center text-suite-muted dark:text-suite-muted-dark"
                  >
                    暂无匹配菜单
                  </TableCell>
                </TableRow>
              ) : (
                paged.map((it) => (
                  <TableRow key={it.id}>
                    <TableCell className="font-medium">
                      {it.parent_id ? <span className="mr-1.5 text-suite-muted">└</span> : null}
                      {it.name}
                    </TableCell>
                    <TableCell className="font-mono">{it.path}</TableCell>
                    <TableCell>{it.type}</TableCell>
                    <TableCell>{it.sort}</TableCell>
                    <TableCell>{it.status}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {canUpdate && (
                          <TableIconButton
                            label={`编辑 ${it.name}`}
                            icon={Pencil}
                            onClick={() => {
                              setError('');
                              setEditing(toFormState(it));
                            }}
                          />
                        )}
                        {canCreate && it.type === '目录' && (
                          <TableIconButton
                            label={`为 ${it.name} 新增子菜单`}
                            icon={Plus}
                            onClick={() => openCreate(it)}
                          />
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        ) : (
          <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {paged.map((it) => (
              <article
                key={it.id}
                className="flex flex-col gap-2.5 rounded-[10px] border border-suite-border p-4 dark:border-suite-border-dark"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm text-suite-text dark:text-suite-text-dark">{it.name}</h2>
                  <div className="flex items-center gap-1">
                    {canUpdate && (
                      <TableIconButton
                        label={`编辑 ${it.name}`}
                        icon={Pencil}
                        onClick={() => {
                          setError('');
                          setEditing(toFormState(it));
                        }}
                      />
                    )}
                    {canCreate && it.type === '目录' && (
                      <TableIconButton
                        label={`为 ${it.name} 新增子菜单`}
                        icon={Plus}
                        onClick={() => openCreate(it)}
                      />
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary">{it.type}</Badge>
                  <Badge variant={it.status === '正常' ? 'success' : 'secondary'}>
                    {it.status}
                  </Badge>
                </div>
                <p className="font-mono text-xs text-suite-muted dark:text-suite-muted-dark">
                  {it.path}
                </p>
                <p className="text-xs text-suite-muted dark:text-suite-muted-dark">
                  排序 {it.sort}
                </p>
              </article>
            ))}
          </div>
        )}
      </AdminDataCard>

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl">{editing?.id ? '编辑菜单' : '新增菜单'}</DialogTitle>
          </DialogHeader>
          {editing && (
            <form className="flex flex-col gap-4" onSubmit={submit}>
              <TextField
                id="menu-name"
                label="菜单名称"
                required
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                placeholder="例如：用户管理"
              />
              <TextField
                id="menu-path"
                label="路由地址"
                required
                value={editing.path}
                onChange={(e) => setEditing({ ...editing, path: e.target.value })}
                placeholder="例如：/admin/users"
              />
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-2">
                  <span className="text-xs text-suite-text dark:text-suite-text-dark">类型</span>
                  <Select
                    value={editing.type}
                    onValueChange={(v) => setEditing({ ...editing, type: v as MenuTypeValue })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MENU_TYPES.map((t) => (
                        <SelectItem key={t} value={t}>
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <TextField
                  id="menu-sort"
                  label="排序"
                  type="number"
                  min={1}
                  value={String(editing.sort)}
                  onChange={(e) => setEditing({ ...editing, sort: Number(e.target.value) || 1 })}
                />
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-xs text-suite-text dark:text-suite-text-dark">状态</span>
                <Select
                  value={editing.status}
                  onValueChange={(v) => setEditing({ ...editing, status: v as MenuStatusValue })}
                >
                  <SelectTrigger disabled={isCoreMenu}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="正常">正常</SelectItem>
                    <SelectItem value="停用">停用</SelectItem>
                  </SelectContent>
                </Select>
                {isCoreMenu && (
                  <p className="text-xs text-suite-muted dark:text-suite-muted-dark">
                    菜单管理为系统核心入口，不可停用
                  </p>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setEditing(null)}>
                  取消
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? '保存中…' : '保存'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminMenusPage;
