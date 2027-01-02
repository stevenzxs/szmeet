// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminSystemSettingsPage from '../pages/AdminSystemSettingsPage';

vi.hoisted(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

const apiMocks = vi.hoisted(() => ({
  getSystemSettings: vi.fn(),
  updateTheme: vi.fn(),
  updateSmtp: vi.fn(),
  updateMeetingNotes: vi.fn(),
  setTheme: vi.fn(),
}));

vi.mock('../systemSettings', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../systemSettings')>();
  return { ...actual, ...apiMocks };
});

vi.mock('../theme', () => ({
  usePortalTheme: () => ['light', apiMocks.setTheme] as const,
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  apiMocks.getSystemSettings.mockResolvedValue({
    theme: 'light',
    smtp: {
      server: 'smtp.126.com',
      port: 465,
      encryption: 'SSL/TLS' as const,
      username: '',
      fromAddress: '',
      fromName: '云会议',
      passwordConfigured: false,
    },
    meetingNotes: {
      enabled: true,
      provider: 'bailian' as const,
      prompt: '',
      configs: {
        bailian: {
          asrApiKeyConfigured: false,
          workspaceId: '',
          asrAppKey: '',
          llmApiKeyConfigured: false,
          summaryEndpoint: '',
          llmModelId: '',
        },
        'management-platform': { platformUrl: '', summaryUrl: '', minutesUrl: '' },
      },
    },
  });
  apiMocks.updateTheme.mockResolvedValue({ success: true, theme: 'light' });
  apiMocks.updateSmtp.mockResolvedValue({ success: true, passwordConfigured: false });
  apiMocks.updateMeetingNotes.mockResolvedValue({ success: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe('AdminSystemSettingsPage copy (UI-20261226-04)', () => {
  it('renders the updated theme subtitle without the legacy 管理平台 wording', async () => {
    await act(async () => {
      root.render(React.createElement(AdminSystemSettingsPage));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const text = container.textContent || '';
    expect(text).toContain('选择管理后台默认显示主题');
    expect(text).not.toContain('管理平台');
    expect(text).not.toContain('会管理');
  });

  it('exposes an editable sender name and saves it through PUT smtp fromName (TC-FB-001)', async () => {
    await act(async () => {
      root.render(React.createElement(AdminSystemSettingsPage));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const input = container.querySelector<HTMLInputElement>('#smtp-from-name');
    expect(input).not.toBeNull();
    expect(input!.disabled).toBe(false);
    expect(input!.value).toBe('云会议');
    expect(input!.name).toBe('fromName');
    expect(input!.getAttribute('aria-label')).toBe('发件人名称');
    expect(input!.maxLength).toBe(128);
    expect(input!.placeholder).toContain('云会议');
    expect(container.textContent).toContain('发件人名称');
    expect(container.textContent).toContain('发件人名称默认「云会议」');

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(input!, '云会议通知');
      input!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      input!.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(apiMocks.updateSmtp).toHaveBeenCalled();
    const calls = apiMocks.updateSmtp.mock.calls;
    const lastConfig = calls[calls.length - 1]?.[0] as Record<string, unknown>;
    expect(lastConfig.fromName).toBe('云会议通知');
  });

  it('falls back to 云会议 when the stored SMTP fromName is missing', async () => {
    apiMocks.getSystemSettings.mockResolvedValueOnce({
      theme: 'light',
      smtp: {
        server: 'smtp.126.com',
        port: 465,
        encryption: 'SSL/TLS' as const,
        username: '',
        fromAddress: '',
        passwordConfigured: false,
      },
      meetingNotes: undefined,
    });
    await act(async () => {
      root.render(React.createElement(AdminSystemSettingsPage));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const input = container.querySelector<HTMLInputElement>('#smtp-from-name');
    expect(input?.value).toBe('云会议');
  });

  it('submits the default 云会议 when the sender name is cleared', async () => {
    await act(async () => {
      root.render(React.createElement(AdminSystemSettingsPage));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const input = container.querySelector<HTMLInputElement>('#smtp-from-name')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(input, '   ');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const calls = apiMocks.updateSmtp.mock.calls;
    const lastConfig = calls[calls.length - 1]?.[0] as Record<string, unknown>;
    expect(lastConfig.fromName).toBe('云会议');
  });

  it('renders the meeting-notes card with unified provider terms', async () => {
    await act(async () => {
      root.render(React.createElement(AdminSystemSettingsPage));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const text = container.textContent || '';
    expect(text).toContain('会议纪要服务方案');
    expect(text).toContain('阿里百炼');
    expect(text).toContain('会管服务');
    expect(text).toContain(
      '点击方案名称即时切换；修改字段停止输入后自动保存（失焦/回车立即保存），失败在字段下方提示。',
    );
  });
});
