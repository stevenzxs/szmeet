import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest, PortalUser } from '../api';
import JoinMeetingDialog from '../components/JoinMeetingDialog';
import PortalRail from '../components/PortalRail';
import ScheduleMeetingDialog, { ScheduledMeeting } from '../components/ScheduleMeetingDialog';
import { buildMeetingLink, formatFullDateTime, formatMeetingTime } from '../scheduleUtils';
import { getHomeTab } from '../route';
import { ErrorBanner } from '../ui';

interface HistoryMeeting {
  room_id: string;
  title: string;
  start_time: string;
  end_time: string;
  status: string;
  has_recording: boolean;
  has_summary: boolean;
}

const statusLabel: Record<string, string> = {
  scheduled: '即将开始',
  active: '进行中',
  ended: '已结束',
  cancelled: '已取消',
};

const HomePage: React.FC = () => {
  const [user, setUser] = useState<PortalUser | null>(null);
  const [tab, setTab] = useState<'scheduled' | 'history'>(() => getHomeTab(window.location.hash));
  const [scheduled, setScheduled] = useState<ScheduledMeeting[]>([]);
  const [history, setHistory] = useState<HistoryMeeting[]>([]);
  const [roomId, setRoomId] = useState('');
  const [showSchedule, setShowSchedule] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState<ScheduledMeeting | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loadingQuick, setLoadingQuick] = useState(false);

  const loadLists = useCallback(async () => {
    try {
      const [s, h] = await Promise.all([
        apiRequest<{ meetings: ScheduledMeeting[] }>('/api/v1/meetings/scheduled', { auth: true }),
        apiRequest<{ meetings: HistoryMeeting[] }>('/api/v1/meetings/history', { auth: true }),
      ]);
      setScheduled(s.meetings || []);
      setHistory(h.meetings || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载会议列表失败');
    }
  }, []);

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

  const startQuick = async () => {
    setError('');
    setLoadingQuick(true);
    try {
      const res = await apiRequest<{ token: string }>('/api/v1/meetings/quick', {
        method: 'POST',
        auth: true,
        body: {},
      });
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
      const res = await apiRequest<{ token: string }>('/api/v1/meetings/join', {
        method: 'POST',
        auth: true,
        body: { room_id: m.room_id, ...(hostKey ? { host_key: hostKey } : {}) },
      });
      window.location.href = `/?access_token=${encodeURIComponent(res.token)}`;
    } catch (err) {
      setError(err instanceof Error ? err.message : '进入会议失败，如需密码请通过“加入会议”输入');
    }
  };

  const copyLink = async (roomIdToCopy: string) => {
    await window.navigator.clipboard.writeText(
      buildMeetingLink(window.location.origin, roomIdToCopy),
    );
    setNotice(`会议号 ${roomIdToCopy} 的邀请链接已复制`);
    window.setTimeout(() => setNotice(''), 2500);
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
    { label: '加入会议', icon: '＋', onClick: () => setShowJoin(true) },
    { label: '快速会议', icon: '⚡', onClick: startQuick, loading: loadingQuick },
    { label: '预定会议', icon: '✓', onClick: () => setShowSchedule(true) },
    {
      label: '会议号',
      icon: '▣',
      onClick: () => document.getElementById('home-room-input')?.focus(),
    },
  ];

  return (
    <div className="flex min-h-screen bg-[#F4F7FB] dark:bg-[#171A20]">
      <PortalRail className="min-h-screen" />

      <div className="flex min-w-0 flex-1 flex-col md:flex-row">
        <section className="w-full shrink-0 border-b border-slate-200/80 bg-white p-8 dark:border-slate-800 dark:bg-[#1D2129] md:w-[520px] md:border-b-0 md:border-r lg:w-[520px]">
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">我的会议</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            开始一场新的交流，或加入已有会议
          </p>

          <div className="mt-8 grid grid-cols-2 gap-x-6 gap-y-6">
            {quickActions.map((a) => (
              <button
                key={a.label}
                type="button"
                onClick={a.onClick}
                disabled={a.loading}
                className="group flex flex-col items-center gap-2.5"
              >
                <span
                  aria-hidden="true"
                  className="flex h-20 w-20 items-center justify-center rounded-2xl bg-[#1478F0] text-3xl font-bold text-white shadow-sm transition group-hover:-translate-y-0.5 group-hover:shadow-md dark:bg-[#3B8DFF]"
                >
                  {a.loading ? '…' : a.icon}
                </span>
                <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  {a.label}
                </span>
              </button>
            ))}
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
            className="mt-8 border-t border-slate-100 pt-6 dark:border-slate-800"
          >
            <label
              htmlFor="home-room-input"
              className="text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              会议号加入
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id="home-room-input"
                inputMode="numeric"
                maxLength={9}
                value={roomId}
                onChange={(e) => setRoomId(e.target.value.replace(/\D/g, ''))}
                placeholder="输入 9 位会议号"
                className="h-11 min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-[#1478F0] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={roomId.length !== 9}
                className="h-11 shrink-0 rounded-lg bg-[#1478F0] px-5 text-sm font-semibold text-white disabled:opacity-50 dark:bg-[#3B8DFF]"
              >
                加入
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-400">输入会议号后可填写密码或主持人密钥</p>
          </form>
        </section>

        <section className="min-w-0 flex-1 p-8 lg:p-14">
          <div className="border-b border-slate-200 pb-5 dark:border-slate-800">
            <div>
              <h2 className="text-3xl font-bold text-slate-900 dark:text-slate-100">
                {now.getMonth() + 1}月{now.getDate()}日
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                {weekdays[now.getDay()]}
              </p>
            </div>
            <div className="mt-5 flex justify-end">
              <div className="flex rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
                {(['scheduled', 'history'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTab(t)}
                    className={`rounded-md px-4 py-2 text-sm font-medium transition ${
                      tab === t
                        ? 'bg-white text-[#1478F0] shadow-sm dark:bg-slate-700 dark:text-[#3B8DFF]'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {t === 'scheduled' ? '预定会议' : '会议历史'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-2">
            <ErrorBanner message={error} />
            {notice && (
              <p className="rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-300">
                {notice}
              </p>
            )}
          </div>

          {tab === 'scheduled' ? (
            <div className="mt-4 flex flex-col gap-3">
              {scheduled.length === 0 ? (
                <EmptyState text="暂无预定会议" hint="点击快捷操作区“预定会议”创建一场会议" />
              ) : (
                scheduled.map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-100 bg-white p-5 dark:border-slate-800 dark:bg-[#22262E]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                          {m.title}
                        </h3>
                        <span
                          className={`text-xs font-medium ${m.status === 'active' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}
                        >
                          {statusLabel[m.status] ?? m.status}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                        {formatMeetingTime(m.start_time)} · 会议号 {m.room_id}
                        {m.has_password ? ' · 已设密码' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-sm">
                      <button
                        type="button"
                        onClick={() => enterScheduled(m)}
                        className="font-medium text-slate-700 hover:text-[#1478F0] dark:text-slate-200"
                      >
                        进入
                      </button>
                      <button
                        type="button"
                        onClick={() => copyLink(m.room_id)}
                        className="text-slate-500 hover:text-[#1478F0] dark:text-slate-400"
                      >
                        复制邀请
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmCancel(m)}
                        className="text-red-500 hover:underline"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="mt-4 flex flex-col gap-3">
              {history.length === 0 ? (
                <EmptyState text="暂无会议历史" hint="结束后的会议会显示在这里" />
              ) : (
                history.map((h) => (
                  <div
                    key={h.room_id}
                    className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-100 bg-white p-5 dark:border-slate-800 dark:bg-[#22262E]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                          {h.title}
                        </h3>
                        <span className="text-xs text-slate-400">
                          {statusLabel[h.status] ?? h.status}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                        {formatFullDateTime(h.start_time)} - {formatFullDateTime(h.end_time)} ·
                        会议号 {h.room_id}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-sm">
                      <button
                        type="button"
                        onClick={() =>
                          setNotice(
                            h.has_summary
                              ? `会议 ${h.room_id} 纪要已生成，可在会议室“会议纪要”面板查看`
                              : `会议 ${h.room_id} 暂无 AI 纪要`,
                          )
                        }
                        className="rounded-lg bg-[#E5F0FF] px-3 py-1.5 text-xs font-semibold text-[#1478F0] dark:bg-[#253B56] dark:text-[#3B8DFF]"
                      >
                        查看纪要
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>

      {showSchedule && user && (
        <ScheduleMeetingDialog
          user={user}
          onClose={() => setShowSchedule(false)}
          onScheduled={(m) => {
            setTab('scheduled');
            void loadLists();
            setNotice(`会议“${m.title}”预定成功，会议号 ${m.room_id}`);
          }}
        />
      )}
      {showJoin && <JoinMeetingDialog initialRoomId={roomId} onClose={() => setShowJoin(false)} />}
      {confirmCancel && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 dark:bg-[#22262E]">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">取消预定</h2>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              确定要删除预定会议“{confirmCancel.title}”吗？
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmCancel(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm dark:border-slate-700 dark:text-slate-200"
              >
                取消
              </button>
              <button
                type="button"
                onClick={cancelMeeting}
                className="rounded-lg bg-red-500 px-4 py-2 text-sm font-medium text-white"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const EmptyState: React.FC<{ text: string; hint: string }> = ({ text, hint }) => (
  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-20 dark:border-slate-800">
    <div className="text-4xl text-slate-300 dark:text-slate-600">☕</div>
    <p className="mt-3 text-sm font-medium text-slate-600 dark:text-slate-300">{text}</p>
    <p className="mt-1 text-xs text-slate-400">{hint}</p>
  </div>
);

export default HomePage;
