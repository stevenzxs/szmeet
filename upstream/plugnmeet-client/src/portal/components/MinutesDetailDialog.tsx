import React, { useState } from 'react';
import { Download, FileDownload, FileText } from '@ricons/tabler';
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
import { apiRequest } from '../api';
import { downloadMeetingMinutes } from '../minutesDownload';
import { formatFullDateTime } from '../scheduleUtils';
import { showToast } from '../toast';

export interface MinutesMeetingInfo {
  room_id: string;
  title: string;
  start_time: string;
  end_time: string;
  status: string;
  has_recording: boolean;
  has_summary: boolean;
  /** 后端逐条返回：是否已持久化 AI 会议纪要（可下载）。 */
  has_minutes?: boolean;
}

interface MinutesDetailDialogProps {
  meeting: MinutesMeetingInfo | null;
  onClose: () => void;
  onDownloadRecording?: (roomId: string) => void;
}

const MinutesDetailDialog: React.FC<MinutesDetailDialogProps> = ({
  meeting,
  onClose,
  onDownloadRecording,
}) => {
  const [downloadingMinutes, setDownloadingMinutes] = useState(false);

  if (!meeting) return null;

  const copyRoomId = async () => {
    await window.navigator.clipboard?.writeText(meeting.room_id);
  };

  const handleDownloadMinutes = async () => {
    setDownloadingMinutes(true);
    try {
      await downloadMeetingMinutes(meeting.room_id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '下载会议纪要失败');
    } finally {
      setDownloadingMinutes(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg" aria-label="会议纪要详情">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle className="text-xl">{meeting.title}</DialogTitle>
            <Badge variant={meeting.has_summary ? 'default' : 'secondary'}>
              {meeting.has_summary ? '纪要已生成' : '暂无 AI 纪要'}
            </Badge>
          </div>
          <DialogDescription>会议概况与 AI 纪要状态</DialogDescription>
        </DialogHeader>

        <dl className="flex flex-col gap-2 text-xs">
          <div className="flex items-center justify-between rounded-md bg-suite-subtle px-3 py-2 dark:bg-suite-subtle-dark">
            <dt className="text-suite-muted dark:text-suite-muted-dark">会议号</dt>
            <dd className="flex items-center gap-2 font-mono font-medium">
              {meeting.room_id}
              <Button variant="ghost" size="sm" className="h-6 px-2" onClick={copyRoomId}>
                复制
              </Button>
            </dd>
          </div>
          <div className="flex justify-between rounded-md bg-suite-subtle px-3 py-2 dark:bg-suite-subtle-dark">
            <dt className="text-suite-muted dark:text-suite-muted-dark">开始时间</dt>
            <dd className="font-medium">{formatFullDateTime(meeting.start_time)}</dd>
          </div>
          <div className="flex justify-between rounded-md bg-suite-subtle px-3 py-2 dark:bg-suite-subtle-dark">
            <dt className="text-suite-muted dark:text-suite-muted-dark">结束时间</dt>
            <dd className="font-medium">{formatFullDateTime(meeting.end_time)}</dd>
          </div>
          <div className="flex justify-between rounded-md bg-suite-subtle px-3 py-2 dark:bg-suite-subtle-dark">
            <dt className="text-suite-muted dark:text-suite-muted-dark">录制状态</dt>
            <dd className="font-medium">{meeting.has_recording ? '已录制' : '无录制'}</dd>
          </div>
        </dl>

        <div className="rounded-lg border border-suite-border bg-suite-subtle p-3.5 dark:border-suite-border-dark dark:bg-suite-subtle-dark">
          <div className="flex items-center gap-2 text-xs font-medium text-suite-text dark:text-suite-text-dark">
            <FileText
              width={15}
              height={15}
              className="text-suite-primary dark:text-suite-primary-dark"
              aria-hidden="true"
            />
            AI 会议纪要
          </div>
          <p className="mt-2 text-xs leading-relaxed text-suite-muted dark:text-suite-muted-dark">
            {meeting.has_summary
              ? '该会议的转写与 AI 纪要已生成，可在会议室内“会议纪要”面板查看实时概览、章节与行动项。'
              : '该会议暂无已生成的 AI 纪要。未开启转写或 AI 纪要服务不影响会议音视频与录制文件。'}
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            关闭
          </Button>
          {meeting.has_recording && onDownloadRecording && (
            <Button onClick={() => onDownloadRecording(meeting.room_id)}>
              <Download width={15} height={15} aria-hidden="true" />
              下载会议录制
            </Button>
          )}
          {(meeting.has_summary || meeting.has_minutes) && (
            <Button onClick={handleDownloadMinutes} disabled={downloadingMinutes}>
              <FileDownload width={15} height={15} aria-hidden="true" />
              下载会议纪要
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default MinutesDetailDialog;

export async function fetchAdminRecordingUrl(roomId: string): Promise<string> {
  const res = await apiRequest<{ download_url: string }>(
    `/api/v1/admin/meetings/${roomId}/recording-download`,
    { auth: true },
  );
  return res.download_url;
}
