import { Circle, CircleDot, FileText } from '@ricons/tabler';
import { Badge } from '../../components/ui/badge';
import { Card, CardContent } from '../../components/ui/card';
import { cn } from '../../lib/utils';
import { SettingsField, SettingsHeading } from './SettingsField';
import { updateMeetingNotes, type MeetingNotes, type Provider } from '../systemSettings';

const labels = { bailian: '阿里百炼', 'management-platform': '会管服务' } as const;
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
] as const;

export default function MeetingNotesSettings({ notes, save }: {
  notes: MeetingNotes;
  save: (patch: Parameters<typeof updateMeetingNotes>[0]) => Promise<void>;
}) {
  // 值来自服务端持久化配置；未配置时为空，由用户输入后自动保存
  const bailian = {
    asrApiKeyConfigured: notes.configs.bailian?.asrApiKeyConfigured ?? false,
    workspaceId: notes.configs.bailian?.workspaceId ?? '',
    asrAppKey: notes.configs.bailian?.asrAppKey ?? '',
    llmApiKeyConfigured: notes.configs.bailian?.llmApiKeyConfigured ?? false,
    summaryEndpoint: notes.configs.bailian?.summaryEndpoint ?? '',
    llmModelId: notes.configs.bailian?.llmModelId ?? '',
  };
  const management = {
    platformUrl: notes.configs['management-platform']?.platformUrl ?? '',
    summaryUrl: notes.configs['management-platform']?.summaryUrl ?? '',
    minutesUrl: notes.configs['management-platform']?.minutesUrl ?? '',
  };
  return (
    <Card>
      <SettingsHeading icon={<FileText width={14} height={14} />} title="会议纪要服务方案" description="修改字段后自动保存，点击方案名称切换。" />
      <CardContent className="space-y-3 px-3">
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {(['bailian', 'management-platform'] as const).map((provider) => {
            const active = notes.provider === provider;
            const Icon = active ? CircleDot : Circle;
            return (
              <section key={provider} aria-labelledby={`${provider}-heading`} className={cn(
                'min-w-0 space-y-2 rounded-lg border p-2.5',
                active ? 'border-suite-primary dark:border-suite-primary-dark' : 'border-suite-border dark:border-suite-border-dark',
              )}>
                <div className="flex min-h-[22px] flex-wrap items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => !active && void save({ provider })}
                    disabled={active}
                    className={cn(
                      "flex items-center gap-2 text-sm font-bold transition-colors rounded px-2 py-1",
                      active 
                        ? "text-suite-primary dark:text-suite-primary-dark cursor-default"
                        : "text-suite-text dark:text-suite-text-dark cursor-pointer hover:bg-suite-hover dark:hover:bg-suite-hover-dark hover:text-suite-primary dark:hover:text-suite-primary-dark"
                    )}
                  >
                    <Icon width={14} height={14} aria-hidden="true" className={active ? 'text-suite-primary dark:text-suite-primary-dark' : 'text-suite-muted dark:text-suite-muted-dark'} />
                    <span id={`${provider}-heading`}>{labels[provider]}</span>
                  </button>
                  {active && <Badge className="bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400">当前方案</Badge>}
                </div>
                {provider === 'bailian' ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {bailianFields.map(([key, label, type, placeholder]) => (
                      <SettingsField key={key} id={`bailian-${key}`} label={label} type={type} compact
                        value={key === 'asrApiKey' || key === 'llmApiKey' ? '' : bailian[key]}
                        configured={key === 'asrApiKey' ? bailian.asrApiKeyConfigured : key === 'llmApiKey' ? bailian.llmApiKeyConfigured : undefined}
                        placeholder={placeholder}
                        save={(value) => save({ configProvider: 'bailian', config: { [key]: value } })}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="grid gap-2">
                    {managementFields.map(([key, label, type, placeholder]) => (
                      <SettingsField key={key} id={`management-${key}`} label={label} type={type} compact
                        value={management[key]}
                        placeholder={placeholder}
                        save={(value) => save({ configProvider: 'management-platform', config: { [key]: value } })}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
