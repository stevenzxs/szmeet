// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MeetingNotesSettings from '../components/MeetingNotesSettings';
import type { MeetingNotes } from '../systemSettings';

vi.hoisted(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

function makeNotes(overrides: Partial<MeetingNotes> = {}): MeetingNotes {
  return {
    enabled: true,
    provider: 'bailian',
    prompt: '',
    configs: {
      bailian: {
        asrApiKeyConfigured: false,
        workspaceId: 'ws',
        asrAppKey: '',
        llmApiKeyConfigured: false,
        summaryEndpoint: '',
        llmModelId: '',
      },
      'management-platform': {
        platformUrl: 'wss://mgmt',
        summaryUrl: '',
        minutesUrl: '',
      },
    },
    ...overrides,
  };
}

let container: HTMLDivElement;
let root: Root;

function buttonByLabel(label: string) {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
    (b.textContent || '').includes(label),
  )!;
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('MeetingNotesSettings off plan and read-only mode', () => {
  it('switching to the third plan submits provider=off with enabled=false and preserves forms config', async () => {
    const save = vi.fn(async () => {});
    act(() => {
      root.render(React.createElement(MeetingNotesSettings, { notes: makeNotes(), save }));
    });
    await act(async () => {
      buttonByLabel('关闭会议纪要服务').click();
    });
    expect(save).toHaveBeenCalledWith({ provider: 'off', enabled: false });
    expect(container.textContent).toContain(
      '会议室不再提供会议纪要与会中总结，已保存的配置会保留。',
    );
  });

  it('selected off plan hides provider forms and shows the current-plan badge and saved chip', () => {
    act(() => {
      root.render(
        React.createElement(MeetingNotesSettings, {
          notes: makeNotes({ provider: 'off', enabled: false }),
          save: vi.fn(async () => {}),
        }),
      );
    });
    const text = container.textContent || '';
    expect(text).toContain('关闭会议纪要服务');
    expect(text).toContain('当前方案');
    expect(text).toContain(
      '会议室不再提供会议纪要与会中总结，已保存的配置会保留。',
    );
    expect(container.querySelector('#bailian-workspaceId')).toBeNull();
    expect(container.querySelector('#management-platformUrl')).toBeNull();
  });

  it('read-only disables all plan switches and fields and never calls save', async () => {
    const save = vi.fn(async () => {});
    act(() => {
      root.render(
        React.createElement(MeetingNotesSettings, {
          notes: makeNotes(),
          save,
          readOnly: true,
        }),
      );
    });
    const switchButton = buttonByLabel('会管服务');
    expect(switchButton.disabled).toBe(true);
    const input = container.querySelector<HTMLInputElement>('#bailian-workspaceId')!;
    expect(input.disabled).toBe(true);
    await act(async () => {
      switchButton.click();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(save).not.toHaveBeenCalled();
  });
});
