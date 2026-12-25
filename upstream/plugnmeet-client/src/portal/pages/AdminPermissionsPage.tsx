import React, { useMemo, useState } from 'react';
import { Pencil, Plus } from '@ricons/tabler';
import {
  createLocalId,
  loadPermissions,
  type PermissionItem,
  type PermissionType,
  savePermissions,
} from '../adminConfig';
import AdminViewToggle from '../components/AdminViewToggle';
import AdminDataCard from '../components/admin/AdminDataCard';
import AdminFilterBar, { filterInputCls, filterLabelCls } from '../components/admin/AdminFilterBar';
import AdminPagination, { clampPage } from '../components/admin/AdminPagination';
import TableIconButton from '../components/admin/TableIconButton';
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

const PERMISSION_TYPES: PermissionType[] = ['菜单权限', '按钮权限', '操作权限'];

const AdminPermissionsPage: React.FC = () => {
  const [items, setItems] = useState<PermissionItem[]>(() =>
    loadPermissions(typeof window === 'undefined' ? undefined : window.localStorage),
  );
  const [keyword, setKeyword] = useState('');
  const [type, setType] = useState('all');
  const [applied, setApplied] = useState({ keyword: '', type: 'all' });
  const [editing, setEditing] = useState<PermissionItem | null>(null);
  const [error, setError] = useState('');
  const { view, setView } = useAdminViewPreference('permissions');
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const kw = applied.keyword.trim().toLowerCase();
    return items.filter(
      (it) =>
        (!kw || it.name.toLowerCase().includes(kw) || it.code.toLowerCase().includes(kw)) &&
        (applied.type === 'all' || it.type === applied.type),
    );
  }, [items, applied]);

  // 权限为全量本地数据，按当前页切片渲染；每页 10 条，≤10 条时分页组件整体不渲染。
  // 筛选缩容导致当前页越界时夹紧页码，避免空白表格死胡同。
  const pageSize = 10;
  const currentPage = clampPage(page, filtered.length, pageSize);
  const paged = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const persist = (next: PermissionItem[]) => {
    setItems(next);
    savePermissions(next, window.localStorage);
  };

  return (
    <div className="flex flex-col gap-[18px]">
      <AdminFilterBar
        searchLabel="搜索权限"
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
        <label htmlFor="perm-kw" className={filterLabelCls}>
          权限名称
        </label>
        <Input
          id="perm-kw"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="请输入关键词"
          className={cn(filterInputCls, 'max-sm:w-full sm:w-[170px]')}
        />
        <span className={filterLabelCls}>类型</span>
        <Select value={type} onValueChange={setType}>
          <SelectTrigger aria-label="权限类型" className="max-sm:w-full sm:w-30">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部</SelectItem>
            {PERMISSION_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </AdminFilterBar>

      <ErrorBanner message={error} />

      <AdminDataCard
        action={
          <Button
            onClick={() =>
              setEditing({
                id: '',
                name: '',
                code: '',
                type: '菜单权限',
                roles: '管理员',
                updatedAt: '',
              })
            }
          >
            <Plus width={15} height={15} aria-hidden="true" />
            新增权限
          </Button>
        }
        toolbar={<AdminViewToggle value={view} onChange={setView} label="权限列表显示方式" />}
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
            <caption className="sr-only">权限列表</caption>
            <TableHeader>
              <TableRow className="h-12 border-b-0">
                <TableHead>权限名称</TableHead>
                <TableHead>权限标识</TableHead>
                <TableHead>类型</TableHead>
                <TableHead>关联角色</TableHead>
                <TableHead>更新时间</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="h-24 text-center text-suite-muted dark:text-suite-muted-dark"
                  >
                    暂无匹配权限
                  </TableCell>
                </TableRow>
              ) : (
                paged.map((it) => (
                  <TableRow key={it.id}>
                    <TableCell className="font-medium">{it.name}</TableCell>
                    <TableCell className="font-mono">{it.code}</TableCell>
                    <TableCell>{it.type}</TableCell>
                    <TableCell>{it.roles}</TableCell>
                    <TableCell>{it.updatedAt}</TableCell>
                    <TableCell>
                      <TableIconButton
                        label={`编辑 ${it.name}`}
                        icon={Pencil}
                        onClick={() => setEditing(it)}
                      />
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
                  <TableIconButton
                    label={`编辑 ${it.name}`}
                    icon={Pencil}
                    onClick={() => setEditing(it)}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary">{it.type}</Badge>
                  <Badge variant="secondary">{it.roles}</Badge>
                </div>
                <p className="font-mono text-xs text-suite-muted dark:text-suite-muted-dark">
                  {it.code}
                </p>
                <p className="text-xs text-suite-muted dark:text-suite-muted-dark">
                  更新于 {it.updatedAt}
                </p>
              </article>
            ))}
          </div>
        )}
      </AdminDataCard>

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl">{editing?.id ? '编辑权限' : '新增权限'}</DialogTitle>
          </DialogHeader>
          {editing && (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!editing.name.trim() || !editing.code.trim()) {
                  setError('请输入权限名称与权限标识');
                  return;
                }
                const now = new Date();
                const updated: PermissionItem = {
                  ...editing,
                  id: editing.id || createLocalId('perm'),
                  name: editing.name.trim(),
                  code: editing.code.trim(),
                  roles: editing.roles.trim() || '管理员',
                  updatedAt: `${now.getMonth() + 1}月${now.getDate()}日`,
                };
                const exists = items.some((it) => it.id === updated.id);
                persist(
                  exists
                    ? items.map((it) => (it.id === updated.id ? updated : it))
                    : [...items, updated],
                );
                setError('');
                setEditing(null);
              }}
            >
              <TextField
                id="perm-name"
                label="权限名称"
                required
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                placeholder="例如：用户查看"
              />
              <TextField
                id="perm-code"
                label="权限标识"
                required
                value={editing.code}
                onChange={(e) => setEditing({ ...editing, code: e.target.value })}
                placeholder="例如：user:read"
              />
              <div className="flex flex-col gap-2">
                <span className="text-xs text-suite-text dark:text-suite-text-dark">类型</span>
                <Select
                  value={editing.type}
                  onValueChange={(v) => setEditing({ ...editing, type: v as PermissionType })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PERMISSION_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <TextField
                id="perm-roles"
                label="关联角色"
                value={editing.roles}
                onChange={(e) => setEditing({ ...editing, roles: e.target.value })}
                placeholder="例如：管理员、运营"
              />
              <DialogFooter>
                <Button variant="outline" onClick={() => setEditing(null)}>
                  取消
                </Button>
                <Button type="submit">保存</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminPermissionsPage;
