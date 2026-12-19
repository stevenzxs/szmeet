import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileExport, FileText } from '@ricons/tabler';
import { apiRequest } from '../api';
import AdminViewToggle from '../components/AdminViewToggle';
import MinutesDetailDialog from '../components/MinutesDetailDialog';
import AdminDataCard from '../components/admin/AdminDataCard';
import AdminFilterBar, { filterInputCls, filterLabelCls } from '../components/admin/AdminFilterBar';
import AdminPagination from '../components/admin/AdminPagination';
import TableIconButton from '../components/admin/TableIconButton';
import { useAdminViewPreference } from '../hooks/useAdminViewPreference';
import { Button } from '../../components/ui/button';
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
import { canDownloadRecording } from '../scheduleUtils';
import { ErrorBanner } from '../ui';

interface AdminHistoryItem {
  room_id: string;
  title: string;
  start_time: string;
  end_time: string;
  status: string;
  has_recording: boolean;
  has_summary: boolean;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function formatShortDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatEndWithDuration(startIso: string, endIso: string): string {
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  const endText = formatShortDateTime(endIso);
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return endText;
  const mins = Math.round((e - s) / 60000);
  const duration = mins >= 60 && mins % 60 === 0 ? `${mins / 60}小时` : `${mins}分钟`;
  return `${endText}（${duration}）`;
}

function formatRoomId(roomId: string): string {
  return roomId.replace(/(\d{3})(?=\d)/g, '$1 ');
}

const AdminHistoryPage: React.FC = () => {
  const [items, setItems] = useState<AdminHistoryItem[]>([]);
  const [keyword, setKeyword] = useState('');
  const [recording, setRecording] = useState('all');
  const [applied, setApplied] = useState({ keyword: '', recording: 'all' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [minutesTarget, setMinutesTarget] = useState<AdminHistoryItem | null>(null);
  const { view, setView } = useAdminViewPreference('history');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ meetings: AdminHistoryItem[] }>(
        '/api/v1/admin/meetings/history',
        { auth: true },
      );
      setItems(res.meetings || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载会议历史失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const downloadRecording = async (roomId: string) => {
    setError('');
    try {
      const res = await apiRequest<{ download_url: string }>(
        `/api/v1/admin/meetings/${roomId}/recording-download`,
        { auth: true },
      );
      window.open(res.download_url, '_blank', 'noopener');
    } catch (err) {
      setError(err instanceof Error ? err.message : '获取录制下载链接失败');
    }
  };

  const filtered = useMemo(() => {
    const kw = applied.keyword.trim().toLowerCase();
    return items.filter((it) => {
      const matchKw = !kw || it.title.toLowerCase().includes(kw) || it.room_id.includes(kw);
      const matchRec =
        applied.recording === 'all' ||
        (applied.recording === 'recorded' && canDownloadRecording(it)) ||
        (applied.recording === 'none' && !canDownloadRecording(it));
      return matchKw && matchRec;
    });
  }, [items, applied]);

  const exportRecords = () => {
    const header = ['会议主题', '开始时间', '结束时间', '会议号', '录制状态'];
    const rows = filtered.map((it) => [
      it.title,
      formatShortDateTime(it.start_time),
      formatEndWithDuration(it.start_time, it.end_time),
      it.room_id,
      it.has_recording ? '已录制' : '无录制',
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meeting-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice(`已导出 ${filtered.length} 条会议历史记录`);
    window.setTimeout(() => setNotice(''), 2500);
  };

  const renderActions = (it: AdminHistoryItem) => (
    <div className="flex items-center gap-2">
      {canDownloadRecording(it) && (
        <TableIconButton
          label="下载会议录制"
          icon={Download}
          onClick={() => downloadRecording(it.room_id)}
        />
      )}
      <TableIconButton
        label={`查看 ${it.title} 纪要`}
        icon={FileText}
        onClick={() => {
          setNotice(
            it.has_summary
              ? `会议 ${it.room_id} 纪要已生成，可在会议室“会议纪要”面板查看`
              : `会议 ${it.room_id} 暂无 AI 纪要`,
          );
          setMinutesTarget(it);
        }}
      />
    </div>
  );

  return (
    <div className="flex flex-col gap-[18px]">
      <AdminFilterBar
        searchLabel="搜索会议历史"
        onSearch={() => setApplied({ keyword, recording })}
        onReset={() => {
          setKeyword('');
          setRecording('all');
          setApplied({ keyword: '', recording: 'all' });
        }}
      >
        <label htmlFor="history-kw" className={filterLabelCls}>
          会议主题
        </label>
        <Input
          id="history-kw"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="主题或会议号"
          className={cn(filterInputCls, 'max-sm:w-full sm:w-[190px]')}
        />
        <span className={filterLabelCls}>录制</span>
        <Select value={recording} onValueChange={setRecording}>
          <SelectTrigger aria-label="录制状态" className="max-sm:w-full sm:w-[110px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部</SelectItem>
            <SelectItem value="recorded">已录制</SelectItem>
            <SelectItem value="none">无录制</SelectItem>
          </SelectContent>
        </Select>
      </AdminFilterBar>

      <ErrorBanner message={error} />
      {notice && (
        <p role="status" className="text-xs text-suite-success dark:text-suite-success-dark">
          {notice}
        </p>
      )}

      <AdminDataCard
        action={
          <Button onClick={exportRecords}>
            <FileExport width={15} height={15} aria-hidden="true" />
            导出记录
          </Button>
        }
        toolbar={<AdminViewToggle value={view} onChange={setView} label="会议历史显示方式" />}
        footer={<AdminPagination total={filtered.length} page={1} pageSize={10} />}
      >
        {view === 'table' ? (
          <Table>
            <caption className="sr-only">会议历史列表</caption>
            <TableHeader>
              <TableRow className="h-12 border-b-0">
                <TableHead>会议主题</TableHead>
                <TableHead>开始时间</TableHead>
                <TableHead>结束时间</TableHead>
                <TableHead>会议号</TableHead>
                <TableHead>录制</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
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
                    暂无会议历史
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((it) => (
                  <TableRow key={it.room_id}>
                    <TableCell className="font-medium">{it.title}</TableCell>
                    <TableCell>{formatShortDateTime(it.start_time)}</TableCell>
                    <TableCell>{formatEndWithDuration(it.start_time, it.end_time)}</TableCell>
                    <TableCell className="font-mono">{formatRoomId(it.room_id)}</TableCell>
                    <TableCell>
                      <span
                        className={
                          it.has_recording
                            ? 'text-suite-text dark:text-suite-text-dark'
                            : 'text-suite-muted dark:text-suite-muted-dark'
                        }
                      >
                        {it.has_recording ? '已录制' : '无录制'}
                      </span>
                    </TableCell>
                    <TableCell>{renderActions(it)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        ) : (
          <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {loading ? (
              <p className="py-8 text-center text-xs text-suite-muted sm:col-span-2 xl:col-span-3 dark:text-suite-muted-dark">
                加载中…
              </p>
            ) : filtered.length === 0 ? (
              <p className="py-8 text-center text-xs text-suite-muted sm:col-span-2 xl:col-span-3 dark:text-suite-muted-dark">
                暂无会议历史
              </p>
            ) : (
              filtered.map((it) => (
                <article
                  key={it.room_id}
                  className="flex min-w-0 flex-col gap-2.5 rounded-[10px] border border-suite-border p-4 dark:border-suite-border-dark"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="break-words text-sm text-suite-text dark:text-suite-text-dark">
                      {it.title}
                    </h2>
                    {renderActions(it)}
                  </div>
                  <dl className="flex flex-col gap-[7px]">
                    <div className="flex h-[26px] items-center justify-between rounded-[5px] bg-suite-subtle px-2 dark:bg-suite-subtle-dark">
                      <dt className="text-suite-muted dark:text-suite-muted-dark">开始时间</dt>
                      <dd className="font-medium">{formatShortDateTime(it.start_time)}</dd>
                    </div>
                    <div className="flex h-[26px] items-center justify-between rounded-[5px] bg-suite-subtle px-2 dark:bg-suite-subtle-dark">
                      <dt className="text-suite-muted dark:text-suite-muted-dark">结束时间</dt>
                      <dd className="font-medium">
                        {formatEndWithDuration(it.start_time, it.end_time)}
                      </dd>
                    </div>
                    <div className="flex h-[26px] items-center justify-between rounded-[5px] bg-suite-subtle px-2 dark:bg-suite-subtle-dark">
                      <dt className="text-suite-muted dark:text-suite-muted-dark">会议号</dt>
                      <dd className="break-all font-mono font-medium">
                        {formatRoomId(it.room_id)}
                      </dd>
                    </div>
                    <div className="flex h-[26px] items-center justify-between rounded-[5px] bg-suite-subtle px-2 dark:bg-suite-subtle-dark">
                      <dt className="text-suite-muted dark:text-suite-muted-dark">录制状态</dt>
                      <dd className="font-medium">{it.has_recording ? '已录制' : '无录制'}</dd>
                    </div>
                  </dl>
                </article>
              ))
            )}
          </div>
        )}
      </AdminDataCard>

      <MinutesDetailDialog
        meeting={minutesTarget}
        onClose={() => setMinutesTarget(null)}
        onDownloadRecording={downloadRecording}
      />
    </div>
  );
};

export default AdminHistoryPage;
