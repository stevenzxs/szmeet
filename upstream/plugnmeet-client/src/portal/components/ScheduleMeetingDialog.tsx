import React, { useEffect, useState } from 'react';
import { apiRequest, PortalUser } from '../api';
import { combineLocalDateTime, defaultScheduleDateTime } from '../scheduleUtils';
import { ErrorBanner, PrimaryButton, SecondaryButton } from '../ui';

export interface ScheduledMeeting {
  id: number;
  room_id: string;
  title: string;
  host_username: string;
  nickname: string;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  has_password: boolean;
  status: string;
  meeting_link?: string;
}

interface ScheduleMeetingDialogProps {
  user: PortalUser;
  onClose: () => void;
  onScheduled: (meeting: ScheduledMeeting, hostKey: string) => void;
}

const ScheduleMeetingDialog: React.FC<ScheduleMeetingDialogProps> = ({ user, onClose, onScheduled }) => {
  const defaults = defaultScheduleDateTime();
  const [title, setTitle] = useState('');
  const [nickname, setNickname] = useState(user.username);
  const [date, setDate] = useState(defaults.date);
  const [time, setTime] = useState(defaults.time);
  const [duration, setDuration] = useState(60);
  const [usePassword, setUsePassword] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState<'save' | 'join' | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (joinNow: boolean) => {
    setError('');
    if (!title.trim()) {
      setError('请输入会议主题');
      return;
    }
    if (!nickname.trim()) {
      setError('请输入昵称');
      return;
    }
    let startISO = '';
    try {
      startISO = combineLocalDateTime(date, time);
      if (new Date(startISO).getTime() < Date.now() - 30000) {
        throw new Error('开始时间不能早于当前时间');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '开始时间无效');
      return;
    }
    if (usePassword && !password.trim()) {
      setError('设置入会密码时请输入密码');
      return;
    }
    setSubmitting(joinNow ? 'join' : 'save');
    try {
      const res = await apiRequest<{ status: boolean; meeting: ScheduledMeeting; host_key: string }>(
        '/api/v1/meetings/schedule',
        {
          method: 'POST',
          auth: true,
          body: {
            title: title.trim(),
            nickname: nickname.trim(),
            start_time: startISO,
            duration_minutes: duration,
            ...(usePassword ? { password: password.trim() } : {}),
          },
        },
      );
      if (joinNow) {
        const joined = await apiRequest<{ status: boolean; token: string }>('/api/v1/meetings/join', {
          method: 'POST',
          auth: true,
          body: { room_id: res.meeting.room_id, nickname: nickname.trim(), host_key: res.host_key },
        });
        sessionStorage.setItem(`pnm_host_key_${res.meeting.room_id}`, res.host_key);
        window.location.href = `/?access_token=${encodeURIComponent(joined.token)}`;
        return;
      }
      sessionStorage.setItem(`pnm_host_key_${res.meeting.room_id}`, res.host_key);
      onScheduled(res.meeting, res.host_key);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '预定会议失败');
    } finally {
      setSubmitting(null);
    }
  };

  const inputCls =
    'h-11 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 outline-none focus:border-[#1478F0] focus:ring-4 focus:ring-[#1478F0]/15 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="预定会议">
      <div className="w-full max-w-xl rounded-2xl bg-white p-7 shadow-xl dark:bg-[#22262E]">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">预定会议</h2>
          <button type="button" aria-label="关闭" onClick={onClose} className="text-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
            ✕
          </button>
        </div>

        <div className="flex flex-col gap-4">
          <ErrorBanner message={error} />
          <div className="grid grid-cols-[64px_1fr] items-center gap-3">
            <label htmlFor="sch-title" className="text-sm font-medium text-slate-700 dark:text-slate-300">主题</label>
            <input id="sch-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：项目周会" className={inputCls} />
          </div>
          <div className="grid grid-cols-[64px_1fr] items-center gap-3">
            <label htmlFor="sch-nick" className="text-sm font-medium text-slate-700 dark:text-slate-300">昵称<span className="ml-0.5 text-red-500">*</span></label>
            <input id="sch-nick" value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="主持人昵称" className={inputCls} />
          </div>
          <div className="grid grid-cols-[64px_1fr] items-center gap-3">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">开始</span>
            <div className="flex gap-2">
              <input aria-label="开始日期" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
              <input aria-label="开始时间" type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inputCls} />
            </div>
          </div>
          <div className="grid grid-cols-[64px_1fr] items-center gap-3">
            <label htmlFor="sch-duration" className="text-sm font-medium text-slate-700 dark:text-slate-300">时长</label>
            <select id="sch-duration" value={duration} onChange={(e) => setDuration(Number(e.target.value))} className={inputCls}>
              <option value={30}>30 分钟</option>
              <option value={60}>1 小时</option>
              <option value={90}>1.5 小时</option>
              <option value={120}>2 小时</option>
              <option value={180}>3 小时</option>
            </select>
          </div>
          <div className="grid grid-cols-[64px_1fr] items-center gap-3">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">安全</span>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <input type="checkbox" checked={usePassword} onChange={(e) => setUsePassword(e.target.checked)} className="h-4 w-4 accent-[#1478F0]" />
              入会密码
            </label>
          </div>
          {usePassword && (
            <div className="grid grid-cols-[64px_1fr] items-center gap-3">
              <label htmlFor="sch-pwd" className="text-sm font-medium text-slate-700 dark:text-slate-300">密码</label>
              <input id="sch-pwd" type="text" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="输入入会密码" className={inputCls} />
            </div>
          )}
          <div className="grid grid-cols-[64px_1fr] items-start gap-3">
            <span className="pt-2 text-sm font-medium text-slate-700 dark:text-slate-300">密钥</span>
            <p className="rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              预定成功后由服务端生成主持人密钥（仅展示一次）。凭此密钥以主持人身份进入该会议（“我的预定”会自动使用；分享给他人后，对方在加入会议时填写密钥同样可以成为主持人）。
            </p>
          </div>
        </div>

        <div className="mt-7 flex justify-end gap-3">
          <SecondaryButton type="button" onClick={onClose}>取消</SecondaryButton>
          <SecondaryButton type="button" disabled={submitting !== null} onClick={() => submit(false)} className="border-[#1478F0]/40 text-[#1478F0] dark:text-[#3B8DFF]">
            {submitting === 'save' ? '预定中…' : '预定'}
          </SecondaryButton>
          <PrimaryButton type="button" disabled={submitting !== null} onClick={() => submit(true)}>
            {submitting === 'join' ? '正在进入…' : '预定并加入'}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
};

export default ScheduleMeetingDialog;
