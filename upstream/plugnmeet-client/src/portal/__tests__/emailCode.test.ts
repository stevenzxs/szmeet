import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiRequest } from '../api';
import { classifyEmailCodeFailure } from '../emailCode';
import { extractRetryAfterSecondsFromBody, parseRetryAfterSeconds } from '../retryAfter';

const INTERNAL_ENGLISH =
  /please wait before requesting another code|too many requests, please try again later|failed to send verification code/i;

describe('retry-after parsing', () => {
  it('parses delay-seconds and HTTP-date header values', () => {
    expect(parseRetryAfterSeconds('42')).toBe(42);
    expect(parseRetryAfterSeconds(' 7 ')).toBe(7);
    expect(parseRetryAfterSeconds('0')).toBeUndefined();
    expect(parseRetryAfterSeconds('-5')).toBeUndefined();
    expect(parseRetryAfterSeconds('not-a-date')).toBeUndefined();
    expect(parseRetryAfterSeconds(null)).toBeUndefined();

    const now = Date.parse('2026-12-31T00:00:00Z');
    expect(parseRetryAfterSeconds('Thu, 31 Dec 2026 00:00:45 GMT', now)).toBe(45);
    expect(parseRetryAfterSeconds('Thu, 31 Dec 2026 00:00:00 GMT', now)).toBeUndefined();
  });

  it('extracts wait seconds from response body fields and text', () => {
    expect(extractRetryAfterSecondsFromBody({ retry_after: 30 })).toBe(30);
    expect(extractRetryAfterSecondsFromBody({ retry_after_seconds: '45' })).toBe(45);
    expect(extractRetryAfterSecondsFromBody({ data: { wait_seconds: 12 } })).toBe(12);
    expect(extractRetryAfterSecondsFromBody({ msg: 'please wait 25 seconds' })).toBe(25);
    expect(extractRetryAfterSecondsFromBody({ msg: '请 18 秒后重试' })).toBe(18);
    expect(
      extractRetryAfterSecondsFromBody({ msg: 'please wait before requesting another code' }),
    ).toBeUndefined();
    expect(extractRetryAfterSecondsFromBody(null)).toBeUndefined();
  });
});

describe('email-code error classification', () => {
  it('maps cooldown 429 to Chinese copy with the parsed cooldown seconds', () => {
    const failure = classifyEmailCodeFailure(
      new ApiError(429, 'please wait before requesting another code', undefined, 42),
    );
    expect(failure.kind).toBe('rate-limit');
    expect(failure.cooldownSeconds).toBe(42);
    expect(failure.message).toContain('42 秒');
    expect(failure.message).toMatch(/[\u4e00-\u9fff]/);
    expect(INTERNAL_ENGLISH.test(failure.message)).toBe(false);
  });

  it('maps rate-limit 429 to a Chinese prompt with a 60s default cooldown', () => {
    const failure = classifyEmailCodeFailure(
      new ApiError(429, 'too many requests, please try again later'),
    );
    expect(failure.kind).toBe('rate-limit');
    expect(failure.cooldownSeconds).toBe(60);
    expect(failure.message).toContain('60 秒');
    expect(failure.message).toMatch(/[\u4e00-\u9fff]/);
    expect(INTERNAL_ENGLISH.test(failure.message)).toBe(false);
  });

  it('maps 500 and network failures to Chinese retry prompts without locking the button', () => {
    const server = classifyEmailCodeFailure(new ApiError(500, 'failed to send verification code'));
    expect(server).toEqual({
      kind: 'failure',
      message: '验证码发送失败，请稍后重试',
      cooldownSeconds: 0,
    });
    expect(INTERNAL_ENGLISH.test(server.message)).toBe(false);

    const network = classifyEmailCodeFailure(new TypeError('Failed to fetch'));
    expect(network.kind).toBe('failure');
    expect(network.cooldownSeconds).toBe(0);
    expect(network.message).toContain('网络');
    expect(network.message).toContain('重试');
    expect(network.message).toMatch(/[\u4e00-\u9fff]/);
  });
});

describe('apiRequest retry-after extraction', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      location: { origin: 'http://localhost:8080', hash: '#/register' },
      sessionStorage: {
        getItem: () => null,
        setItem: () => undefined,
        removeItem: () => undefined,
      },
      localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the Retry-After header on a 429 response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ status: false, msg: 'too many requests' }), {
            status: 429,
            headers: { 'Content-Type': 'application/json', 'Retry-After': '37' },
          }),
      ),
    );

    const error = await apiRequest('/api/v1/auth/email-code', {
      method: 'POST',
      body: { email: 'qa@example.invalid' },
    }).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.status).toBe(429);
    expect(apiError.retryAfterSeconds).toBe(37);
    expect(apiError.message).toBe('too many requests');
  });

  it('falls back to wait seconds in the response body when no header is present', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              status: false,
              msg: 'please wait before requesting another code',
              retry_after: 18,
            }),
            { status: 429, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );

    const error = await apiRequest('/api/v1/auth/email-code', {
      method: 'POST',
      body: { email: 'qa@example.invalid' },
    }).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).retryAfterSeconds).toBe(18);
  });
});
