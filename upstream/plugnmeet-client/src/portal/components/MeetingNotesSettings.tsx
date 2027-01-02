import { useCallback, useRef, useState } from 'react';
import { AlertCircle, Check, Circle, CircleDot, FileText, Loader } from '@ricons/tabler';
import { Badge } from '../../components/ui/badge';
import { Card, CardContent } from '../../components/ui/card';
import { cn } from '../../lib/utils';
import { SettingsField, SettingsHeading, settingsDanger, settingsMuted } from './SettingsField';
import {
  settingsError,
  updateMeetingNotes,
  type MeetingNotes,
  type Provider,
} from '../systemSettings';

const PROVIDERS: Provider[] = ['bailian', 'management-platform', 'off'];
const labels = {
  bailian: '阿里百炼',
  'management-platform': '会管服务',
  off: '关闭会议纪要服务',
} as const;
const OFF_DESCRIPTION = '会议室不再提供会议纪要与会中总结，已保存的配置会保留。';
// 字段元数据：[字段名, 标签, 输入类型, 占位提示]
const bailianFields = [
  ['asrApiKey', 'ASR API Key', 'password', ''],
  ['workspaceId', '北京 Workspace ID', 'text', '未配置，输入后自动保存'],
  ['asrAppKey', 'ASR 模型', 'text', '如 qwen-audio-asr 模型名'],
  ['llmApiKey', '总结 API Key', 'password', ''],
  ['summaryEndpoint', '总结 Endpoint', 'url', 'https://.../chat/completions'],
  ['llmModelId', '总结模型', 'text', '如 qwen-plus'],
] as const;
const managementFields = [
  ['platformUrl', 'ASR WebSocket URL', 'url', 'wss://...'],
  ['summaryUrl', '会议总结 URL', 'url', 'https://...'],
  ['minutesUrl', '会议纪要 URL', 'url', 'https://...'],
  ['apiKey', 'API Key', 'password', ''],
] as const;

type SaveStatus = 'saved' | 'saving' | 'error';

function SaveStatusChip({ status }: { status: SaveStatus }) {
  if (status === 'saving') {
    return (
      <span
        role="status"
        className="flex items-center gap-1 text-xs text-suite-muted dark:text-suite-muted-dark"
      >
        <Loader width={12} height={12} aria-hidden="true" className="animate-spin" />
        保存中…
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span
        role="status"
        className="flex items-center gap-1 text-xs text-suite-danger dark:text-suite-danger-dark"
      >
        <AlertCircle width={12} height={12} aria-hidden="true" />
        保存失败
      </span>
    );
  }
  return (
    <span
      role="status"
      className="flex items-center gap-1 text-xs text-green-700 dark:text-green-400"
    >
      <Check width={12} height={12} aria-hidden="true" />
      已保存
    </span>
  );
}

export default function MeetingNotesSettings({
  notes,
  save,
  readOnly = false,
}: {
  notes: MeetingNotes;
  save: (patch: Parameters<typeof updateMeetingNotes>[0]) => Promise<void>;
  readOnly?: boolean;
}) {
  const [switchError, setSwitchError] = useState('');
  const [switching, setSwitching] = useState(false);
  const switchingRef = useRef(false);
  // 每个方案卡片右上角的状态 chip：已保存 / 保存中… / 保存失败。
  const [saveStatus, setSaveStatus] = useState<Record<Provider, SaveStatus>>({
    bailian: 'saved',
    'management-platform': 'saved',
    off: 'saved',
  });
  // 每个字段把「立即保存当前草稿」注册进来，切换方案前统一 flush，避免丢失未保存输入。
  const flushRegistry = useRef<Record<string, () => Promise<boolean>>>({});
  const registerFlush = useCallback((id: string, flush: () => Promise<boolean>) => {
    flushRegistry.current[id] = flush;
  }, []);

  const saveField = useCallback(
    async (provider: Provider, patch: Parameters<typeof updateMeetingNotes>[0]) => {
      if (readOnly) return;
      setSaveStatus((previous) => ({ ...previous, [provider]: 'saving' }));
      try {
        await save(patch);
        setSaveStatus((previous) => ({ ...previous, [provider]: 'saved' }));
      } catch (cause) {
        setSaveStatus((previous) => ({ ...previous, [provider]: 'error' }));
        throw cause;
      }
    },
    [save, readOnly],
  );

  async function switchProvider(target: Provider) {
    if (readOnly || target === notes.provider || switchingRef.current) return;
    switchingRef.current = true;
    setSwitching(true);
    setSwitchError('');
    try {
      // 先顺序 flush 所有字段草稿到原方案，再保存切换；writeQueue 保证先后顺序。
      // 任一字段草稿保存失败则中止切换，停留原方案（不发送 provider 请求）。
      for (const flush of Object.values(flushRegistry.current)) {
        const ok = await flush();
        if (!ok) {
          setSwitchError('存在未保存成功的字段，已中止切换，请先修正该字段后重试。');
          return;
        }
      }
      if (target === 'off') {
        await save({ provider: 'off', enabled: false });
      } else {
        await save({ provider: target });
      }
    } catch (cause) {
      setSwitchError(settingsError(cause, '切换方案失败，请重试。'));
    } finally {
      switchingRef.current = false;
      setSwitching(false);
    }
  }

  // 值来自服务端持久化配置；未配置时为空，由用户输入后自动保存
  const bailian = {
    asrApiKeyConfigured: notes.configs.bailian?.asrApiKeyConfigured ?? false,
    asrApiKeyNeedsReentry: notes.configs.bailian?.asrApiKeyNeedsReentry ?? false,
    workspaceId: notes.configs.bailian?.workspaceId ?? '',
    asrAppKey: notes.configs.bailian?.asrAppKey ?? '',
    llmApiKeyConfigured: notes.configs.bailian?.llmApiKeyConfigured ?? false,
    llmApiKeyNeedsReentry: notes.configs.bailian?.llmApiKeyNeedsReentry ?? false,
    summaryEndpoint: notes.configs.bailian?.summaryEndpoint ?? '',
    llmModelId: notes.configs.bailian?.llmModelId ?? '',
  };
  const management = {
    apiKeyConfigured: notes.configs['management-platform']?.apiKeyConfigured ?? false,
    apiKeyNeedsReentry: notes.configs['management-platform']?.apiKeyNeedsReentry ?? false,
    platformUrl: notes.configs['management-platform']?.platformUrl ?? '',
    summaryUrl: notes.configs['management-platform']?.summaryUrl ?? '',
    minutesUrl: notes.configs['management-platform']?.minutesUrl ?? '',
  };
  const hideForms = notes.provider === 'off';
  return (
    <Card className="text-left">
      <SettingsHeading
        icon={<FileText width={14} height={14} />}
        title="会议纪要服务方案"
        description="点击方案名称即时切换；修改字段停止输入后自动保存（失焦/回车立即保存），失败在字段下方提示。"
      />
      <CardContent className="space-y-3 px-3 text-left">
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          {PROVIDERS.map((provider) => {
            const active = notes.provider === provider;
            const Icon = active ? CircleDot : Circle;
            return (
              <section
                key={provider}
                aria-labelledby={`${provider}-heading`}
                className={cn(
                  'min-w-0 space-y-2 rounded-lg border p-2.5 text-left transition-colors',
                  active
                    ? 'border-suite-primary bg-suite-primary-soft dark:border-suite-primary-dark dark:bg-suite-primary-soft-dark'
                    : 'border-suite-border dark:border-suite-border-dark',
                )}
              >
                <div className="flex min-h-[22px] flex-wrap items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => void switchProvider(provider)}
                    disabled={active || switching || readOnly}
                    aria-pressed={active}
                    className={cn(
                      'flex items-center gap-2 text-sm font-bold transition-colors rounded px-2 py-1',
                      active
                        ? 'text-suite-primary dark:text-suite-primary-dark cursor-default'
                        : 'text-suite-text dark:text-suite-text-dark cursor-pointer hover:bg-suite-hover dark:hover:bg-suite-hover-dark hover:text-suite-primary dark:hover:text-suite-primary-dark',
                      readOnly && !active && 'cursor-not-allowed opacity-60',
                    )}
                  >
                    <Icon
                      width={14}
                      height={14}
                      aria-hidden="true"
                      className={
                        active
                          ? 'text-suite-primary dark:text-suite-primary-dark'
                          : 'text-suite-muted dark:text-suite-muted-dark'
                      }
                    />
                    <span id={`${provider}-heading`}>{labels[provider]}</span>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <SaveStatusChip status={readOnly ? 'saved' : saveStatus[provider]} />
                    {active && (
                      <Badge className="bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400">
                        当前方案
                      </Badge>
                    )}
                  </div>
                </div>
                {provider === 'off' ? (
                  <p className="px-2 pb-1 text-xs leading-relaxed text-suite-muted dark:text-suite-muted-dark">
                    {OFF_DESCRIPTION}
                  </p>
                ) : hideForms ? null : provider === 'bailian' ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {bailianFields.map(([key, label, type, placeholder]) => (
                      <SettingsField
                        key={key}
                        id={`bailian-${key}`}
                        label={label}
                        type={type}
                        compact
                        autoSave
                        disabled={readOnly}
                        value={key === 'asrApiKey' || key === 'llmApiKey' ? '' : bailian[key]}
                        configured={
                          key === 'asrApiKey'
                            ? bailian.asrApiKeyConfigured
                            : key === 'llmApiKey'
                              ? bailian.llmApiKeyConfigured
                              : undefined
                        }
                        needsReentry={
                          key === 'asrApiKey'
                            ? bailian.asrApiKeyNeedsReentry
                            : key === 'llmApiKey'
                              ? bailian.llmApiKeyNeedsReentry
                              : undefined
                        }
                        placeholder={placeholder}
                        registerFlush={registerFlush}
                        save={(value) =>
                          saveField('bailian', {
                            configProvider: 'bailian',
                            config: { [key]: value },
                          })
                        }
                      />
                    ))}
                  </div>
                ) : (
                  <div className="grid gap-2">
                    {managementFields.map(([key, label, type, placeholder]) => (
                      <SettingsField
                        key={key}
                        id={`management-${key}`}
                        label={label}
                        type={type}
                        compact
                        autoSave
                        disabled={readOnly}
                        value={key === 'apiKey' ? '' : management[key]}
                        configured={key === 'apiKey' ? management.apiKeyConfigured : undefined}
                        needsReentry={key === 'apiKey' ? management.apiKeyNeedsReentry : undefined}
                        placeholder={placeholder}
                        registerFlush={registerFlush}
                        save={(value) =>
                          saveField('management-platform', {
                            configProvider: 'management-platform',
                            config: { [key]: value },
                          })
                        }
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
        <p
          role={switchError ? 'alert' : 'presentation'}
          className={cn(
            'min-h-[1.25rem] text-left text-xs',
            switchError ? settingsDanger : settingsMuted,
            !switchError && 'invisible',
          )}
        >
          {switchError || '\u00A0'}
        </p>
      </CardContent>
    </Card>
  );
}
