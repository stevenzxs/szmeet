import React, { useEffect, useState } from 'react';
import { Copy } from '@ricons/tabler';
import { apiRequest, PortalUser } from '../api';
import { rememberMeetingNotesEnabledForToken } from '../../helpers/meetingNotesEntry';
import { combineLocalDateTime, defaultScheduleDateTime } from '../scheduleUtils';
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
import { ErrorBanner } from '../ui';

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

const rowLabelCls = 'pt-3 text-xs font-medium text-suite-text dark:text-suite-text-dark';
const rowGridCls = 'grid grid-cols-[64px_minmax(0,1fr)] items-start gap-3';

const ScheduleMeetingDialog: React.FC<ScheduleMeetingDialogProps> = ({
  user,
  onClose,
  onScheduled,
}) => {
  const defaults = defaultScheduleDateTime();
  const [title, setTitle] = useState('');
  const [nickname, setNickname] = useState(user.username);
  const [date, setDate] = useState(defaults.date);
  const [time, setTime] = useState(defaults.time);
  const [duration, setDuration] = useState('60');
  const [usePassword, setUsePassword] = useState(false);
  const [password, setPassword] = useState('');
  const [hostKeyPreview, setHostKeyPreview] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState<'save' | 'join' | null>(null);

  useEffect(() => {
    setHostKeyPreview(sessionStorage.getItem('pnm_last_host_key') || '');
  }, []);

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
      const res = await apiRequest<{
        status: boolean;
        meeting: ScheduledMeeting;
        host_key: string;
      }>('/api/v1/meetings/schedule', {
        method: 'POST',
        auth: true,
        body: {
          title: title.trim(),
          nickname: nickname.trim(),
          start_time: startISO,
          duration_minutes: Number(duration),
          ...(usePassword ? { password: password.trim() } : {}),
        },
      });
      sessionStorage.setItem(`pnm_host_key_${res.meeting.room_id}`, res.host_key);
      sessionStorage.setItem('pnm_last_host_key', res.host_key);
      if (joinNow) {
        const joined = await apiRequest<{
          status: boolean;
          token: string;
          meetingNotesEnabled?: boolean;
        }>('/api/v1/meetings/join', {
          method: 'POST',
          auth: true,
          body: {
            room_id: res.meeting.room_id,
            nickname: nickname.trim(),
            host_key: res.host_key,
          },
        });
        rememberMeetingNotesEnabledForToken(joined.token, joined.meetingNotesEnabled);
        window.location.href = `/?access_token=${encodeURIComponent(joined.token)}`;
        return;
      }
      onScheduled(res.meeting, res.host_key);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '预定会议失败');
    } finally {
      setSubmitting(null);
    }
  };

  const copyKey = async () => {
    if (!hostKeyPreview) return;
    await window.navigator.clipboard.writeText(hostKeyPreview);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl" aria-label="预定会议">
        <DialogHeader>
          <DialogTitle className="text-xl">预定会议</DialogTitle>
        </DialogHeader>

        <div className="flex max-h-[65vh] flex-col gap-4 overflow-y-auto pr-1">
          <ErrorBanner message={error} />
          <div className={rowGridCls}>
            <label htmlFor="sch-title" className={rowLabelCls}>
              主题
            </label>
            <Input
              id="sch-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：项目周会"
            />
          </div>
          <div className={rowGridCls}>
            <label htmlFor="sch-nick" className={rowLabelCls}>
              昵称<span className="ml-0.5 text-suite-danger dark:text-suite-danger-dark">*</span>
            </label>
            <Input
              id="sch-nick"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="主持人昵称"
            />
          </div>
          <div className={rowGridCls}>
            <span className={rowLabelCls}>开始</span>
            <div className="flex flex-wrap gap-2">
              <Input
                aria-label="开始日期"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="min-w-36 flex-1"
              />
              <Input
                aria-label="开始时间"
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="min-w-28 flex-1"
              />
            </div>
          </div>
          <div className={rowGridCls}>
            <label htmlFor="sch-duration" className={rowLabelCls}>
              时长
            </label>
            <Select value={duration} onValueChange={setDuration}>
              <SelectTrigger id="sch-duration">
                <SelectValue placeholder="选择时长" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="30">30 分钟</SelectItem>
                <SelectItem value="60">1 小时</SelectItem>
                <SelectItem value="90">1.5 小时</SelectItem>
                <SelectItem value="120">2 小时</SelectItem>
                <SelectItem value="180">3 小时</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className={rowGridCls}>
            <span className={rowLabelCls}>安全</span>
            <div className="flex h-[46px] items-center gap-2 text-xs text-suite-text select-none dark:text-suite-text-dark">
              <Checkbox
                id="sch-use-password"
                checked={usePassword}
                onCheckedChange={(v) => setUsePassword(v === true)}
                aria-label="入会密码"
              />
              <span>入会密码</span>
            </div>
          </div>
          {usePassword && (
            <div className={rowGridCls}>
              <label htmlFor="sch-pwd" className={rowLabelCls}>
                密码
              </label>
              <Input
                id="sch-pwd"
                type="text"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="输入入会密码"
              />
            </div>
          )}
          <div className={rowGridCls}>
            <span className={rowLabelCls}>密钥</span>
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 rounded-lg border border-dashed border-suite-border bg-suite-subtle px-3 py-2 dark:border-suite-border-dark dark:bg-suite-subtle-dark">
                <code className="min-w-0 flex-1 truncate font-mono text-xs text-suite-text dark:text-suite-text-dark">
                  {hostKeyPreview || '预定成功后自动生成'}
                </code>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!hostKeyPreview}
                  onClick={copyKey}
                  className="h-7 px-2"
                >
                  <Copy width={13} height={13} aria-hidden="true" />
                  复制
                </Button>
              </div>
              <p className="text-xs leading-relaxed text-suite-muted dark:text-suite-muted-dark">
                凭此密钥以主持人身份进入该会议（“我的预定”会自动使用；分享给他人后，对方在加入会议时填写密钥同样可以成为主持人）。
              </p>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button
            variant="outline"
            disabled={submitting !== null}
            onClick={() => submit(false)}
            className="border-suite-primary/40 text-suite-primary dark:text-suite-primary-dark"
          >
            {submitting === 'save' ? '预定中…' : '预定'}
          </Button>
          <Button disabled={submitting !== null} onClick={() => submit(true)}>
            {submitting === 'join' ? '正在进入…' : '预定并加入'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ScheduleMeetingDialog;
