import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileDownload, FileExport, FileText } from '@ricons/tabler';
import { apiRequest } from '../api';
import AdminViewToggle from '../components/AdminViewToggle';
import MinutesDetailDialog from '../components/MinutesDetailDialog';
import AdminDataCard, { LoadingOverlay } from '../components/admin/AdminDataCard';
import AdminFilterBar, { filterInputCls, filterLabelCls } from '../components/admin/AdminFilterBar';
import AdminPagination from '../components/admin/AdminPagination';
import TableIconButton from '../components/admin/TableIconButton';
import { useAdminViewPreference } from '../hooks/useAdminViewPreference';
import { downloadMeetingMinutes, type HistoryMinutesStatus } from '../minutesDownload';
import { showToast } from '../toast';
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
import { useAdminPermissions } from '../adminSession';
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
  /** 后端在纪要可下载时返回 true，含可转换的旧归档。 */
  has_minutes?: boolean;
  minutes_status?: HistoryMinutesStatus;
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
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [recording, setRecording] = useState('all');
  const [applied, setApplied] = useState({ keyword: '', recording: 'all' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [minutesTarget, setMinutesTarget] = useState<AdminHistoryItem | null>(null);
  const { view, setView } = useAdminViewPreference('history');
  const { can } = useAdminPermissions();
  const canDownloadRec = can('history:recording-download');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // 筛选与分页都在后端 SQL 层生效：keyword/recording 计入 total，当前页只返回 ≤10 条。
      const params = new URLSearchParams({ page: String(page), page_size: '10' });
      if (applied.keyword.trim()) params.set('keyword', applied.keyword.trim());
      if (applied.recording !== 'all') params.set('recording', applied.recording);
      const res = await apiRequest<{ meetings?: AdminHistoryItem[]; total?: number }>(
        `/api/v1/admin/meetings/history?${params.toString()}`,
        { auth: true },
      );
      const list = res.meetings || [];
      setItems(list);
      setTotal(res.total ?? list.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载会议历史失败');
    } finally {
      setLoading(false);
    }
  }, [page, applied]);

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

  const downloadMinutes = async (roomId: string) => {
    setError('');
    try {
      await downloadMeetingMinutes(roomId);
    } catch (err) {
      setError(err instanceof Error ? err.message : '下载会议纪要失败');
    }
  };

  // 后端已按 keyword/recording 过滤并分页，前端直接渲染当前页数据。
  const filtered = items;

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
    showToast(`已导出 ${filtered.length} 条会议历史记录`);
  };

  const renderActions = (it: AdminHistoryItem) => (
    <div className="flex items-center gap-2">
      {canDownloadRec && canDownloadRecording(it) && (
        <TableIconButton
          label="下载会议录制"
          icon={Download}
          onClick={() => downloadRecording(it.room_id)}
        />
      )}
      {it.has_minutes === true && (
        <TableIconButton
          label="下载会议纪要"
          icon={FileDownload}
          onClick={() => downloadMinutes(it.room_id)}
        />
      )}
      <TableIconButton
        label={`查看 ${it.title} 纪要`}
        icon={FileText}
        onClick={() => {
          showToast(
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
        onSearch={() => {
          setPage(1);
          setApplied({ keyword, recording });
        }}
        onReset={() => {
          setKeyword('');
          setRecording('all');
          setPage(1);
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

      <AdminDataCard
        action={
          <Button onClick={exportRecords}>
            <FileExport width={15} height={15} aria-hidden="true" />
            导出记录
          </Button>
        }
        toolbar={<AdminViewToggle value={view} onChange={setView} label="会议历史显示方式" />}
        footer={<AdminPagination total={total} page={page} pageSize={10} onPageChange={setPage} />}
      >
        <div className="relative" aria-busy={loading}>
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
                {!loading && filtered.length === 0 ? (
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
              {!loading && filtered.length === 0 ? (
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
          {loading && <LoadingOverlay />}
        </div>
      </AdminDataCard>

      <MinutesDetailDialog
        meeting={minutesTarget}
        onClose={() => setMinutesTarget(null)}
        onDownloadRecording={canDownloadRec ? downloadRecording : undefined}
      />
    </div>
  );
};

export default AdminHistoryPage;
