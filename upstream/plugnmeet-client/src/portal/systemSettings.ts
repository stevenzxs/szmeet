import { ApiError, apiRequest } from './api';
import type { PortalTheme } from './theme';

const route = '/api/v1/admin/system-settings';

export type Provider = 'bailian' | 'management-platform' | 'off';
export type Encryption = 'NONE' | 'STARTTLS' | 'SSL/TLS';

export interface SmtpSettings {
  server: string;
  port: number;
  encryption: Encryption;
  username: string;
  fromAddress: string;
  fromName: string;
  passwordConfigured: boolean;
  passwordNeedsReentry?: boolean;
}

interface BailianFields {
  workspaceId: string;
  asrAppKey: string;
  summaryEndpoint: string;
  llmModelId: string;
}

interface ManagementFields {
  platformUrl: string;
  summaryUrl: string;
  minutesUrl: string;
}

export interface MeetingNotes {
  enabled: boolean;
  provider: Provider;
  prompt: string;
  configs: {
    bailian: BailianFields & {
      asrApiKeyConfigured: boolean;
      llmApiKeyConfigured: boolean;
      asrApiKeyNeedsReentry?: boolean;
      llmApiKeyNeedsReentry?: boolean;
    };
    'management-platform': ManagementFields & {
      apiKeyConfigured?: boolean;
      apiKeyNeedsReentry?: boolean;
    };
  };
}

type NotesUpdate =
  | { enabled: boolean }
  | { prompt: string }
  | { provider: Provider; enabled?: boolean }
  | {
      configProvider: 'bailian';
      config: Partial<BailianFields & { asrApiKey: string | null; llmApiKey: string | null }>;
    }
  | {
      configProvider: 'management-platform';
      config: Partial<ManagementFields & { apiKey: string | null }>;
    };

export type SmtpUpdate = Omit<SmtpSettings, 'passwordConfigured'> & { password?: string };

interface SystemSettings {
  theme: PortalTheme;
  smtp?: SmtpSettings;
  meetingNotes?: MeetingNotes;
}

export function getSystemSettings(): Promise<SystemSettings> {
  return apiRequest<SystemSettings>(route, { auth: true });
}

async function mutate<T extends { success: boolean }>(
  path: string,
  method: 'PUT' | 'POST',
  body: unknown,
) {
  const result = await apiRequest<T>(`${route}/${path}`, { method, body, auth: true });
  if (result.success !== true) throw new Error('服务器未确认操作成功，请重试。');
  return result;
}

export function updateTheme(theme: PortalTheme) {
  return mutate<{ success: boolean; theme: PortalTheme }>('theme', 'PUT', { theme });
}

export function updateSmtp(config: SmtpUpdate) {
  return mutate<{ success: boolean; passwordConfigured: boolean; passwordNeedsReentry?: boolean }>(
    'smtp',
    'PUT',
    config,
  );
}

export function updateMeetingNotes(update: NotesUpdate) {
  return mutate<{ success: boolean; meetingNotes?: MeetingNotes }>('meeting-notes', 'PUT', update);
}

export function sendSmtpTest(toEmail: string) {
  return mutate<{ success: boolean }>('smtp/test', 'POST', { toEmail });
}

export function createSettingsWriteQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(write: () => Promise<T>): Promise<T> => {
    const result = tail.then(write);
    tail = result.catch(() => undefined);
    return result;
  };
}

const errorMessages: Record<string, string> = {
  INVALID_SMTP_CONFIG: 'SMTP 配置无效，请检查服务器、端口和发件人配置。',
  SMTP_CONNECTION_FAILED: '无法连接 SMTP 服务器，请检查地址、端口和加密方式。',
  SMTP_NOT_CONFIGURED: '请先成功保存有效的 SMTP 配置。',
  EMAIL_SEND_FAILED: 'SMTP 服务器未能发送测试邮件，请检查配置。',
  CREDENTIALS_NEED_REENTRY: '已保存的凭证无法用当前服务器密钥解密，请重新录入并保存。',
  INVALID_NOTES_CONFIG: '会议纪要配置无效，请检查输入和方案必填字段。',
  PROVIDER_VALIDATION_FAILED: '目标方案验证失败，当前方案未切换。',
};

export function settingsError(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.code && errorMessages[error.code]) return errorMessages[error.code];
    if (error.status === 429) return '操作过于频繁，请稍后重试。';
  }
  return fallback;
}
