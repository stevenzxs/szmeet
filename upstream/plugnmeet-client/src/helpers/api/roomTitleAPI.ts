import { store } from '../../store';
import { getAccessToken, getConfigValue } from '../utils';

export class RoomTitleUpdateError extends Error {
  constructor(
    public readonly status: number,
    public readonly code?: string,
    serverMessage?: string,
  ) {
    super(serverMessage || `Room title update failed (${status})`);
    this.name = 'RoomTitleUpdateError';
  }
}

export interface UpdateRoomTitleResponse {
  roomId: string;
  title: string;
}

export async function updateRoomTitle(
  title: string,
  signal?: AbortSignal,
): Promise<UpdateRoomTitleResponse> {
  const baseURL = getConfigValue<string>(
    'serverUrl',
    'http://localhost:8080',
    'PLUG_N_MEET_SERVER_URL',
  )!;
  const token = store.getState().session.token || getAccessToken();
  if (!token) throw new RoomTitleUpdateError(401, 'missing_token', 'Missing room token');

  const timeout = AbortSignal.timeout(10_000);
  const response = await fetch(`${baseURL.replace(/\/+$/, '')}/api/room/updateTitle`, {
    method: 'POST',
    headers: { Authorization: token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });

  let payload: {
    status?: unknown;
    room_id?: unknown;
    title?: unknown;
    code?: unknown;
    msg?: unknown;
  } | null = null;
  try {
    payload = await response.json();
  } catch {
    // Error status with an empty/non-JSON body still maps by HTTP status.
  }

  if (!response.ok) {
    throw new RoomTitleUpdateError(
      response.status,
      typeof payload?.code === 'string' ? payload.code : undefined,
      typeof payload?.msg === 'string' ? payload.msg : undefined,
    );
  }

  const newTitle = typeof payload?.title === 'string' ? payload.title.trim() : '';
  if (payload?.status !== true || !newTitle) {
    throw new Error('Invalid room title response');
  }
  return {
    roomId:
      payload.room_id === undefined || payload.room_id === null ? '' : String(payload.room_id),
    title: newTitle,
  };
}
