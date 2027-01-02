export const INITIAL_FLAG_QUERY_PARAM = 'meeting_notes_enabled';
const INITIAL_FLAG_STORAGE_PREFIX = 'pnm.meetingNotesEnabled.';

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The room metadata contract stores booleans in protobuf `map<string,string>`
 * (`extraData.meetingNotesEnabled = "true" | "false"`), so accepts both
 * booleans and numeric/string boolean representations.
 */
export function normalizeMeetingNotesFlag(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
    return undefined;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return undefined;
}

let responseFlag: boolean | undefined;

function getSessionStorage(): Storage | undefined {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : undefined;
  } catch {
    return undefined;
  }
}

function readCurrentAccessToken(): string | undefined {
  try {
    if (typeof window === 'undefined') return undefined;
    return new URLSearchParams(window.location.search).get('access_token') ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Captures the top-level `meetingNotesEnabled` field returned by
 * `/api/v1/meetings/quick`, `/api/v1/meetings/join` and
 * `/api/v1/meetings/:roomId/invite-info`.
 */
export function captureMeetingNotesEnabledFromResponse(
  response: unknown,
  token?: string,
): boolean | undefined {
  const flag = isRecord(response)
    ? normalizeMeetingNotesFlag(response.meetingNotesEnabled)
    : undefined;
  if (typeof flag !== 'boolean') return undefined;
  responseFlag = flag;
  if (token) {
    try {
      getSessionStorage()?.setItem(INITIAL_FLAG_STORAGE_PREFIX + token, String(flag));
    } catch {
      // Storage unavailable; the in-memory response flag still applies.
    }
  }
  return flag;
}

/** Portal helper: remember the join/quick response before navigating to the room. */
export function rememberMeetingNotesEnabledForToken(
  token: string | undefined,
  flag: unknown,
): boolean | undefined {
  const normalized = normalizeMeetingNotesFlag(flag);
  if (typeof normalized !== 'boolean') return undefined;
  responseFlag = normalized;
  if (token) {
    try {
      getSessionStorage()?.setItem(INITIAL_FLAG_STORAGE_PREFIX + token, String(normalized));
    } catch {
      // Storage unavailable; the in-memory response flag still applies.
    }
  }
  return normalized;
}

/** Initial flag from the entry URL or the last join/quick/invite-info response. */
export function readInitialMeetingNotesFlag(): boolean | undefined {
  try {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const queryFlag = normalizeMeetingNotesFlag(params.get(INITIAL_FLAG_QUERY_PARAM));
      if (typeof queryFlag === 'boolean') return queryFlag;
      const token = readCurrentAccessToken();
      if (token) {
        const stored = normalizeMeetingNotesFlag(
          getSessionStorage()?.getItem(INITIAL_FLAG_STORAGE_PREFIX + token),
        );
        if (typeof stored === 'boolean') return stored;
      }
    }
  } catch {
    // Ignore URL/storage access failures and fall through to memory.
  }
  return responseFlag;
}

/** Clears pending entry-response hints (used when a new entry starts). */
export function clearMeetingNotesResponseHints(): void {
  responseFlag = undefined;
  try {
    if (typeof window === 'undefined') return;
    const storage = getSessionStorage();
    if (!storage) return;
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(INITIAL_FLAG_STORAGE_PREFIX)) keysToRemove.push(key);
    }
    keysToRemove.forEach((key) => storage.removeItem(key));
  } catch {
    // Ignore storage access failures.
  }
}
