const MAX_RETRY_AFTER_SECONDS = 3600;

function normalizeSeconds(value: unknown): number | undefined {
  const numeric =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\s*\d+(?:\.\d+)?\s*$/.test(value)
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(numeric) || numeric <= 0) return undefined;
  return Math.min(Math.ceil(numeric), MAX_RETRY_AFTER_SECONDS);
}

/**
 * Parses a Retry-After value: either delay-seconds or an HTTP-date.
 */
export function parseRetryAfterSeconds(
  value: string | null | undefined,
  nowMs: number = Date.now(),
): number | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;

  const seconds = normalizeSeconds(trimmed);
  if (seconds !== undefined) return seconds;

  const timestamp = Date.parse(trimmed);
  if (Number.isNaN(timestamp)) return undefined;
  const delta = Math.ceil((timestamp - nowMs) / 1000);
  if (!Number.isFinite(delta) || delta <= 0) return undefined;
  return Math.min(delta, MAX_RETRY_AFTER_SECONDS);
}

const BODY_SECONDS_KEYS = [
  'retry_after_seconds',
  'retryAfterSeconds',
  'retry_after',
  'retryAfter',
  'wait_seconds',
  'waitSeconds',
  'cooldown_seconds',
  'cooldownSeconds',
  'cooldown',
];

const NESTED_KEYS = ['data', 'error', 'details', 'detail', 'meta', 'msg', 'message'];

/**
 * Extracts a wait duration (in seconds) from a response body, supporting both
 * numeric fields and short human-readable hints such as "60 seconds" / "60 秒".
 */
export function extractRetryAfterSecondsFromBody(body: unknown): number | undefined {
  if (body === null || body === undefined) return undefined;

  if (typeof body === 'string') {
    const match = body.match(/(\d+)\s*(?:seconds?|secs?|s\b|秒)/i);
    return match ? normalizeSeconds(match[1]) : undefined;
  }

  if (typeof body !== 'object') return undefined;

  if (Array.isArray(body)) {
    for (const item of body) {
      const seconds = extractRetryAfterSecondsFromBody(item);
      if (seconds !== undefined) return seconds;
    }
    return undefined;
  }

  const record = body as Record<string, unknown>;
  for (const key of BODY_SECONDS_KEYS) {
    const seconds = normalizeSeconds(record[key]);
    if (seconds !== undefined) return seconds;
  }
  for (const key of NESTED_KEYS) {
    const nested = record[key];
    if (nested === undefined) continue;
    const seconds = extractRetryAfterSecondsFromBody(nested);
    if (seconds !== undefined) return seconds;
  }
  return undefined;
}
