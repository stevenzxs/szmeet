import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api';
import AdminLayout, { useAdminUser } from '../components/AdminLayout';
import { canDownloadRecording, formatFullDateTime } from '../scheduleUtils';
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

const AdminHistoryPage: React.FC = () => {
  const me = useAdminUser();
  const [items, setItems] = useState<AdminHistoryItem[]>([]);
  const [keyword, setKeyword] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    if (!me) return;
    setLoading(true);
    try {
      const res = await apiRequest<{ meetings: AdminHistoryItem[] }>('/api/v1/admin/meetings/history', { auth: true });
      setItems(res.meetings || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载会议历史失败');
    } finally {
      setLoading(false);
    }
  }, [me]);

  useEffect(() => {
    void load();
  }, [load]);

  const downloadRecording = async (roomId: string) => {
    setError('');
    try {
      const res = await apiRequest<{ download_url: string }>(`/api/v1/admin/meetings/${roomId}/recording-download`, { auth: true });
      window.open(res.download_url, '_blank', 'noopener');
    } catch (err) {
      setError(err instanceof Error ? err.message : '获取录制下载链接失败');
    }
  };

  const filtered = items.filter((it) => {
    const kw = keyword.trim().toLowerCase();
    return !kw || it.title.toLowerCase().includes(kw) || it.room_id.includes(kw);
  });

  return (
    <AdminLayout active="history" title="会议历史" subtitle="查看系统内已结束会议；仅开启并完成录制的会议支持下载录制文件">
      <div className="mb-4 flex flex-col gap-2">
        <ErrorBanner message={error} />
        {notice && <p className="text-sm text-emerald-600 dark:text-emerald-400">{notice}</p>}
        <input
          aria-label="搜索会议历史"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="搜索会议主题或会议号…"
          className="h-10 w-72 rounded-lg border border-slate-200 bg-white px-3.5 text-sm outline-none focus:border-[#1478F0] dark:border-slate-700 dark:bg-[#22262E] dark:text-slate-100"
        />
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-100 bg-white shadow-sm dark:border-slate-800 dark:bg-[#22262E]">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-100 bg-slate-50/60 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
            <tr>
              <th className="px-5 py-3.5">会议主题</th>
              <th className="px-5 py-3.5">会议开始时间</th>
              <th className="px-5 py-3.5">结束时间（预定+时长）</th>
              <th className="px-5 py-3.5">会议号</th>
              <th className="px-5 py-3.5">录制状态</th>
              <th className="px-5 py-3.5">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <tr><td colSpan={6} className="px-5 py-10 text-center text-slate-400">加载中…</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={6} className="px-5 py-10 text-center text-slate-400">暂无会议历史</td></tr>
            ) : (
              filtered.map((it) => (
                <tr key={it.room_id} className="text-slate-700 dark:text-slate-200">
                  <td className="px-5 py-3.5 font-medium">{it.title}</td>
                  <td className="px-5 py-3.5 text-xs text-slate-500 dark:text-slate-400">{formatFullDateTime(it.start_time)}</td>
                  <td className="px-5 py-3.5 text-xs text-slate-500 dark:text-slate-400">{formatFullDateTime(it.end_time)}</td>
                  <td className="px-5 py-3.5 font-mono text-xs">{it.room_id}</td>
                  <td className="px-5 py-3.5">
                    <span className={`text-xs font-medium ${it.has_recording ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}>
                      {it.has_recording ? '已录制' : '无录制'}
                    </span>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setNotice(it.has_summary ? `会议 ${it.room_id} 纪要已生成，可在会议室“会议纪要”面板查看` : `会议 ${it.room_id} 暂无 AI 纪要`)}
                        className="rounded-lg bg-[#E5F0FF] px-3 py-1.5 text-xs font-semibold text-[#1478F0] dark:bg-[#253B56] dark:text-[#3B8DFF]"
                      >
                        查看纪要
                      </button>
                      {canDownloadRecording(it) && (
                        <button
                          type="button"
                          onClick={() => downloadRecording(it.room_id)}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          下载会议录制
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </AdminLayout>
  );
};

export default AdminHistoryPage;
