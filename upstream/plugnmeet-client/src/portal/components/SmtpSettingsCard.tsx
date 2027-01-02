import { useRef, useState } from 'react';
import { Mail, Send } from '@ricons/tabler';
import { Button } from '../../components/ui/button';
import { Card, CardContent } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { cn } from '../../lib/utils';
import {
  sendSmtpTest,
  settingsError,
  type Encryption,
  type SmtpSettings,
  type SmtpUpdate,
} from '../systemSettings';
import { SettingsField, SettingsHeading, settingsDanger, settingsMuted } from './SettingsField';

export const DEFAULT_SMTP_FROM_NAME = '云会议';

const smtpHosts: Record<string, string> = {
  '126.com': 'smtp.126.com',
  '163.com': 'smtp.163.com',
  'qq.com': 'smtp.qq.com',
  'gmail.com': 'smtp.gmail.com',
};

export function smtpPresetForEmail(address: string): {
  server: string;
  port: number;
  encryption: Encryption;
} {
  const domain = address.split('@')[1]?.trim().toLowerCase();
  if (!domain) return { server: 'smtp.126.com', port: 465, encryption: 'SSL/TLS' };
  return {
    server: smtpHosts[domain] ?? `smtp.${domain}`,
    port: 465,
    encryption: 'SSL/TLS',
  };
}

export default function SmtpSettingsCard({
  smtp,
  save,
  readOnly = false,
}: {
  smtp: SmtpSettings;
  save: (patch: Partial<SmtpUpdate>) => Promise<void>;
  readOnly?: boolean;
}) {
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ success: boolean; message: string }>();
  const [pending, setPending] = useState(0);
  const [failures, setFailures] = useState<Record<string, boolean>>({});
  // Retain failed non-secret edits so a first-time configuration can be built field by field.
  const unsaved = useRef<Partial<SmtpUpdate>>({});

  async function saveField<K extends keyof SmtpUpdate>(
    key: K,
    value: SmtpUpdate[K],
    extra: Partial<SmtpUpdate> = {},
  ) {
    if (readOnly) return;
    const changes = { ...extra, [key]: value } as Partial<SmtpUpdate>;
    if (key !== 'password') Object.assign(unsaved.current, changes);
    const patch = { ...unsaved.current, ...changes };
    setResult(undefined);
    setPending((count) => count + 1);
    try {
      await save(patch);
      setFailures((previous) => {
        const next = { ...previous };
        for (const field of Object.keys(patch)) delete next[field];
        return next;
      });
      for (const field of Object.keys(patch) as (keyof SmtpUpdate)[]) {
        if (unsaved.current[field] === patch[field]) delete unsaved.current[field];
      }
    } catch (cause) {
      setFailures((previous) => {
        const next = { ...previous };
        for (const field of Object.keys(changes)) next[field] = true;
        return next;
      });
      throw cause;
    } finally {
      setPending((count) => count - 1);
    }
  }

  async function saveEmail(value: string) {
    const address = value.trim();
    const preset = smtpPresetForEmail(address);
    await saveField('fromAddress', address, {
      server: preset.server,
      port: preset.port,
      encryption: preset.encryption,
      username: address,
      fromName: smtp.fromName || DEFAULT_SMTP_FROM_NAME,
    });
  }

  const canTest =
    !readOnly &&
    smtp.passwordConfigured &&
    !smtp.passwordNeedsReentry &&
    pending === 0 &&
    !Object.keys(failures).length;
  async function sendTest(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readOnly || !canTest || sending || !email.trim()) return;
    setSending(true);
    setResult(undefined);
    try {
      await sendSmtpTest(email.trim());
      setResult({ success: true, message: '测试邮件已发送，请查收。' });
    } catch (cause) {
      setResult({ success: false, message: settingsError(cause, '测试邮件发送失败，请重试。') });
    } finally {
      setSending(false);
    }
  }

  return (
    <Card className="text-left">
      <SettingsHeading
        icon={<Mail width={16} height={16} />}
        title="邮箱 SMTP 设置"
        description="配置发件服务，用于发送邮箱验证码。默认使用 126 邮箱（smtp.126.com），发件人名称默认「云会议」。"
      />
      <CardContent className="space-y-3 text-left">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,330px)_minmax(0,300px)]">
          <SettingsField
            id="smtp-from-name"
            name="fromName"
            ariaLabel="发件人名称"
            label="发件人名称"
            type="text"
            disabled={readOnly}
            maxLength={128}
            value={smtp.fromName || DEFAULT_SMTP_FROM_NAME}
            placeholder="如 云会议（默认）"
            save={(value) => saveField('fromName', value.trim() || DEFAULT_SMTP_FROM_NAME)}
          />
          <SettingsField
            id="smtp-email"
            label="发件邮箱"
            type="email"
            disabled={readOnly}
            value={smtp.fromAddress || smtp.username}
            placeholder="如 noreply@example.com"
            save={saveEmail}
          />
          <SettingsField
            id="smtp-password"
            label="授权码（Key）"
            type="password"
            disabled={readOnly}
            value=""
            configured={smtp.passwordConfigured}
            needsReentry={smtp.passwordNeedsReentry}
            save={(value) => saveField('password', value)}
          />
        </div>
        <form className="flex flex-wrap items-end gap-2 text-left" onSubmit={sendTest}>
          <div className="w-full space-y-1 sm:w-[280px]">
            <Label htmlFor="smtp-test-email" className="block text-left text-xs">
              测试收件地址
            </Label>
            <Input
              id="smtp-test-email"
              type="email"
              required
              disabled={readOnly}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="h-[34px] text-xs"
            />
          </div>
          <Button
            size="sm"
            variant="outline"
            type="submit"
            disabled={readOnly || !canTest || sending || !email.trim()}
          >
            <Send width={14} height={14} aria-hidden="true" />
            {sending ? '发送中…' : '发送测试邮件'}
          </Button>
        </form>
        <p
          role={result ? (result.success ? 'status' : 'alert') : 'presentation'}
          className={cn(
            'min-h-[1.25rem] text-left text-xs',
            result
              ? result.success
                ? 'text-green-700 dark:text-green-400'
                : settingsDanger
              : settingsMuted,
            !result && 'invisible',
          )}
        >
          {result?.message || '\u00A0'}
        </p>
      </CardContent>
    </Card>
  );
}
