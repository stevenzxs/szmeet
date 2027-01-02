import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Dots, Plus, Trash, Video } from '@ricons/tabler';
import { apiRequest, PortalUser } from '../api';
import AdminViewToggle from '../components/AdminViewToggle';
import ScheduleMeetingDialog, { ScheduledMeeting } from '../components/ScheduleMeetingDialog';
import AdminDataCard, { LoadingOverlay } from '../components/admin/AdminDataCard';
import AdminFilterBar, { filterInputCls, filterLabelCls } from '../components/admin/AdminFilterBar';
import AdminPagination from '../components/admin/AdminPagination';
import { showToast } from '../toast';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { Input } from '../../components/ui/input';
import { cn } from '../../lib/utils';
import { useAdminViewPreference } from '../hooks/useAdminViewPreference';
import { useAdminPermissions } from '../adminSession';
import { buildMeetingLink } from '../scheduleUtils';
import { rememberMeetingNotesEnabledForToken } from '../../helpers/meetingNotesEntry';
import { ErrorBanner } from '../ui';

type StatusFilter = 'all' | 'upcoming' | 'ended';

function formatScheduleRange(start: string, end: string): string {
  const s = new Date(start);
  const e = new Date(end);
  if (Number.isNaN(s.getTime())) return '-';
  const hm = (d: Date) =>
    `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${s.getMonth() + 1}月${s.getDate()}日 ${hm(s)} - ${hm(e)}`;
}

function formatRoomId(roomId: string): string {
  return roomId.replace(/(\d{3})(?=\d)/g, '$1 ');
}

const AdminScheduledPage: React.FC<{ adminUser: PortalUser }> = ({ adminUser }) => {
  const [meetings, setMeetings] = useState<ScheduledMeeting[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [applied, setApplied] = useState<{ keyword: string; status: StatusFilter }>({
    keyword: '',
    status: 'all',
  });
  const [showSchedule, setShowSchedule] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ScheduledMeeting | null>(null);
  const { view, setView } = useAdminViewPreference('scheduled');
  const { can } = useAdminPermissions();
  const canCancel = can('scheduled:cancel');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      // 筛选与分页都在后端 SQL 层生效：keyword/status 计入 total，当前页只返回 ≤10 条。
      const params = new URLSearchParams({ page: String(page), page_size: '10' });
      if (applied.keyword.trim()) params.set('keyword', applied.keyword.trim());
      if (applied.status !== 'all') params.set('status', applied.status);
      const res = await apiRequest<{ meetings?: ScheduledMeeting[]; total?: number }>(
        `/api/v1/admin/meetings/scheduled?${params.toString()}`,
        { auth: true },
      );
      const list = res.meetings || [];
      setMeetings(list);
      setTotal(res.total ?? list.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载会议预定失败');
    } finally {
      setLoading(false);
    }
  }, [page, applied]);

  useEffect(() => {
    void load();
  }, [load]);

  // 后端已按 keyword/status 过滤并分页，前端直接渲染当前页数据。
  const filtered = meetings;

  const enter = async (m: ScheduledMeeting) => {
    try {
      const hostKey = sessionStorage.getItem(`pnm_host_key_${m.room_id}`) || undefined;
      const res = await apiRequest<{ token: string; meetingNotesEnabled?: boolean }>(
        '/api/v1/meetings/join',
        {
          method: 'POST',
          auth: true,
          body: { room_id: m.room_id, ...(hostKey ? { host_key: hostKey } : {}) },
        },
      );
      const resolvedNotesFlag = rememberMeetingNotesEnabledForToken(
        res.token,
        res.meetingNotesEnabled,
      );
      const notesQuery =
        typeof resolvedNotesFlag === 'boolean'
          ? `&meeting_notes_enabled=${resolvedNotesFlag ? 'true' : 'false'}`
          : '';
      // UI-20261224-06：新开窗口/标签页进入会议室，原管理页停留在 #/manager 不跳走。
      window.open(
        `${window.location.origin}/?access_token=${encodeURIComponent(res.token)}${notesQuery}`,
        '_blank',
        'noopener,noreferrer',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '进入会议失败（如需密码请通过会议号加入）');
    }
  };

  const copyLink = async (m: ScheduledMeeting) => {
    const link = m.meeting_link || buildMeetingLink(window.location.origin, m.room_id);
    await window.navigator.clipboard.writeText(link);
    showToast(`会议“${m.title}”链接已复制`);
  };

  const remove = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/v1/admin/meetings/scheduled/${deleteTarget.id}`, {
        method: 'DELETE',
        auth: true,
      });
      setDeleteTarget(null);
      showToast('会议预定已取消');
      // 当前页删空且非第 1 页时回退一页，否则原地刷新。
      if (page > 1 && meetings.length === 1) setPage(page - 1);
      else void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除预定失败');
      setDeleteTarget(null);
    }
  };

  const statusBadge = (m: ScheduledMeeting) => {
    if (m.status === 'active') return <Badge variant="success">进行中</Badge>;
    if (m.status === 'ended' || m.status === 'cancelled')
      return <Badge variant="secondary">已结束</Badge>;
    return <Badge>即将开始</Badge>;
  };

  const renderActions = (m: ScheduledMeeting) => (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="secondary" onClick={() => copyLink(m)}>
        <Copy width={15} height={15} aria-hidden="true" />
        复制链接
      </Button>
      <Button onClick={() => enter(m)}>
        <Video width={15} height={15} aria-hidden="true" />
        进入会议
      </Button>
      {canCancel && (
        <Button variant="dangerGhost" onClick={() => setDeleteTarget(m)}>
          <Trash width={15} height={15} aria-hidden="true" />
          取消
        </Button>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-[18px]">
      <AdminFilterBar
        searchLabel="搜索会议预定"
        onSearch={() => {
          setPage(1);
          setApplied({ keyword, status: statusFilter });
        }}
        onReset={() => {
          setKeyword('');
          setStatusFilter('all');
          setPage(1);
          setApplied({ keyword: '', status: 'all' });
        }}
      >
        <label htmlFor="scheduled-kw" className={filterLabelCls}>
          主题
        </label>
        <Input
          id="scheduled-kw"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="会议主题或会议号"
          className={cn(filterInputCls, 'max-sm:w-full sm:w-55')}
        />
        <span className={filterLabelCls}>状态</span>
        <div className="flex items-center gap-2">
          {(
            [
              ['all', '全部'],
              ['upcoming', '即将开始'],
              ['ended', '已结束'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setStatusFilter(value)}
              className={cn(
                'flex h-6 cursor-pointer items-center rounded-xl px-[9px] text-xs font-medium transition-colors',
                statusFilter === value
                  ? 'bg-suite-primary-soft text-suite-primary dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark'
                  : 'bg-suite-subtle text-suite-muted dark:bg-suite-subtle-dark dark:text-suite-muted-dark',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </AdminFilterBar>

      <ErrorBanner message={error} />

      <AdminDataCard
        action={
          <Button onClick={() => setShowSchedule(true)}>
            <Plus width={15} height={15} aria-hidden="true" />
            预定新会议
          </Button>
        }
        toolbar={<AdminViewToggle value={view} onChange={setView} label="会议预定显示方式" />}
        footer={<AdminPagination total={total} page={page} pageSize={10} onPageChange={setPage} />}
      >
        <div className="relative" aria-busy={loading}>
          {!loading && filtered.length === 0 ? (
            <div className="rounded-[10px] border border-dashed border-suite-border py-16 text-center text-xs text-suite-muted dark:border-suite-border-dark dark:text-suite-muted-dark">
              暂无预定会议
            </div>
          ) : view === 'table' ? (
            <div className="flex flex-col gap-3">
              {filtered.map((m) => (
                <article
                  key={m.id}
                  data-meeting-card
                  className="flex min-w-0 flex-col gap-3 rounded-[10px] border border-suite-border bg-suite-surface p-[18px] dark:border-suite-border-dark dark:bg-suite-surface-dark"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-sm text-suite-text dark:text-suite-text-dark">
                        {m.title}
                      </h2>
                      {statusBadge(m)}
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label={`${m.title} 更多操作`}>
                          <Dots width={18} height={18} aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => copyLink(m)}>复制链接</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => enter(m)}>进入会议</DropdownMenuItem>
                        {canCancel && (
                          <DropdownMenuItem destructive onClick={() => setDeleteTarget(m)}>
                            取消预定
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <Badge
                      variant="secondary"
                      className="font-normal text-suite-text dark:text-suite-text-dark"
                    >
                      日程　{formatScheduleRange(m.start_time, m.end_time)}
                    </Badge>
                    <Badge
                      variant="secondary"
                      className="font-normal text-suite-text dark:text-suite-text-dark"
                    >
                      会议号　{formatRoomId(m.room_id)}
                    </Badge>
                    <Badge
                      variant="secondary"
                      className="font-normal text-suite-text dark:text-suite-text-dark"
                    >
                      主持人　{m.host_username}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => copyLink(m)}
                      className="min-w-0 break-all text-left text-xs text-suite-muted hover:text-suite-primary dark:text-suite-muted-dark dark:hover:text-suite-primary-dark"
                    >
                      {m.meeting_link || buildMeetingLink(window.location.origin, m.room_id)}
                    </button>
                    {renderActions(m)}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
              {filtered.map((m) => (
                <article
                  key={m.id}
                  className="flex min-w-0 flex-col gap-3 rounded-[10px] border border-suite-border bg-suite-surface p-4 dark:border-suite-border-dark dark:bg-suite-surface-dark"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="break-words text-sm text-suite-text dark:text-suite-text-dark">
                      {m.title}
                    </h2>
                    {statusBadge(m)}
                  </div>
                  <p className="text-xs text-suite-muted dark:text-suite-muted-dark">
                    {formatScheduleRange(m.start_time, m.end_time)} · 会议号{' '}
                    {formatRoomId(m.room_id)}
                  </p>
                  <p className="break-all text-xs text-suite-muted dark:text-suite-muted-dark">
                    {m.meeting_link || buildMeetingLink(window.location.origin, m.room_id)}
                  </p>
                  {renderActions(m)}
                </article>
              ))}
            </div>
          )}
          {loading && <LoadingOverlay />}
        </div>
      </AdminDataCard>

      {showSchedule && (
        <ScheduleMeetingDialog
          user={adminUser}
          onClose={() => setShowSchedule(false)}
          onScheduled={() => void load()}
        />
      )}

      {canCancel && <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg">删除会议预定</DialogTitle>
            <DialogDescription>
              确定要删除“{deleteTarget?.title}”的预定吗？进行中的会议将同时结束。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              取消
            </Button>
            <Button variant="destructive" onClick={remove}>
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>}
    </div>
  );
};

export default AdminScheduledPage;
