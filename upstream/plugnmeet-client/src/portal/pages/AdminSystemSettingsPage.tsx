import { useCallback, useEffect, useState } from 'react';
import { Moon, Palette, Sun } from '@ricons/tabler';
import { Button } from '../../components/ui/button';
import { Card, CardContent } from '../../components/ui/card';
import { cn } from '../../lib/utils';
import MeetingNotesSettings from '../components/MeetingNotesSettings';
import SmtpSettingsCard, { DEFAULT_SMTP_FROM_NAME } from '../components/SmtpSettingsCard';
import { SettingsHeading, settingsDanger, settingsMuted } from '../components/SettingsField';
import {
  createSettingsWriteQueue,
  getSystemSettings,
  settingsError,
  updateMeetingNotes,
  updateSmtp,
  updateTheme,
  type MeetingNotes,
  type SmtpSettings,
  type SmtpUpdate,
} from '../systemSettings';
import { useAdminPermissions } from '../adminSession';
import { usePortalTheme, type PortalTheme } from '../theme';

const writeQueue = createSettingsWriteQueue();

const defaultSmtp: SmtpSettings = {
  server: 'smtp.126.com',
  port: 465,
  encryption: 'SSL/TLS',
  username: '',
  fromAddress: '',
  fromName: DEFAULT_SMTP_FROM_NAME,
  passwordConfigured: false,
  passwordNeedsReentry: false,
};

export default function AdminSystemSettingsPage() {
  const { can } = useAdminPermissions();
  const editable = can('settings:update');
  const readable = editable || can('settings:read');
  const readOnly = !editable;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // 主题单一状态源（UI-20261224-05）：与左下 ThemeToggle 共用全局 store，双向即时同步。
  const [theme, setPortalTheme] = usePortalTheme();
  const [smtp, setSmtp] = useState<SmtpSettings>(defaultSmtp);
  const [notes, setNotes] = useState<MeetingNotes>({
    enabled: false,
    provider: 'bailian',
    prompt: '',
    configs: {
      bailian: {
        asrApiKeyConfigured: false,
        asrApiKeyNeedsReentry: false,
        workspaceId: '',
        asrAppKey: '',
        llmApiKeyConfigured: false,
        llmApiKeyNeedsReentry: false,
        summaryEndpoint: '',
        llmModelId: '',
      },
      'management-platform': {
        apiKeyConfigured: false,
        apiKeyNeedsReentry: false,
        platformUrl: '',
        summaryUrl: '',
        minutesUrl: '',
      },
    },
  });

  useEffect(() => {
    getSystemSettings()
      .then((settings) => {
        // 后端主题为权威初始值：同步进全局 store，保证卡片/左下/<html> 三者一致。
        if (settings.theme === 'light' || settings.theme === 'dark') {
          setPortalTheme(settings.theme);
        }
        const backendSmtp = settings.smtp;
        setSmtp({
          server: backendSmtp?.server || defaultSmtp.server,
          port: backendSmtp?.port || defaultSmtp.port,
          encryption: backendSmtp?.encryption || defaultSmtp.encryption,
          username: backendSmtp?.username || defaultSmtp.username,
          fromAddress: backendSmtp?.fromAddress || defaultSmtp.fromAddress,
          fromName: backendSmtp?.fromName?.trim() || defaultSmtp.fromName,
          passwordConfigured: backendSmtp?.passwordConfigured ?? false,
          passwordNeedsReentry: backendSmtp?.passwordNeedsReentry ?? false,
        });
        const backendNotes = settings.meetingNotes;
        setNotes({
          enabled: backendNotes?.enabled ?? false,
          provider: backendNotes?.provider ?? 'bailian',
          prompt: backendNotes?.prompt ?? '',
          configs: {
            bailian: {
              asrApiKeyConfigured: backendNotes?.configs?.bailian?.asrApiKeyConfigured ?? false,
              asrApiKeyNeedsReentry: backendNotes?.configs?.bailian?.asrApiKeyNeedsReentry ?? false,
              workspaceId: backendNotes?.configs?.bailian?.workspaceId ?? '',
              asrAppKey: backendNotes?.configs?.bailian?.asrAppKey ?? '',
              llmApiKeyConfigured: backendNotes?.configs?.bailian?.llmApiKeyConfigured ?? false,
              llmApiKeyNeedsReentry: backendNotes?.configs?.bailian?.llmApiKeyNeedsReentry ?? false,
              summaryEndpoint: backendNotes?.configs?.bailian?.summaryEndpoint ?? '',
              llmModelId: backendNotes?.configs?.bailian?.llmModelId ?? '',
            },
            'management-platform': {
              apiKeyConfigured:
                backendNotes?.configs?.['management-platform']?.apiKeyConfigured ?? false,
              apiKeyNeedsReentry:
                backendNotes?.configs?.['management-platform']?.apiKeyNeedsReentry ?? false,
              platformUrl: backendNotes?.configs?.['management-platform']?.platformUrl ?? '',
              summaryUrl: backendNotes?.configs?.['management-platform']?.summaryUrl ?? '',
              minutesUrl: backendNotes?.configs?.['management-platform']?.minutesUrl ?? '',
            },
          },
        });
      })
      .catch((cause) => {
        setError(settingsError(cause, '加载系统设置失败，请刷新重试。'));
      })
      .finally(() => {
        setLoading(false);
      });
    // setPortalTheme 为 useCallback 稳定引用，此处仅随挂载执行一次。
  }, [setPortalTheme]);

  const saveTheme = useCallback(
    async (selected: PortalTheme) => {
      if (!editable) return;
      const result = await writeQueue(() => updateTheme(selected));
      // setPortalTheme 内部更新 <html> class + localStorage 并派发 portal-theme-change，
      // 左下 ThemeToggle 与其他订阅者同步刷新。
      setPortalTheme(result.theme);
    },
    [setPortalTheme, editable],
  );

  const saveSmtp = useCallback(
    async (patch: Partial<SmtpUpdate>) => {
      if (!editable) return;
      const merged = { ...smtp, ...patch };
      const result = await writeQueue(() => updateSmtp(merged));
      setSmtp((previous) => ({
        ...previous,
        ...patch,
        passwordConfigured: result.passwordConfigured,
        passwordNeedsReentry:
          result.passwordNeedsReentry ??
          (patch.password ? false : (previous.passwordNeedsReentry ?? false)),
      }));
    },
    [smtp, editable],
  );

  const saveNotes = useCallback(async (update: Parameters<typeof updateMeetingNotes>[0]) => {
    if (!editable) return;
    const result = await writeQueue(() => updateMeetingNotes(update));
    if (result.meetingNotes) {
      // Merge backend response with current state AND the update we just sent
      setNotes((previous) => {
        const merged = {
          enabled: result.meetingNotes?.enabled ?? previous.enabled,
          provider: result.meetingNotes?.provider ?? previous.provider,
          prompt: result.meetingNotes?.prompt ?? previous.prompt,
          configs: {
            bailian: {
              asrApiKeyConfigured:
                result.meetingNotes?.configs?.bailian?.asrApiKeyConfigured ??
                previous.configs.bailian.asrApiKeyConfigured,
              asrApiKeyNeedsReentry:
                result.meetingNotes?.configs?.bailian?.asrApiKeyNeedsReentry ??
                previous.configs.bailian.asrApiKeyNeedsReentry ??
                false,
              workspaceId:
                result.meetingNotes?.configs?.bailian?.workspaceId ??
                previous.configs.bailian.workspaceId,
              asrAppKey:
                result.meetingNotes?.configs?.bailian?.asrAppKey ??
                previous.configs.bailian.asrAppKey,
              llmApiKeyConfigured:
                result.meetingNotes?.configs?.bailian?.llmApiKeyConfigured ??
                previous.configs.bailian.llmApiKeyConfigured,
              llmApiKeyNeedsReentry:
                result.meetingNotes?.configs?.bailian?.llmApiKeyNeedsReentry ??
                previous.configs.bailian.llmApiKeyNeedsReentry ??
                false,
              summaryEndpoint:
                result.meetingNotes?.configs?.bailian?.summaryEndpoint ??
                previous.configs.bailian.summaryEndpoint,
              llmModelId:
                result.meetingNotes?.configs?.bailian?.llmModelId ??
                previous.configs.bailian.llmModelId,
            },
            'management-platform': {
              apiKeyConfigured:
                result.meetingNotes?.configs?.['management-platform']?.apiKeyConfigured ??
                previous.configs['management-platform'].apiKeyConfigured ??
                false,
              apiKeyNeedsReentry:
                result.meetingNotes?.configs?.['management-platform']?.apiKeyNeedsReentry ??
                previous.configs['management-platform'].apiKeyNeedsReentry ??
                false,
              platformUrl:
                result.meetingNotes?.configs?.['management-platform']?.platformUrl ??
                previous.configs['management-platform'].platformUrl,
              summaryUrl:
                result.meetingNotes?.configs?.['management-platform']?.summaryUrl ??
                previous.configs['management-platform'].summaryUrl,
              minutesUrl:
                result.meetingNotes?.configs?.['management-platform']?.minutesUrl ??
                previous.configs['management-platform'].minutesUrl,
            },
          },
        };

        // Apply the update we just sent to ensure the saved field always gets its value
        if ('configProvider' in update && 'config' in update) {
          if (update.configProvider === 'bailian') {
            merged.configs.bailian = {
              ...merged.configs.bailian,
              ...update.config,
            };
          } else {
            merged.configs['management-platform'] = {
              ...merged.configs['management-platform'],
              ...update.config,
            };
          }
        }
        if ('provider' in update && update.provider) merged.provider = update.provider;
        if ('enabled' in update && typeof update.enabled === 'boolean') {
          merged.enabled = update.enabled;
        }

        return merged;
      });
    } else
      setNotes((previous) => ({
        ...previous,
        ...('enabled' in update && typeof update.enabled === 'boolean' ? { enabled: update.enabled } : {}),
        ...('prompt' in update ? { prompt: update.prompt } : {}),
        ...('provider' in update && update.provider ? { provider: update.provider } : {}),
      }));
  }, [editable]);

  if (!readable)
    return (
      <div className="flex items-center justify-center py-12">
        <p className={settingsDanger}>当前角色无权查看系统设置。</p>
      </div>
    );

  if (loading)
    return (
      <div className="flex items-center justify-center py-12">
        <p className={settingsMuted}>加载系统设置...</p>
      </div>
    );
  if (error)
    return (
      <div className="flex items-center justify-center py-12">
        <p className={settingsDanger}>{error}</p>
      </div>
    );

  return (
    <div className="space-y-3 text-left">
      {readOnly && (
        <div
          role="note"
          className="rounded-lg border border-suite-border bg-suite-surface px-4 py-2.5 text-xs text-suite-muted dark:border-suite-border-dark dark:bg-suite-surface-dark dark:text-suite-muted-dark"
        >
          当前角色仅可查看系统设置
        </div>
      )}
      <Card className="text-left">
        <SettingsHeading
          icon={<Palette width={17} height={17} />}
          title="外观主题"
          description="选择管理后台默认显示主题"
        />
        <CardContent className="space-y-2 text-left">
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {(['light', 'dark'] as const).map((value) => {
              const active = theme === value;
              const Icon = value === 'light' ? Sun : Moon;
              const label = value === 'light' ? '浅色主题' : '深色主题';
              return (
                <Button
                  key={value}
                  variant="outline"
                  disabled={readOnly}
                  onClick={() => void saveTheme(value)}
                  className={cn(
                    'h-11 justify-start gap-3 text-xs cursor-pointer transition-all',
                    active &&
                      'border-suite-primary bg-suite-primary-soft text-suite-primary dark:border-suite-primary-dark dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark',
                    !active &&
                      'hover:border-suite-primary/50 dark:hover:border-suite-primary-dark/50',
                  )}
                >
                  <Icon width={16} height={16} aria-hidden="true" />
                  {label}
                  {active && (
                    <svg
                      width="17"
                      height="17"
                      viewBox="0 0 17 17"
                      fill="none"
                      className="ml-auto"
                      aria-label="当前主题"
                    >
                      <circle cx="8.5" cy="8.5" r="7.5" stroke="currentColor" strokeWidth="1.5" />
                      <path
                        d="M6 8.5L8 10.5L11 6.5"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </Button>
              );
            })}
          </div>
        </CardContent>
      </Card>
      <SmtpSettingsCard smtp={smtp} save={saveSmtp} readOnly={readOnly} />
      <MeetingNotesSettings notes={notes} save={saveNotes} readOnly={readOnly} />
    </div>
  );
}
