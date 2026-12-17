import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest, PortalUser } from '../api';
import ScheduleMeetingDialog, { ScheduledMeeting } from '../components/ScheduleMeetingDialog';
import { buildMeetingLink, formatFullDateTime } from '../scheduleUtils';
import { ErrorBanner, PrimaryButton } from '../ui';

const AdminScheduledPage: React.FC<{ adminUser: PortalUser }> = ({ adminUser }) => {
  const [meetings, setMeetings] = useState<ScheduledMeeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showSchedule, setShowSchedule] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ScheduledMeeting | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ meetings: ScheduledMeeting[] }>(
        '/api/v1/admin/meetings/scheduled',
        { auth: true },
      );
      setMeetings(res.meetings || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载会议预定失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const enter = async (m: ScheduledMeeting) => {
    try {
      const res = await apiRequest<{ token: string }>('/api/v1/meetings/join', {
        method: 'POST',
        auth: true,
        body: { room_id: m.room_id },
      });
      window.location.href = `/?access_token=${encodeURIComponent(res.token)}`;
    } catch (err) {
      setError(err instanceof Error ? err.message : '进入会议失败（如需密码请通过会议号加入）');
    }
  };

  const copyLink = async (m: ScheduledMeeting) => {
    const link = m.meeting_link || buildMeetingLink(window.location.origin, m.room_id);
    await window.navigator.clipboard.writeText(link);
    setNotice(`会议“${m.title}”链接已复制`);
    window.setTimeout(() => setNotice(''), 2500);
  };

  const remove = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/v1/admin/meetings/scheduled/${deleteTarget.id}`, {
        method: 'DELETE',
        auth: true,
      });
      setDeleteTarget(null);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除预定失败');
      setDeleteTarget(null);
    }
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-2">
          <ErrorBanner message={error} />
          {notice && <p className="text-sm text-emerald-600 dark:text-emerald-400">{notice}</p>}
        </div>
        <PrimaryButton type="button" onClick={() => setShowSchedule(true)}>
          ＋ 预定新会议
        </PrimaryButton>
      </div>
      {loading ? (
        <p className="py-10 text-center text-sm text-slate-400">加载中…</p>
      ) : meetings.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 py-16 text-center text-sm text-slate-400 dark:border-slate-800">
          暂无预定会议
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {meetings.map((m) => (
            <div
              key={m.id}
              className="flex min-w-0 flex-col items-stretch gap-4 rounded-xl border border-slate-100 bg-white p-4 dark:border-slate-800 dark:bg-[#22262E] sm:flex-row sm:items-center sm:gap-5 sm:p-5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="break-words text-base font-semibold text-slate-900 dark:text-slate-100">
                    {m.title}
                  </h3>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${m.status === 'active' ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'}`}
                  >
                    {m.status === 'active' ? '进行中' : '即将开始'}
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  会议链接：
                  <button
                    type="button"
                    onClick={() => copyLink(m)}
                    className="break-all text-left text-[#1478F0] hover:underline dark:text-[#3B8DFF]"
                  >
                    {m.meeting_link || buildMeetingLink(window.location.origin, m.room_id)}
                  </button>
                </p>
                <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  会议时间：{formatFullDateTime(m.start_time)} - {formatFullDateTime(m.end_time)}
                  <span>会议号：{m.room_id}</span>
                  <span>主持人：{m.host_username}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyLink(m)}
                  className="h-9 rounded-lg border border-slate-200 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  复制链接
                </button>
                <button
                  type="button"
                  onClick={() => enter(m)}
                  className="h-9 rounded-lg bg-[#E5F0FF] px-4 text-xs font-semibold text-[#1478F0] hover:bg-[#d6e7ff] dark:bg-[#253B56] dark:text-[#3B8DFF]"
                >
                  进入
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(m)}
                  className="h-9 rounded-lg border border-slate-200 px-3.5 text-xs font-medium text-red-500 hover:bg-red-50 dark:border-slate-700 dark:hover:bg-red-950/30"
                >
                  删除
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {showSchedule && (
        <ScheduleMeetingDialog
          user={adminUser}
          onClose={() => setShowSchedule(false)}
          onScheduled={() => void load()}
        />
      )}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 dark:bg-[#22262E]">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">删除会议预定</h2>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              确定要删除“{deleteTarget.title}”的预定吗？进行中的会议将同时结束。
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm dark:border-slate-700 dark:text-slate-200"
              >
                取消
              </button>
              <button
                type="button"
                onClick={remove}
                className="rounded-lg bg-red-500 px-4 py-2 text-sm font-medium text-white"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default AdminScheduledPage;
