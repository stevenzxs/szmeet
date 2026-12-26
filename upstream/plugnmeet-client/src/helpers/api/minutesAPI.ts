import { store } from '../../store';
import { getAccessToken, getConfigValue } from '../utils';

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

async function request<T extends StatusResponse>(path: string, init: RequestInit = {}): Promise<T> {
  const baseURL = getConfigValue<string>(
    'serverUrl',
    'http://localhost:8080',
    'PLUG_N_MEET_SERVER_URL',
  )!;
  const token = store.getState().session.token || getAccessToken();
  if (!token) throw new Error('Missing room token');

  const timeout = AbortSignal.timeout(8000);
  const response = await fetch(`${baseURL.replace(/\/+$/, '')}/api/insights/minutes/${path}`, {
    ...init,
    headers: { ...init.headers, Authorization: token },
    signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
  });
  if (response.status !== 200) throw new Error('Minutes request failed');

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
