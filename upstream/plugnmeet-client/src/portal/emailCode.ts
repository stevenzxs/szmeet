import { ApiError } from './api';

export const EMAIL_CODE_COOLDOWN_SECONDS = 60;
export const DEFAULT_EMAIL_CODE_RATE_LIMIT_SECONDS = 60;

export interface EmailCodeFailure {
  kind: 'rate-limit' | 'failure';
  message: string;
  cooldownSeconds: number;
}

const COOLDOWN_PATTERN = /wait before requesting another code|cooldown|冷却/i;

function normalizeCooldown(seconds: number | undefined): number {
  if (!Number.isFinite(seconds) || (seconds ?? 0) <= 0) {
    return DEFAULT_EMAIL_CODE_RATE_LIMIT_SECONDS;
  }
  return Math.max(1, Math.ceil(seconds as number));
}

function containsOnlyEnglish(message: string): boolean {
  return /[A-Za-z]/.test(message) && !/[\u4e00-\u9fff]/.test(message);
}

/**
 * Maps email-code send failures to user-facing Chinese copy.
 * Rate-limit/cooldown responses also carry the cooldown seconds to start on the button.
 */
export function classifyEmailCodeFailure(error: unknown): EmailCodeFailure {
  if (error instanceof ApiError) {
    if (error.status === 429) {
      const cooldownSeconds = normalizeCooldown(error.retryAfterSeconds);
      const isCooldown = COOLDOWN_PATTERN.test(error.message) || /cooldown/i.test(error.code ?? '');
      return {
        kind: 'rate-limit',
        message: isCooldown
          ? `验证码发送过于频繁，请在 ${cooldownSeconds} 秒后重试`
          : `请求过于频繁，请在 ${cooldownSeconds} 秒后重试`,
        cooldownSeconds,
      };
    }
    if (error.status === 400) {
      return { kind: 'failure', message: '请求无效，请检查邮箱地址后重试', cooldownSeconds: 0 };
    }
    if (error.status >= 500) {
      return { kind: 'failure', message: '验证码发送失败，请稍后重试', cooldownSeconds: 0 };
    }
    return {
      kind: 'failure',
      message:
        error.message && !containsOnlyEnglish(error.message)
          ? error.message
          : '验证码发送失败，请稍后重试',
      cooldownSeconds: 0,
    };
  }
  if (error instanceof TypeError) {
    return { kind: 'failure', message: '网络异常，请检查网络连接后重试', cooldownSeconds: 0 };
  }
  return { kind: 'failure', message: '验证码发送失败，请稍后重试', cooldownSeconds: 0 };
}
