import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bolt,
  Check,
  Copy,
  Download,
  FileDownload,
  Hash,
  Logout,
  Plus,
  Refresh,
  Trash,
} from '@ricons/tabler';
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
import { Tooltip, TooltipContent, TooltipTrigger } from '../../components/ui/tooltip';
import { cn } from '../../lib/utils';
import { ApiError, apiRequest, PortalUser } from '../api';
import JoinMeetingDialog from '../components/JoinMeetingDialog';
import PortalRail from '../components/PortalRail';
import ScheduleMeetingDialog, { ScheduledMeeting } from '../components/ScheduleMeetingDialog';
import AdminPagination from '../components/admin/AdminPagination';
import { downloadHistoryMinutes, type HistoryMinutesStatus } from '../minutesDownload';
import { showToast } from '../toast';
import { rememberMeetingNotesEnabledForToken } from '../../helpers/meetingNotesEntry';
import {
  buildMeetingLink,
  canDownloadOwnRecording,
  formatFullDateTime,
  formatMeetingTime,
} from '../scheduleUtils';
import { getHomeTab, getHomeTabHash, type HomeTab } from '../route';
import { logoutToLogin } from '../PortalApp';
import { ErrorBanner, sidebarIconLabelClass } from '../ui';

interface HistoryMeeting {
  room_id: string;
  title: string;
  start_time: string;
  end_time: string;
  status: string;
  has_recording: boolean;
  /** 后端在纪要可下载时返回 true，含可转换的旧归档。 */
  has_minutes?: boolean;
  minutes_status?: HistoryMinutesStatus;
  /** 当前请求用户是否为该会议创建者/房主（后端逐条返回）。 */
  is_owner?: boolean;
}

interface MeetingsListResponse<T> {
  meetings?: T[];
  total?: number;
  page?: number;
  page_size?: number;
}

const PAGE_SIZE = 10;
const SCHEDULED_LIST_URL = '/api/v1/meetings/scheduled';
const HISTORY_LIST_URL = '/api/v1/meetings/history';

const statusLabel: Record<string, string> = {
  scheduled: '即将开始',
  active: '进行中',
  ended: '已结束',
  cancelled: '已取消',
};

function formatRoomId(roomId: string): string {
  return roomId.replace(/(\d{3})(?=\d)/g, '$1 ');
}

function formatShortRange(start: string, end: string): string {
  const s = new Date(start);
  const e = new Date(end);
  if (Number.isNaN(s.getTime())) return formatMeetingTime(start);
  const date = `${String(s.getMonth() + 1).padStart(2, '0')}/${String(s.getDate()).padStart(2, '0')}`;
  const hm = (d: Date) =>
    `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${date} ${hm(s)} - ${Number.isNaN(e.getTime()) ? hm(s) : hm(e)}`;
}

const HomePage: React.FC = () => {
  const [user, setUser] = useState<PortalUser | null>(null);
  const [tab, setTab] = useState<HomeTab>(() => getHomeTab(window.location.hash));
  const [scheduled, setScheduled] = useState<ScheduledMeeting[]>([]);
  const [history, setHistory] = useState<HistoryMeeting[]>([]);
  const [schedPage, setSchedPage] = useState(1);
  const [histPage, setHistPage] = useState(1);
  const [schedTotal, setSchedTotal] = useState(0);
  const [histTotal, setHistTotal] = useState(0);
  const [roomId, setRoomId] = useState('');
  const [showSchedule, setShowSchedule] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState<ScheduledMeeting | null>(null);
  const [error, setError] = useState('');
  const [loadingQuick, setLoadingQuick] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [downloadingRoom, setDownloadingRoom] = useState<string | null>(null);
  const activeMinutesDownloads = useRef(new Set<string>());
  const [downloadingMinutesRooms, setDownloadingMinutesRooms] = useState(new Set<string>());

  const isAdmin = user?.role === 'admin';

  const loadLists = useCallback(async () => {
    try {
      // 一次刷新同时请求预定与历史两个接口（MT 回归保护）；两个 tab 各自走后端分页。
      const [s, h] = await Promise.all([
        apiRequest<MeetingsListResponse<ScheduledMeeting>>(
          `${SCHEDULED_LIST_URL}?page=${schedPage}&page_size=${PAGE_SIZE}`,
          { auth: true },
        ),
        apiRequest<MeetingsListResponse<HistoryMeeting>>(
          `${HISTORY_LIST_URL}?page=${histPage}&page_size=${PAGE_SIZE}`,
          { auth: true },
        ),
      ]);
      const sList = s.meetings || [];
      const hList = h.meetings || [];
      setScheduled(sList);
      setHistory(hList);
      setSchedTotal(typeof s.total === 'number' ? s.total : sList.length);
      setHistTotal(typeof h.total === 'number' ? h.total : hList.length);
      // 后端越界页码夹紧：响应 page 与请求页不一致时同步回状态，避免停留在空页。
      if (typeof s.page === 'number' && s.page !== schedPage) setSchedPage(s.page);
      if (typeof h.page === 'number' && h.page !== histPage) setHistPage(h.page);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载会议列表失败');
      return false;
    }
  }, [schedPage, histPage]);

  useEffect(() => {
    apiRequest<{ user: PortalUser }>('/api/v1/auth/me', { auth: true })
      .then((res) => setUser(res.user))
      .catch(() => {});
    void loadLists();
    const deepJoin = window.location.hash.match(/^#\/join\/(\d{9})$/);
    if (deepJoin) {
      setRoomId(deepJoin[1]);
      setShowJoin(true);
    }
  }, [loadLists]);

  // UI-20261224-06：从 #/manager 等标签页切回时自动同步两个列表，无需手动刷新。
  useEffect(() => {
    const refreshOnReturn = () => {
      if (document.visibilityState === 'visible') void loadLists();
    };
    window.addEventListener('focus', refreshOnReturn);
    document.addEventListener('visibilitychange', refreshOnReturn);
    return () => {
      window.removeEventListener('focus', refreshOnReturn);
      document.removeEventListener('visibilitychange', refreshOnReturn);
    };
  }, [loadLists]);

  const selectTab = (next: HomeTab) => {
    setTab(next);
    const targetHash = getHomeTabHash(next);
    if (window.location.hash !== targetHash) window.location.hash = targetHash;
  };

  const minDelay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

  const handleRefreshLists = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      // 忙碌/旋转至少持续 400ms，让用户可感知；同时真实重拉 scheduled/history 两个列表。
      const [ok] = await Promise.all([loadLists(), minDelay(400)]);
      if (ok) showToast('会议列表已刷新');
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    const onHash = () => setTab(getHomeTab(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const startQuick = async () => {
    setError('');
    setLoadingQuick(true);
    try {
      const res = await apiRequest<{ token: string; meetingNotesEnabled?: boolean }>(
        '/api/v1/meetings/quick',
        {
          method: 'POST',
          auth: true,
          body: {},
        },
      );
      rememberMeetingNotesEnabledForToken(res.token, res.meetingNotesEnabled);
      window.location.href = `/?access_token=${encodeURIComponent(res.token)}`;
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建快速会议失败');
      setLoadingQuick(false);
    }
  };

  const enterScheduled = async (m: ScheduledMeeting) => {
    setError('');
    const hostKey = sessionStorage.getItem(`pnm_host_key_${m.room_id}`) || undefined;
    try {
      const res = await apiRequest<{ token: string; meetingNotesEnabled?: boolean }>(
        '/api/v1/meetings/join',
        {
          method: 'POST',
          auth: true,
          body: { room_id: m.room_id, ...(hostKey ? { host_key: hostKey } : {}) },
        },
      );
      rememberMeetingNotesEnabledForToken(res.token, res.meetingNotesEnabled);
      window.location.href = `/?access_token=${encodeURIComponent(res.token)}`;
    } catch (err) {
      setError(err instanceof Error ? err.message : '进入会议失败，如需密码请通过“加入会议”输入');
    }
  };

  const copyLink = async (roomIdToCopy: string) => {
    await window.navigator.clipboard.writeText(
      buildMeetingLink(window.location.origin, roomIdToCopy),
    );
    showToast(`会议号 ${roomIdToCopy} 的邀请链接已复制`);
  };

  const downloadRecording = async (targetRoomId: string) => {
    setError('');
    setDownloadingRoom(targetRoomId);
    try {
      const res = await apiRequest<{ download_url: string }>(
        `/api/v1/meetings/${targetRoomId}/recording-download`,
        { auth: true },
      );
      if (res.download_url) window.open(res.download_url, '_blank', 'noopener');
    } catch (err) {
      setError(err instanceof Error ? err.message : '获取录制下载链接失败');
    } finally {
      setDownloadingRoom(null);
    }
  };

  const downloadMinutes = async (targetRoomId: string) => {
    const active = activeMinutesDownloads.current;
    if (active.has(targetRoomId)) return;
    active.add(targetRoomId);
    setDownloadingMinutesRooms(new Set(active));
    setError('');
    try {
      await downloadHistoryMinutes(targetRoomId);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404 && error.code === 'minutes_not_found') {
        await loadLists();
        setError('暂无会议纪要');
      } else if (
        error instanceof ApiError &&
        error.status === 409 &&
        error.code === 'minutes_generating'
      ) {
        setError('会议纪要正在生成，请稍后重试');
      } else {
        setError('会议纪要下载失败，请重试');
      }
    } finally {
      active.delete(targetRoomId);
      setDownloadingMinutesRooms(new Set(active));
    }
  };

  const cancelMeeting = async () => {
    if (!confirmCancel) return;
    try {
      await apiRequest(`/api/v1/meetings/scheduled/${confirmCancel.id}`, {
        method: 'DELETE',
        auth: true,
      });
      setConfirmCancel(null);
      void loadLists();
    } catch (err) {
      setError(err instanceof Error ? err.message : '取消预定失败');
      setConfirmCancel(null);
    }
  };

  const now = new Date();
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const quickActions = [
    { label: '加入会议', icon: Plus, onClick: () => setShowJoin(true) },
    { label: '预定会议', icon: Check, onClick: () => setShowSchedule(true) },
    { label: '快速会议', icon: Bolt, onClick: startQuick, loading: loadingQuick },
    {
      label: '会议号',
      icon: Hash,
      onClick: () => document.getElementById('home-room-input')?.focus(),
    },
  ];

  return (
    <div className="flex min-h-dvh flex-col bg-suite-bg dark:bg-suite-bg-dark md:h-dvh md:overflow-hidden md:flex-row">
      <PortalRail className="h-dvh max-md:hidden" />

      <div className="flex min-w-0 flex-1 flex-col min-h-0 md:h-dvh lg:flex-row">
        <section className="order-2 min-w-0 flex-1 min-h-0 md:overflow-y-auto p-6 lg:p-16">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-suite-border pb-5 dark:border-suite-border-dark">
            <div className="flex items-baseline gap-3">
              <h2 className="text-[26px] leading-tight font-bold text-suite-text dark:text-suite-text-dark">
                {now.getMonth() + 1}月{now.getDate()}日
              </h2>
              <span className="text-xs text-suite-muted dark:text-suite-muted-dark">
                {weekdays[now.getDay()]}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="刷新会议列表"
                    title="刷新会议列表"
                    onClick={handleRefreshLists}
                    disabled={refreshing}
                    aria-busy={refreshing}
                    className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-suite-border bg-suite-surface text-suite-muted transition-colors hover:bg-suite-subtle hover:text-suite-text disabled:cursor-default disabled:opacity-60 dark:border-suite-border-dark dark:bg-suite-surface-dark dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark dark:hover:text-suite-text-dark"
                  >
                    <Refresh
                      width={15}
                      height={15}
                      aria-hidden="true"
                      className={cn(refreshing && 'animate-spin')}
                    />
                  </button>
                </TooltipTrigger>
                <TooltipContent>刷新会议列表</TooltipContent>
              </Tooltip>
              <div className="flex items-center gap-5" role="tablist" aria-label="我的会议列表">
                {(['scheduled', 'history'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={tab === t}
                    onClick={() => selectTab(t)}
                    className={cn(
                      'flex h-6 cursor-pointer items-center rounded-xl px-[9px] text-xs transition-colors',
                      tab === t
                        ? 'bg-suite-primary-soft font-medium text-suite-primary dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark'
                        : 'text-suite-muted hover:text-suite-text dark:text-suite-muted-dark dark:hover:text-suite-text-dark',
                    )}
                  >
                    {t === 'scheduled' ? '预定会议' : '会议历史'}
                  </button>
                ))}
              </div>
              {/* 移动端（<768px）登出入口：PortalRail 在 max-md 下隐藏，由顶栏提供等价入口。 */}
              <button
                type="button"
                data-mobile-logout="true"
                aria-label="退出登录"
                title="登出"
                onClick={() => setShowLogoutConfirm(true)}
                className={cn(
                  sidebarIconLabelClass,
                  'h-11 cursor-pointer rounded-lg text-suite-danger transition-colors hover:bg-red-50 md:hidden dark:text-suite-danger-dark dark:hover:bg-red-950/30',
                )}
              >
                <Logout aria-hidden="true" />
                <span>登出</span>
              </button>
            </div>
          </div>

          <div className="mt-4">
            <ErrorBanner message={error} />
          </div>

          {tab === 'scheduled' ? (
            <div className="mt-6 flex flex-col gap-4">
              {scheduled.length === 0 ? (
                <EmptyState text="暂无预定会议" hint="点击快捷操作区“预定会议”创建一场会议" />
              ) : (
                scheduled.map((m) => (
                  <div
                    key={m.id}
                    data-meeting-card
                    className="flex min-h-[92px] flex-wrap items-center justify-between gap-4 rounded-[10px] border border-suite-border bg-suite-surface px-5 py-4 dark:border-suite-border-dark dark:bg-suite-surface-dark"
                  >
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-sm text-suite-text dark:text-suite-text-dark">
                        {m.title}
                      </h3>
                      <p className="mt-2 text-xs text-suite-muted dark:text-suite-muted-dark">
                        {formatShortRange(m.start_time, m.end_time)} · 会议号{' '}
                        {formatRoomId(m.room_id)}
                        {m.has_password ? ' · 已设密码' : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <span
                        className={cn(
                          'text-xs font-medium',
                          m.status === 'active'
                            ? 'text-suite-success dark:text-suite-success-dark'
                            : 'text-suite-muted dark:text-suite-muted-dark',
                        )}
                      >
                        {statusLabel[m.status] ?? m.status}
                      </span>
                      <Button variant="soft" onClick={() => enterScheduled(m)}>
                        进入会议
                      </Button>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`复制 ${m.title} 邀请链接`}
                            onClick={() => copyLink(m.room_id)}
                          >
                            <Copy width={15} height={15} aria-hidden="true" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>复制邀请</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`删除预定 ${m.title}`}
                            className="text-suite-danger hover:bg-red-50 dark:text-suite-danger-dark dark:hover:bg-red-950/30"
                            onClick={() => setConfirmCancel(m)}
                          >
                            <Trash width={15} height={15} aria-hidden="true" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>删除预定</TooltipContent>
                      </Tooltip>
                    </div>
                  </div>
                ))
              )}
              <AdminPagination
                total={schedTotal}
                page={schedPage}
                pageSize={PAGE_SIZE}
                onPageChange={setSchedPage}
              />
            </div>
          ) : (
            <div className="mt-6 flex flex-col gap-4">
              {history.length === 0 ? (
                <EmptyState text="暂无会议历史" hint="结束后的会议会显示在这里" />
              ) : (
                history.map((h) => {
                  const downloadingMinutes = downloadingMinutesRooms.has(h.room_id);
                  const downloadStatusId = `history-minutes-status-${h.room_id}`;
                  return (
                    <div
                      key={h.room_id}
                      className="flex min-h-[92px] flex-wrap items-center justify-between gap-4 rounded-[10px] border border-suite-border bg-suite-surface px-5 py-4 dark:border-suite-border-dark dark:bg-suite-surface-dark"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h3 className="truncate text-sm text-suite-text dark:text-suite-text-dark">
                            {h.title}
                          </h3>
                          {h.has_recording && <Badge variant="secondary">已录制</Badge>}
                        </div>
                        <p className="mt-2 text-xs text-suite-muted dark:text-suite-muted-dark">
                          {formatFullDateTime(h.start_time)} - {formatFullDateTime(h.end_time)} ·
                          会议号 {formatRoomId(h.room_id)}
                        </p>
                      </div>
                      <div className="flex items-center gap-4">
                        <span className="text-xs text-suite-muted dark:text-suite-muted-dark">
                          {statusLabel[h.status] ?? h.status}
                        </span>
                        {canDownloadOwnRecording(h) && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label="下载会议录像"
                                disabled={downloadingRoom === h.room_id}
                                onClick={() => void downloadRecording(h.room_id)}
                              >
                                <Download width={15} height={15} aria-hidden="true" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>下载会议录像</TooltipContent>
                          </Tooltip>
                        )}
                        {h.has_minutes === true && (h.is_owner === true || isAdmin) && (
                          <div className="flex flex-col items-end">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="inline-flex">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="size-11"
                                    data-history-minutes-download="true"
                                    aria-label="下载会议纪要"
                                    aria-busy={downloadingMinutes}
                                    aria-describedby={
                                      downloadingMinutes ? downloadStatusId : undefined
                                    }
                                    disabled={downloadingMinutes}
                                    onClick={() => void downloadMinutes(h.room_id)}
                                  >
                                    <FileDownload width={18} height={18} aria-hidden="true" />
                                  </Button>
                                </span>
                              </TooltipTrigger>
                              <TooltipContent>下载会议纪要</TooltipContent>
                            </Tooltip>
                            <span
                              id={downloadStatusId}
                              role="status"
                              className={
                                downloadingMinutes
                                  ? 'text-xs text-suite-muted dark:text-suite-muted-dark'
                                  : 'sr-only'
                              }
                            >
                              {downloadingMinutes ? '正在准备下载…' : ''}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <AdminPagination
                total={histTotal}
                page={histPage}
                pageSize={PAGE_SIZE}
                onPageChange={setHistPage}
              />
            </div>
          )}
        </section>

        <section className="order-1 max-lg:w-full lg:h-dvh lg:overflow-y-auto shrink-0 border-b border-suite-border bg-suite-surface p-6 dark:border-suite-border-dark dark:bg-suite-surface-dark lg:w-[448px] lg:border-b-0 lg:border-r lg:p-10">
          <div className="flex flex-col gap-2">
            <h1 className="text-[26px] leading-tight font-bold text-suite-text dark:text-suite-text-dark">
              我的会议
            </h1>
            <p className="text-xs text-suite-muted dark:text-suite-muted-dark">
              开始、加入或预定视频会议
            </p>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-x-5 gap-y-6">
            {quickActions.map((a) => {
              const Icon = a.icon;
              return (
                <button
                  key={a.label}
                  type="button"
                  onClick={a.onClick}
                  disabled={a.loading}
                  className="group flex w-full cursor-pointer flex-col items-center gap-2.5 disabled:opacity-60"
                >
                  <span
                    aria-hidden="true"
                    className="flex h-24 w-24 items-center justify-center rounded-[22px] bg-suite-primary text-white transition-transform group-hover:-translate-y-0.5 group-hover:bg-suite-primary-hover"
                  >
                    <Icon width={30} height={30} strokeWidth={1.8} />
                  </span>
                  <span className="text-sm text-suite-text dark:text-suite-text-dark">
                    {a.label}
                  </span>
                </button>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (/^\d{9}$/.test(roomId)) {
                setShowJoin(true);
              } else {
                setError('请输入 9 位数字会议号');
              }
            }}
            className="mt-6 flex flex-col gap-2.5 rounded-[10px] bg-suite-subtle p-[14px] dark:bg-suite-subtle-dark"
          >
            <label
              htmlFor="home-room-input"
              className="text-xs text-suite-text dark:text-suite-text-dark"
            >
              通过会议号加入
            </label>
            <div className="flex items-center gap-2">
              <input
                id="home-room-input"
                inputMode="numeric"
                maxLength={9}
                value={roomId}
                onChange={(e) => setRoomId(e.target.value.replace(/\D/g, ''))}
                placeholder="9 位会议号"
                className="h-11 min-w-0 flex-1 rounded-lg border border-suite-border bg-suite-surface px-3 text-xs text-suite-text outline-none placeholder:text-suite-muted focus:border-suite-primary dark:border-suite-border-dark dark:bg-suite-bg-dark dark:text-suite-text-dark dark:placeholder:text-suite-muted-dark"
              />
              <Button type="submit" disabled={roomId.length !== 9} className="h-11 px-4">
                加入
              </Button>
            </div>
            <p className="text-xs text-suite-muted dark:text-suite-muted-dark">
              输入会议号后可填写密码或主持人密钥
            </p>
          </form>
        </section>
      </div>

      {showSchedule && user && (
        <ScheduleMeetingDialog
          user={user}
          onClose={() => setShowSchedule(false)}
          onScheduled={(m) => {
            setTab('scheduled');
            void loadLists();
            showToast(`会议“${m.title}”预定成功，会议号 ${m.room_id}`);
          }}
        />
      )}
      {showJoin && <JoinMeetingDialog initialRoomId={roomId} onClose={() => setShowJoin(false)} />}

      <Dialog
        open={showLogoutConfirm}
        onOpenChange={(open) => !open && setShowLogoutConfirm(false)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg">退出登录</DialogTitle>
            <DialogDescription>确定要退出当前账户吗？退出后需要重新登录。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowLogoutConfirm(false)}>
              取消
            </Button>
            <Button variant="destructive" onClick={() => logoutToLogin(false)}>
              确认退出
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(confirmCancel)}
        onOpenChange={(open) => !open && setConfirmCancel(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg">取消预定</DialogTitle>
            <DialogDescription>确定要删除预定会议“{confirmCancel?.title}”吗？</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmCancel(null)}>
              取消
            </Button>
            <Button variant="destructive" onClick={cancelMeeting}>
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

const EmptyState: React.FC<{ text: string; hint: string }> = ({ text, hint }) => (
  <div className="flex flex-col items-center justify-center rounded-[10px] border border-dashed border-suite-border bg-suite-surface/50 py-20 dark:border-suite-border-dark dark:bg-suite-surface-dark/40">
    <p className="text-sm text-suite-text dark:text-suite-text-dark">{text}</p>
    <p className="mt-1.5 text-xs text-suite-muted dark:text-suite-muted-dark">{hint}</p>
  </div>
);

export default HomePage;
