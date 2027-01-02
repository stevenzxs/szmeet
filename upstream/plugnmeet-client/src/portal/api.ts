import { buildLoginHash } from './route';
import { extractRetryAfterSecondsFromBody, parseRetryAfterSeconds } from './retryAfter';
import type { AdminMenuDto } from './adminMenus';

export interface PortalUser {
  id: number;
  username: string;
  email: string;
  chineseName?: string;
  role: string;
  status?: 'active' | 'disabled';
  created_at?: string;
}

export interface AuthMeResponse {
  user: PortalUser;
  menus?: AdminMenuDto[];
  permissions?: string[];
}

export interface AuthResponse {
  status: boolean;
  msg?: string;
  token: string;
  user: PortalUser;
}

export interface BootstrapStatusResponse {
  status: boolean;
  needs_admin_setup: boolean;
}

export class ApiError extends Error {
  status: number;
  constructor(
    status: number,
    message: string,
    public readonly code?: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.status = status;
  }
}

const SESSION_KEY = 'pnm_session';

export function getSessionToken(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_KEY) ?? window.localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function setSessionToken(token: string, remember = true): void {
  try {
    if (remember) {
      window.localStorage.setItem(SESSION_KEY, token);
      window.sessionStorage.removeItem(SESSION_KEY);
    } else {
      window.sessionStorage.setItem(SESSION_KEY, token);
      window.localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Storage may be unavailable (private mode); in-memory navigation still works for this load.
  }
}

export function clearSessionToken(): void {
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors during logout.
  }
}

function serverBase(): string {
  const cfg = (window as unknown as { plugNmeetConfig?: { serverUrl?: string } }).plugNmeetConfig;
  return (cfg?.serverUrl || window.location.origin).replace(/\/$/, '');
}

export async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean; signal?: AbortSignal } = {},
): Promise<T> {
  const { method = 'GET', body, auth = false, signal } = options;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const token = getSessionToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${serverBase()}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as T & {
    msg?: string;
    error?: string;
    code?: string;
  };
  if (res.status === 401 && auth) {
    clearSessionToken();
    if (!window.location.hash.startsWith('#/login')) {
      window.location.hash = buildLoginHash(window.location.hash);
    }
  }
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data?.msg || `request failed (${res.status})`,
      data?.code ?? data?.error,
      parseRetryAfterSeconds(res.headers?.get('Retry-After')) ??
        extractRetryAfterSecondsFromBody(data),
    );
  }
  return data;
}

export function getBootstrapStatus(): Promise<BootstrapStatusResponse> {
  return apiRequest<BootstrapStatusResponse>('/api/v1/auth/bootstrap-status');
}

export function registerFirstAdmin(input: {
  username: string;
  password: string;
  email: string;
}): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/v1/auth/register-admin', {
    method: 'POST',
    body: input,
  });
}
