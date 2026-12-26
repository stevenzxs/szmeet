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
