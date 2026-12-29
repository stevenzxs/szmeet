export function combineLocalDateTime(date: string, time: string): string {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const tm = /^(\d{2}):(\d{2})$/.exec(time.trim());
  if (!dm || !tm) throw new Error('请选择有效的开始日期和时间');
  const year = Number(dm[1]);
  const month = Number(dm[2]);
  const day = Number(dm[3]);
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    throw new Error('开始日期或时间无效');
  }
  const dt = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day ||
    dt.getHours() !== hour ||
    dt.getMinutes() !== minute
  ) {
    throw new Error('开始日期或时间无效');
  }
  return dt.toISOString();
}

export function formatMeetingTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatFullDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${h}:${min}`;
}

export function buildMeetingLink(origin: string, roomId: string): string {
  return `${origin.replace(/\/$/, '')}/portal.html#/join/${roomId}`;
}

export function canDownloadRecording(m: { has_recording: boolean; status: string }): boolean {
  return m.has_recording === true && m.status !== 'cancelled';
}

/**
 * 历史列表「下载会议录像」图标按钮显示条件：必须有已发布录制，且当前请求用户是该会议创建者/房主。
 * is_owner 由后端 /api/v1/meetings/history（及 admin history 接口）逐条返回。
 */
export function canDownloadOwnRecording(m: {
  has_recording?: boolean;
  is_owner?: boolean;
}): boolean {
  return m.has_recording === true && m.is_owner === true;
}

export function defaultScheduleDateTime(): { date: string; time: string } {
  const d = new Date(Date.now() + 30 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}
