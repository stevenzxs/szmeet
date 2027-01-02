import { useCallback, useEffect, useRef, useState } from 'react';
import { CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { cn } from '../../lib/utils';
import { settingsError } from '../systemSettings';

export const settingsMuted = 'text-xs text-suite-muted dark:text-suite-muted-dark';
export const settingsDanger = 'text-xs text-suite-danger dark:text-suite-danger-dark';

export function SettingsHeading({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <CardHeader className="flex-row items-start gap-2 pb-3 text-left">
      <span aria-hidden="true" className="mt-0.5 text-suite-primary dark:text-suite-primary-dark">
        {icon}
      </span>
      <div className="space-y-0.5 text-left">
        <CardTitle className="text-left font-bold">{title}</CardTitle>
        <CardDescription className="text-left">{description}</CardDescription>
      </div>
    </CardHeader>
  );
}

interface SettingsFieldProps {
  id: string;
  name?: string;
  ariaLabel?: string;
  label: string;
  value: string;
  save: (value: string) => Promise<unknown>;
  configured?: boolean;
  /** Stored credential cannot be decrypted with the current server secret and must be re-entered. */
  needsReentry?: boolean;
  type?: 'password' | 'url' | 'email' | 'text' | 'textarea';
  compact?: boolean;
  maxLength?: number;
  placeholder?: string;
  /** Persist the draft a short while after the user stops typing, without blur/Enter. */
  autoSave?: boolean;
  /** Debounce delay for auto-save, in milliseconds. */
  autoSaveDelay?: number;
  /** Register an imperative flush so a parent can persist a pending draft (e.g. before switching plans). */
  registerFlush?: (id: string, flush: () => Promise<boolean>) => void;
  /** Read-only display: disables editing and never triggers save/writes. */
  disabled?: boolean;
}

export function SettingsField({
  id,
  name,
  ariaLabel,
  label,
  value,
  save,
  configured,
  needsReentry = false,
  type = 'text',
  compact,
  maxLength,
  placeholder,
  autoSave = false,
  autoSaveDelay = 600,
  registerFlush,
  disabled = false,
}: SettingsFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const secret = type === 'password';

  // Latest values live in refs so debounce/flush callbacks never read stale closures.
  const latest = useRef({ draft, value, error });
  latest.current = { draft, value, error };
  const saveRef = useRef(save);
  saveRef.current = save;

  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const flush = useCallback(async (): Promise<boolean> => {
    if (timerRef.current !== undefined) clearTimeout(timerRef.current);
    timerRef.current = undefined;
    if (disabled) return true;
    const { draft: current, value: currentValue, error: currentError } = latest.current;
    if (current === null) return true;
    if (secret ? !current : current === currentValue && !currentError) return true;
    const submitted = current;
    setError('');
    try {
      await saveRef.current(submitted);
      setDraft((previous) => (previous === submitted ? null : previous));
      return true;
    } catch (cause) {
      setError(
        settingsError(
          cause,
          secret ? '保存失败，请重新输入后重试。' : '保存失败，请修改字段后重试。',
        ),
      );
      return false;
    }
  }, [secret, disabled]);

  function scheduleFlush() {
    if (!autoSave || disabled) return;
    if (timerRef.current !== undefined) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = undefined;
      void flush();
    }, autoSaveDelay);
  }

  useEffect(() => {
    if (!registerFlush) return;
    registerFlush(id, flush);
    return () => registerFlush(id, () => Promise.resolve(true));
  }, [registerFlush, id, flush]);

  useEffect(
    () => () => {
      if (timerRef.current !== undefined) clearTimeout(timerRef.current);
    },
    [],
  );

  function handleChange(event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (disabled) return;
    setDraft(event.target.value);
    scheduleFlush();
  }

  function handleBlur() {
    if (disabled) return;
    void flush();
  }

  const props = {
    id,
    name,
    'aria-label': ariaLabel,
    value: draft ?? (secret ? '' : value),
    onChange: handleChange,
    onBlur: handleBlur,
    disabled,
    'aria-invalid': Boolean(error),
    'aria-describedby': error || needsReentry ? `${id}-status` : undefined,
    maxLength,
  };
  return (
    <div className="min-w-0 flex flex-col items-start gap-1 text-left">
      <Label htmlFor={id} className="block text-xs text-left">
        {label}
      </Label>
      {type === 'textarea' ? (
        <Textarea {...props} rows={2} className="text-xs" />
      ) : (
        <Input
          {...props}
          type={type}
          autoComplete={secret ? 'new-password' : 'off'}
          placeholder={secret ? (configured ? '已配置（仅写入，不回显）' : '未配置') : placeholder}
          className={cn('text-xs', compact ? 'h-[26px]' : 'h-[34px]')}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
          }}
        />
      )}
      <p
        id={`${id}-status`}
        role={error ? 'alert' : needsReentry ? 'status' : 'presentation'}
        data-settings-needs-reentry={needsReentry ? 'true' : undefined}
        className={cn(
          'min-h-[1.25rem] w-full text-left text-xs',
          error || needsReentry ? settingsDanger : settingsMuted,
          !error && !needsReentry && 'invisible',
        )}
      >
        {error ||
          (needsReentry ? '已保存的凭证无法用当前服务器密钥解密，请重新输入后保存。' : '\u00A0')}
      </p>
    </div>
  );
}
