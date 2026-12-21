import React, { useCallback, useEffect, useState } from 'react';
import { Moon, Palette, Mail, FileText, Send, Sun, CircleDot } from '@ricons/tabler';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import { Textarea } from '../../components/ui/textarea';
import { cn } from '../../lib/utils';

// TODO: Replace with actual API calls when backend is ready
// API endpoints documented in: docs/api/admin-system-settings.md

interface SystemSettings {
  theme: 'light' | 'dark';
  smtp: {
    server: string;
    port: number;
    encryption: 'NONE' | 'STARTTLS' | 'SSL/TLS';
    username: string;
    fromAddress: string;
    fromName: string;
    configured: boolean;
  };
  meetingNotes: {
    enabled: boolean;
    provider: 'bailian' | 'management-platform';
    prompt: string;
    config: {
      asrApiKey?: string;
      asrAppKey?: string;
      llmApiKey?: string;
      llmModelId?: string;
      platformUrl?: string;
      apiKey?: string;
    };
  };
}

const AdminSystemSettingsPage: React.FC = () => {
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [fieldLoading, setFieldLoading] = useState<Record<string, boolean>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [smtpTestLoading, setSmtpTestLoading] = useState(false);
  const [smtpTestMessage, setSmtpTestMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Load initial settings
  useEffect(() => {
    const loadSettings = async () => {
      try {
        // TODO: Replace with actual API call
        // const response = await apiRequest<SystemSettings>('/api/admin/system-settings', { auth: true });
        // setSettings(response);
        
        // Mock data for development
        setSettings({
          theme: 'light',
          smtp: {
            server: 'smtp.example.com',
            port: 587,
            encryption: 'STARTTLS',
            username: 'mailer@example.com',
            fromAddress: 'noreply@example.com',
            fromName: '会聚会议',
            configured: true,
          },
          meetingNotes: {
            enabled: true,
            provider: 'bailian',
            prompt: '请生成本次会议的详细纪要，包括关键讨论点、决策和行动项。',
            config: {
              asrApiKey: '***已配置***',
              asrAppKey: '***已配置***',
              llmApiKey: '***已配置***',
              llmModelId: 'qwen-plus',
            },
          },
        });
      } catch (error) {
        console.error('Failed to load system settings:', error);
      } finally {
        setLoading(false);
      }
    };
    void loadSettings();
  }, []);

  const updateTheme = useCallback(async (theme: 'light' | 'dark') => {
    setFieldLoading((prev) => ({ ...prev, theme: true }));
    setFieldErrors((prev) => ({ ...prev, theme: '' }));
    
    try {
      // TODO: Replace with actual API call
      // await apiRequest('/api/admin/system-settings/theme', {
      //   method: 'PUT',
      //   body: { theme },
      //   auth: true,
      // });
      
      // Mock: simulate API delay
      await new Promise((resolve) => setTimeout(resolve, 300));
      
      setSettings((prev) => (prev ? { ...prev, theme } : null));
      
      // Apply theme immediately
      if (theme === 'dark') {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    } catch (error) {
      console.error('Theme update failed:', error);
      setFieldErrors((prev) => ({ ...prev, theme: '主题切换失败，请重试' }));
    } finally {
      setFieldLoading((prev) => ({ ...prev, theme: false }));
    }
  }, []);

  const updateSmtpField = useCallback(async (field: string, value: string | number) => {
    setFieldLoading((prev) => ({ ...prev, [`smtp.${field}`]: true }));
    setFieldErrors((prev) => ({ ...prev, [`smtp.${field}`]: '' }));
    
    try {
      // TODO: Replace with actual API call
      // await apiRequest('/api/admin/system-settings/smtp', {
      //   method: 'PUT',
      //   body: { ...settings?.smtp, [field]: value },
      //   auth: true,
      // });
      
      // Mock: simulate API delay
      await new Promise((resolve) => setTimeout(resolve, 500));
      
      setSettings((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          smtp: { ...prev.smtp, [field]: value },
        };
      });
    } catch (error) {
      console.error('SMTP field update failed:', error);
      setFieldErrors((prev) => ({
        ...prev,
        [`smtp.${field}`]: '保存失败，请检查配置后重试',
      }));
    } finally {
      setFieldLoading((prev) => ({ ...prev, [`smtp.${field}`]: false }));
    }
  }, []); // 移除 settings?.smtp 依赖（使用函数式更新不需要外部依赖）

  const sendSmtpTest = useCallback(async () => {
    setSmtpTestLoading(true);
    setSmtpTestMessage(null);
    
    try {
      // TODO: Replace with actual API call
      // await apiRequest('/api/admin/system-settings/smtp/test', {
      //   method: 'POST',
      //   body: { toEmail: 'test@example.com' },
      //   auth: true,
      // });
      
      // Mock: simulate API delay
      await new Promise((resolve) => setTimeout(resolve, 1000));
      
      setSmtpTestMessage({ type: 'success', text: '测试邮件发送成功！' });
    } catch (error) {
      console.error('SMTP test failed:', error);
      setSmtpTestMessage({ type: 'error', text: '测试邮件发送失败，请检查配置' });
    } finally {
      setSmtpTestLoading(false);
    }
  }, []);

  const updateMeetingNotesField = useCallback(async (field: string, value: unknown) => {
    setFieldLoading((prev) => ({ ...prev, [`notes.${field}`]: true }));
    setFieldErrors((prev) => ({ ...prev, [`notes.${field}`]: '' }));
    
    try {
      // TODO: Replace with actual API call
      // await apiRequest('/api/admin/system-settings/meeting-notes', {
      //   method: 'PUT',
      //   body: { ...settings?.meetingNotes, [field]: value },
      //   auth: true,
      // });
      
      // Mock: simulate API delay
      await new Promise((resolve) => setTimeout(resolve, 500));
      
      setSettings((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          meetingNotes: { ...prev.meetingNotes, [field]: value },
        };
      });
    } catch (error) {
      console.error('Meeting notes field update failed:', error);
      setFieldErrors((prev) => ({
        ...prev,
        [`notes.${field}`]: '保存失败，请重试',
      }));
    } finally {
      setFieldLoading((prev) => ({ ...prev, [`notes.${field}`]: false }));
    }
  }, []); // 移除 settings?.meetingNotes 依赖（使用函数式更新不需要外部依赖）

  const switchProvider = useCallback(async (provider: 'bailian' | 'management-platform') => {
    if (!window.confirm('切换服务方案将替换当前配置，确认？')) {
      return;
    }
    
    setFieldLoading((prev) => ({ ...prev, 'notes.provider': true }));
    setFieldErrors((prev) => ({ ...prev, 'notes.provider': '' }));
    
    try {
      // TODO: Replace with actual API call
      // await apiRequest('/api/admin/system-settings/meeting-notes', {
      //   method: 'PUT',
      //   body: { provider, ...defaultConfigForProvider },
      //   auth: true,
      // });
      
      // Mock: simulate API delay
      await new Promise((resolve) => setTimeout(resolve, 800));
      
      setSettings((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          meetingNotes: {
            ...prev.meetingNotes,
            provider,
            config: provider === 'bailian' ? {
              asrApiKey: '',
              asrAppKey: '',
              llmApiKey: '',
              llmModelId: 'qwen-plus',
            } : {
              platformUrl: '',
              apiKey: '',
            },
          },
        };
      });
    } catch (error) {
      console.error('Provider switch failed:', error);
      setFieldErrors((prev) => ({
        ...prev,
        'notes.provider': '切换失败，保留原配置',
      }));
    } finally {
      setFieldLoading((prev) => ({ ...prev, 'notes.provider': false }));
    }
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <p className="text-sm text-suite-muted dark:text-suite-muted-dark">加载系统设置...</p>
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="flex items-center justify-center py-12">
        <p className="text-sm text-suite-danger dark:text-suite-danger-dark">
          无法加载系统设置，请刷新重试
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Theme Card */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Palette width={17} height={17} className="text-suite-primary dark:text-suite-primary-dark" />
            <div>
              <CardTitle className="text-sm">外观主题</CardTitle>
              <CardDescription className="text-xs">选择管理平台的默认显示主题</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <button
              type="button"
              onClick={() => updateTheme('light')}
              disabled={fieldLoading.theme}
              className={cn(
                'flex h-11 items-center gap-3 rounded-lg border px-3.5 text-left text-xs transition-colors',
                settings.theme === 'light'
                  ? 'border-suite-primary bg-suite-primary-soft text-suite-primary dark:border-suite-primary-dark dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark'
                  : 'border-suite-border bg-suite-subtle text-suite-text hover:border-suite-border-hover dark:border-suite-border-dark dark:bg-suite-subtle-dark dark:text-suite-text-dark',
              )}
            >
              <Sun width={16} height={16} />
              <span>浅色主题</span>
              {settings.theme === 'light' && (
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 17 17"
                  fill="none"
                  className="ml-auto"
                  aria-hidden="true"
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
            </button>

            <button
              type="button"
              onClick={() => updateTheme('dark')}
              disabled={fieldLoading.theme}
              className={cn(
                'flex h-11 items-center gap-3 rounded-lg border px-3.5 text-left text-xs transition-colors',
                settings.theme === 'dark'
                  ? 'border-suite-primary bg-suite-primary-soft text-suite-primary dark:border-suite-primary-dark dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark'
                  : 'border-suite-border bg-suite-subtle text-suite-text hover:border-suite-border-hover dark:border-suite-border-dark dark:bg-suite-subtle-dark dark:text-suite-text-dark',
              )}
            >
              <Moon width={16} height={16} />
              <span>深色主题</span>
              {settings.theme === 'dark' && (
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 17 17"
                  fill="none"
                  className="ml-auto"
                  aria-hidden="true"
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
            </button>
          </div>
          {fieldErrors.theme && (
            <p className="text-xs text-suite-danger dark:text-suite-danger-dark">{fieldErrors.theme}</p>
          )}
        </CardContent>
      </Card>

      {/* SMTP Settings Card */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Mail width={16} height={16} className="text-suite-primary dark:text-suite-primary-dark" />
            <div>
              <CardTitle className="text-sm">邮箱 SMTP 设置</CardTitle>
              <CardDescription className="text-xs">配置发件服务，用于发送邮箱验证码</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-2 md:col-span-2 lg:col-span-1">
              <Label htmlFor="smtp-server" className="text-xs font-medium">
                SMTP 服务器
              </Label>
              <Input
                id="smtp-server"
                type="text"
                value={settings.smtp.server}
                onChange={(e) => updateSmtpField('server', e.target.value)}
                onBlur={(e) => {
                  if (e.target.value !== settings.smtp.server) {
                    void updateSmtpField('server', e.target.value);
                  }
                }}
                disabled={fieldLoading['smtp.server']}
                className="h-[34px] text-xs"
              />
              {fieldErrors['smtp.server'] && (
                <p className="text-xs text-suite-danger dark:text-suite-danger-dark">
                  {fieldErrors['smtp.server']}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="smtp-port" className="text-xs font-medium">
                端口
              </Label>
              <Input
                id="smtp-port"
                type="number"
                value={settings.smtp.port}
                onChange={(e) => {
                  const port = parseInt(e.target.value, 10);
                  if (!isNaN(port)) {
                    void updateSmtpField('port', port);
                  }
                }}
                disabled={fieldLoading['smtp.port']}
                className="h-[34px] text-xs"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="smtp-encryption" className="text-xs font-medium">
                加密方式
              </Label>
              <Select
                value={settings.smtp.encryption}
                onValueChange={(value) => void updateSmtpField('encryption', value)}
                disabled={fieldLoading['smtp.encryption']}
              >
                <SelectTrigger id="smtp-encryption" className="h-[34px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">无加密</SelectItem>
                  <SelectItem value="STARTTLS">STARTTLS</SelectItem>
                  <SelectItem value="SSL/TLS">SSL/TLS</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="smtp-username" className="text-xs font-medium">
                SMTP 用户名
              </Label>
              <Input
                id="smtp-username"
                type="text"
                value={settings.smtp.username}
                onBlur={(e) => {
                  if (e.target.value !== settings.smtp.username) {
                    void updateSmtpField('username', e.target.value);
                  }
                }}
                disabled={fieldLoading['smtp.username']}
                className="h-[34px] text-xs"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="smtp-password" className="text-xs font-medium">
                SMTP 密码
              </Label>
              <Input
                id="smtp-password"
                type="password"
                placeholder="••••••••••••"
                onBlur={(e) => {
                  if (e.target.value) {
                    void updateSmtpField('password', e.target.value);
                    e.target.value = '';
                  }
                }}
                disabled={fieldLoading['smtp.password']}
                className="h-[34px] text-xs"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="smtp-from-address" className="text-xs font-medium">
                发件人地址
              </Label>
              <Input
                id="smtp-from-address"
                type="email"
                value={settings.smtp.fromAddress}
                onBlur={(e) => {
                  if (e.target.value !== settings.smtp.fromAddress) {
                    void updateSmtpField('fromAddress', e.target.value);
                  }
                }}
                disabled={fieldLoading['smtp.fromAddress']}
                className="h-[34px] text-xs"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div className="flex-1 space-y-2">
              <Label htmlFor="smtp-from-name" className="text-xs font-medium">
                发件人名称
              </Label>
              <Input
                id="smtp-from-name"
                type="text"
                value={settings.smtp.fromName}
                onBlur={(e) => {
                  if (e.target.value !== settings.smtp.fromName) {
                    void updateSmtpField('fromName', e.target.value);
                  }
                }}
                disabled={fieldLoading['smtp.fromName']}
                className="h-[34px] text-xs"
              />
            </div>

            <div className="flex shrink-0 items-end gap-2">
              {!settings.smtp.configured && (
                <p className="mb-2 text-xs text-suite-muted dark:text-suite-muted-dark">
                  保存后可发送邮箱验证码
                </p>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={sendSmtpTest}
                disabled={!settings.smtp.configured || smtpTestLoading}
                className="h-9 gap-2 text-xs"
              >
                <Send width={14} height={14} />
                {smtpTestLoading ? '发送中...' : '发送测试邮件'}
              </Button>
            </div>
          </div>

          {smtpTestMessage && (
            <p
              className={cn(
                'text-xs',
                smtpTestMessage.type === 'success'
                  ? 'text-green-600 dark:text-green-400'
                  : 'text-suite-danger dark:text-suite-danger-dark',
              )}
            >
              {smtpTestMessage.text}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Meeting Notes Service Card */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <FileText width={14} height={14} className="text-suite-primary dark:text-suite-primary-dark" />
            <div>
              <CardTitle className="text-sm">会议纪要服务方案</CardTitle>
              <CardDescription className="text-xs">
                选择方案或修改字段后自动生效。
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {fieldErrors['notes.provider'] && (
            <p className="text-xs text-suite-danger dark:text-suite-danger-dark">
              {fieldErrors['notes.provider']}
            </p>
          )}

          {/* Two-column layout for provider configurations */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Bailian Configuration */}
            <div
              className={cn(
                'space-y-3 rounded-lg border p-4',
                settings.meetingNotes.provider === 'bailian'
                  ? 'border-suite-primary dark:border-suite-primary-dark'
                  : 'border-suite-border dark:border-suite-border-dark',
              )}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CircleDot
                    width={16}
                    height={16}
                    className={cn(
                      settings.meetingNotes.provider === 'bailian'
                        ? 'text-suite-primary dark:text-suite-primary-dark'
                        : 'text-suite-muted dark:text-suite-muted-dark',
                    )}
                  />
                  <h3 className="text-sm font-bold text-suite-text dark:text-suite-text-dark">
                    阿里百炼
                  </h3>
                </div>
                {settings.meetingNotes.provider === 'bailian' && (
                  <span className="rounded bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800 dark:bg-green-900/30 dark:text-green-400">
                    当前方案
                  </span>
                )}
              </div>

              <div className="space-y-3">
                <div className="space-y-2">
                  <Label htmlFor="bailian-asr-api-key" className="text-xs font-medium">
                    ASR API Key
                  </Label>
                  <Input
                    id="bailian-asr-api-key"
                    type="password"
                    placeholder="已配置（仅写入，不回显）"
                    onBlur={(e) => {
                      if (e.target.value) {
                        void updateMeetingNotesField('config.asrApiKey', e.target.value);
                        e.target.value = '';
                      }
                    }}
                    disabled={fieldLoading['notes.config.asrApiKey']}
                    className="h-[34px] text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="bailian-asr-model" className="text-xs font-medium">
                    ASR 模型
                  </Label>
                  <Input
                    id="bailian-asr-model"
                    type="text"
                    value={settings.meetingNotes.config.asrAppKey || 'qwen-audio-3.0-asr-flash-st'}
                    onBlur={(e) => {
                      void updateMeetingNotesField('config.asrAppKey', e.target.value);
                    }}
                    disabled={fieldLoading['notes.config.asrAppKey']}
                    className="h-[34px] text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="bailian-endpoint" className="text-xs font-medium">
                    总结 Endpoint
                  </Label>
                  <Input
                    id="bailian-endpoint"
                    type="url"
                    placeholder="https://dashscope.aliyuncs.com"
                    disabled
                    className="h-[34px] text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="bailian-workspace-id" className="text-xs font-medium">
                    北京 Workspace ID
                  </Label>
                  <Input
                    id="bailian-workspace-id"
                    type="text"
                    placeholder="ws-t73p4k2hmgxodfdb"
                    disabled
                    className="h-[34px] text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="bailian-llm-api-key" className="text-xs font-medium">
                    总结 API Key
                  </Label>
                  <Input
                    id="bailian-llm-api-key"
                    type="password"
                    placeholder="已配置（仅写入，不回显）"
                    onBlur={(e) => {
                      if (e.target.value) {
                        void updateMeetingNotesField('config.llmApiKey', e.target.value);
                        e.target.value = '';
                      }
                    }}
                    disabled={fieldLoading['notes.config.llmApiKey']}
                    className="h-[34px] text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="bailian-llm-model" className="text-xs font-medium">
                    总结模型
                  </Label>
                  <Input
                    id="bailian-llm-model"
                    type="text"
                    value={settings.meetingNotes.config.llmModelId || 'qwen3.7-flash'}
                    onBlur={(e) => {
                      void updateMeetingNotesField('config.llmModelId', e.target.value);
                    }}
                    disabled={fieldLoading['notes.config.llmModelId']}
                    className="h-[34px] text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Management Platform Configuration */}
            <div
              className={cn(
                'space-y-3 rounded-lg border p-4',
                settings.meetingNotes.provider === 'management-platform'
                  ? 'border-suite-primary dark:border-suite-primary-dark'
                  : 'border-suite-border dark:border-suite-border-dark',
              )}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CircleDot
                    width={16}
                    height={16}
                    className={cn(
                      settings.meetingNotes.provider === 'management-platform'
                        ? 'text-suite-primary dark:text-suite-primary-dark'
                        : 'text-suite-muted dark:text-suite-muted-dark',
                    )}
                  />
                  <h3 className="text-sm font-bold text-suite-text dark:text-suite-text-dark">
                    会管理平台
                  </h3>
                </div>
                {settings.meetingNotes.provider === 'management-platform' && (
                  <span className="rounded bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800 dark:bg-green-900/30 dark:text-green-400">
                    当前方案
                  </span>
                )}
              </div>

              <div className="space-y-3">
                <div className="space-y-2">
                  <Label htmlFor="platform-asr-url" className="text-xs font-medium">
                    ASR WebSocket URL
                  </Label>
                  <Input
                    id="platform-asr-url"
                    type="url"
                    value={settings.meetingNotes.config.platformUrl || 'wss://192.168.199.157:8090/v1/asr'}
                    onBlur={(e) => {
                      void updateMeetingNotesField('config.platformUrl', e.target.value);
                    }}
                    disabled={fieldLoading['notes.config.platformUrl']}
                    className="h-[34px] text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="platform-summary-url" className="text-xs font-medium">
                    会议总结 URL
                  </Label>
                  <Input
                    id="platform-summary-url"
                    type="url"
                    placeholder="http://192.168.199.157/v1/ai/summary"
                    disabled
                    className="h-[34px] text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="platform-minutes-url" className="text-xs font-medium">
                    会议纪要 URL
                  </Label>
                  <Input
                    id="platform-minutes-url"
                    type="url"
                    placeholder="http://192.168.199.157/v1/ai/minutes"
                    disabled
                    className="h-[34px] text-xs"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Global Prompt */}
          <div className="space-y-2 rounded-lg border border-suite-border bg-suite-subtle p-3 dark:border-suite-border-dark dark:bg-suite-subtle-dark">
            <Label htmlFor="notes-prompt" className="text-xs font-medium">
              全局提示词
            </Label>
            <Textarea
              id="notes-prompt"
              value={settings.meetingNotes.prompt}
              onBlur={(e) => {
                if (e.target.value !== settings.meetingNotes.prompt) {
                  void updateMeetingNotesField('prompt', e.target.value);
                }
              }}
              disabled={fieldLoading['notes.prompt']}
              rows={3}
              className="text-xs"
              placeholder="请生成本次会议的详细纪要，包括关键讨论点、决策和行动项。"
            />
            <p className="text-xs text-suite-muted dark:text-suite-muted-dark">
              配置字段将根据所选方案自动显示（待后端 API 就绪）
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default AdminSystemSettingsPage;
