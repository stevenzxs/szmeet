import { apiRequest } from './api';

export type HistoryMinutesStatus = 'none' | 'generating' | 'ready' | 'unavailable';

const HISTORY_DOWNLOAD_TIMEOUT_MS = 90_000;

/** 后端 `GET /api/v1/meetings/:roomId/minutes-download` 响应（PR #55）。 */
export interface MinutesDownloadResponse {
  status: boolean;
  room_id?: string;
  title?: string;
  filename?: string;
  content?: string;
}

/** 用返回的 content 生成 Blob 并触发浏览器下载 `.md`（text/markdown;charset=utf-8）。 */
export function triggerMinutesDownload(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function requestMinutesDownload(
  roomId: string,
  signal?: AbortSignal,
): Promise<MinutesDownloadResponse> {
  return apiRequest<MinutesDownloadResponse>(`/api/v1/meetings/${roomId}/minutes-download`, {
    auth: true,
    signal,
  });
}

/** 首页会议历史只下载后端提供的文件名和正文。 */
export async function downloadHistoryMinutes(roomId: string): Promise<void> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), HISTORY_DOWNLOAD_TIMEOUT_MS);
  const res = await requestMinutesDownload(roomId, controller.signal).finally(() =>
    clearTimeout(timeout),
  );
  if (
    res?.status !== true ||
    typeof res.filename !== 'string' ||
    !res.filename.trim() ||
    typeof res.content !== 'string' ||
    !res.content.trim()
  ) {
    throw new Error('Invalid meeting minutes download response');
  }
  triggerMinutesDownload(res.content, res.filename);
}

/** 请求会议纪要下载接口并触发浏览器下载（优先后端 filename，兜底 meeting-minutes-<roomId>.md）。 */
export async function downloadMeetingMinutes(roomId: string): Promise<void> {
  const res = await requestMinutesDownload(roomId);
  if (!res.content || typeof res.content !== 'string') {
    throw new Error('会议纪要内容为空');
  }
  const filename =
    typeof res.filename === 'string' && res.filename.trim() !== ''
      ? res.filename.trim()
      : `meeting-minutes-${roomId}.md`;
  triggerMinutesDownload(res.content, filename);
}
