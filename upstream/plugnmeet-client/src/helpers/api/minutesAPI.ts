import { store } from '../../store';
import { getAccessToken, getConfigValue } from '../utils';
import {
  MEETING_NOTES_DISABLED_CODE,
  isMeetingNotesEnabled,
} from '../meetingNotes';
import {
  MEETING_NOTES_DISABLED_MESSAGE,
  showMeetingNotesDisabledToast,
} from '../meetingToast';

export type MinutesSessionAction =
  | 'start'
  | 'stop'
  | 'start_summary'
  | 'stop_summary'
  | 'start_transcription'
  | 'stop_transcription';

export interface MinutesFlags {
  running: boolean;
  transcription_enabled: boolean;
  summarization_enabled: boolean;
}

export interface MinutesSummaryCard {
  id: string;
  seq: number;
  text: string;
  start_time: string;
  end_time: string;
}

type StatusResponse = MinutesFlags & { status: true };
type SessionResponse = StatusResponse & { seq: number; ignored?: boolean };
type CardsResponse = StatusResponse & { cards: MinutesSummaryCard[] };

function fetchMinutes(path: string, init: RequestInit, timeoutMs = 8000) {
  const baseURL = getConfigValue<string>(
    'serverUrl',
    'http://localhost:8080',
    'PLUG_N_MEET_SERVER_URL',
  )!;
  const token = store.getState().session.token || getAccessToken();
  if (!token) throw new Error('Missing room token');

  const timeout = AbortSignal.timeout(timeoutMs);
  return fetch(`${baseURL.replace(/\/+$/, '')}/api/insights/minutes/${path}`, {
    ...init,
    headers: { ...init.headers, Authorization: token },
    signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
  });
}

function isNotesDisabledResponse(status: number, code?: string): boolean {
  return (status === 403 || status === 409) && code === MEETING_NOTES_DISABLED_CODE;
}

async function readErrorPayload(
  response: Response,
): Promise<{ code?: string; msg?: string }> {
  try {
    const payload = await response.json();
    return {
      code: typeof payload?.code === 'string' ? payload.code : undefined,
      msg: typeof payload?.msg === 'string' ? payload.msg : undefined,
    };
  } catch {
    // Error status with an empty/non-JSON body still maps by HTTP status.
    return {};
  }
}

export class MeetingNotesDisabledError extends Error {
  public readonly code = MEETING_NOTES_DISABLED_CODE;
  constructor() {
    super(MEETING_NOTES_DISABLED_MESSAGE);
    this.name = 'MeetingNotesDisabledError';
  }
}

async function request<T extends StatusResponse>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetchMinutes(path, init);
  if (response.status !== 200) {
    const payload = await readErrorPayload(response);
    if (isNotesDisabledResponse(response.status, payload.code)) {
      showMeetingNotesDisabledToast();
      throw new MeetingNotesDisabledError();
    }
    throw new Error('Minutes request failed');
  }

  const result: T = await response.json();
  if (
    result?.status !== true ||
    typeof result.running !== 'boolean' ||
    typeof result.transcription_enabled !== 'boolean' ||
    typeof result.summarization_enabled !== 'boolean'
  ) {
    throw new Error('Invalid minutes response');
  }
  return result;
}

export class MeetingSummaryError extends Error {
  constructor(
    public readonly status: number,
    public readonly code?: string,
    serverMessage?: string,
  ) {
    super(serverMessage || `Meeting summary request failed (${status})`);
  }
}

export async function requestMeetingSummary(signal: AbortSignal) {
  if (!isMeetingNotesEnabled()) {
    showMeetingNotesDisabledToast();
    throw new MeetingSummaryError(403, MEETING_NOTES_DISABLED_CODE, MEETING_NOTES_DISABLED_MESSAGE);
  }
  const response = await fetchMinutes('meeting-summary', { method: 'POST', signal }, 90_000);
  if (response.status !== 200) {
    const payload = await readErrorPayload(response);
    if (isNotesDisabledResponse(response.status, payload.code)) {
      showMeetingNotesDisabledToast();
    }
    throw new MeetingSummaryError(
      response.status,
      payload.code,
      payload.code === MEETING_NOTES_DISABLED_CODE
        ? payload.msg || MEETING_NOTES_DISABLED_MESSAGE
        : payload.msg,
    );
  }
  const result = await response.json();
  const roomId =
    result?.room_id === undefined || result?.room_id === null ? '' : String(result.room_id);
  if (
    result?.status !== true ||
    !roomId ||
    typeof result.filename !== 'string' ||
    !result.filename.trim() ||
    typeof result.content !== 'string' ||
    !result.content.trim()
  ) {
    throw new Error('Invalid meeting summary response');
  }
  return {
    roomId,
    filename: result.filename as string,
    content: result.content as string,
  };
}

export function writeMinutesSession(action: MinutesSessionAction, seq: number) {
  return request<SessionResponse>('session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, seq }),
  });
}

export function readMinutesStatus(signal: AbortSignal) {
  return request<StatusResponse>('status', { signal });
}

export function readMinutesCards(since: number, signal: AbortSignal) {
  return request<CardsResponse>(`summary-cards?since_seq=${since}`, { signal });
}
