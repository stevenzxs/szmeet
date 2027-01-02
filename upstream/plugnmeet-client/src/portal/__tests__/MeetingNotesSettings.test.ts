// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MeetingNotesSettings from '../components/MeetingNotesSettings';
import { updateMeetingNotes, type MeetingNotes } from '../systemSettings';

vi.hoisted(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

type NotesPatch = Parameters<typeof updateMeetingNotes>[0];
type SaveFn = (patch: NotesPatch) => Promise<void>;

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function makeNotes(overrides: Partial<MeetingNotes> = {}): MeetingNotes {
  return {
    enabled: true,
    provider: 'bailian',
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
      'management-platform': {
        platformUrl: '',
        summaryUrl: '',
        minutesUrl: '',
      },
    },
    ...overrides,
  };
}

const makeSave = () => vi.fn(async (_patch: NotesPatch): Promise<void> => {});

let container: HTMLDivElement;
let root: Root;

function renderNotes(notes: MeetingNotes, save: SaveFn) {
  act(() => {
    root.render(React.createElement(MeetingNotesSettings, { notes, save }));
  });
}

function buttonByLabel(label: string) {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
    (b.textContent || '').includes(label),
  )!;
}

function statusChips() {
  return Array.from(container.querySelectorAll<HTMLElement>('[role="status"]')).map((el) =>
    (el.textContent || '').trim(),
  );
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('MeetingNotesSettings plan switching', () => {
  it('flushes a pending draft to the original plan before switching provider', async () => {
    vi.useFakeTimers();
    const save = makeSave();
    renderNotes(makeNotes(), save);

    const workspace = container.querySelector<HTMLInputElement>('#bailian-workspaceId')!;
    act(() => setInputValue(workspace, 'ws-123'));
    expect(save).not.toHaveBeenCalled();

    await act(async () => {
      buttonByLabel('会管服务').click();
    });

    // Draft saved first, then the provider switch — in that order.
    expect(save.mock.calls.map((c) => c[0])).toEqual([
      { configProvider: 'bailian', config: { workspaceId: 'ws-123' } },
      { provider: 'management-platform' },
    ]);
  });

  it('sends only {provider} when switching and never includes enabled', async () => {
    const save = makeSave();
    renderNotes(makeNotes(), save);

    await act(async () => {
      buttonByLabel('会管服务').click();
    });

    expect(save).toHaveBeenCalledTimes(1);
    const body = save.mock.calls[0][0];
    expect(body).toEqual({ provider: 'management-platform' });
    expect(body).not.toHaveProperty('enabled');
    expect(body).not.toHaveProperty('config');
    expect(body).not.toHaveProperty('configProvider');
  });

  it('sends only {configProvider, config} for field edits and never includes enabled', async () => {
    vi.useFakeTimers();
    const save = makeSave();
    renderNotes(makeNotes(), save);

    const model = container.querySelector<HTMLInputElement>('#bailian-llmModelId')!;
    act(() => setInputValue(model, 'qwen-plus'));
    await act(async () => {
      vi.advanceTimersByTime(600);
    });

    expect(save).toHaveBeenCalledTimes(1);
    const body = save.mock.calls[0][0];
    expect(body).toEqual({ configProvider: 'bailian', config: { llmModelId: 'qwen-plus' } });
    expect(body).not.toHaveProperty('enabled');
  });

  it('keeps the two plans configurable independently', async () => {
    vi.useFakeTimers();
    const save = makeSave();
    renderNotes(makeNotes(), save);

    act(() =>
      setInputValue(container.querySelector<HTMLInputElement>('#bailian-workspaceId')!, 'ws-1'),
    );
    await act(async () => {
      vi.advanceTimersByTime(600);
    });

    act(() =>
      setInputValue(
        container.querySelector<HTMLInputElement>('#management-platformUrl')!,
        'wss://mgmt',
      ),
    );
    await act(async () => {
      vi.advanceTimersByTime(600);
    });

    expect(save.mock.calls.map((c) => c[0])).toEqual([
      { configProvider: 'bailian', config: { workspaceId: 'ws-1' } },
      { configProvider: 'management-platform', config: { platformUrl: 'wss://mgmt' } },
    ]);
  });

  it('disables the active plan button and shows the 当前方案 badge', () => {
    renderNotes(makeNotes(), makeSave());

    const bailian = buttonByLabel('阿里百炼');
    const management = buttonByLabel('会管服务');
    expect(bailian.disabled).toBe(true);
    expect(bailian.getAttribute('aria-pressed')).toBe('true');
    expect(management.disabled).toBe(false);
    expect(container.textContent).toContain('当前方案');
  });

  it('keeps the original plan and reports an error when the switch fails', async () => {
    const save = vi.fn(async (patch: NotesPatch): Promise<void> => {
      if ('provider' in patch) throw new Error('provider validation failed');
    });
    renderNotes(makeNotes(), save);

    await act(async () => {
      buttonByLabel('会管服务').click();
    });

    // save was called for the switch only (no field drafts), and it failed.
    expect(save).toHaveBeenCalledTimes(1);
    const status = Array.from(container.querySelectorAll<HTMLElement>('[role="alert"]')).find(
      (el) => (el.textContent || '').includes('切换'),
    );
    expect(status).toBeTruthy();
  });

  it('aborts the switch (no provider request) when a pending draft fails to flush', async () => {
    vi.useFakeTimers();
    const save = vi.fn(async (patch: NotesPatch): Promise<void> => {
      if ('configProvider' in patch) throw new Error('invalid config');
    });
    renderNotes(makeNotes(), save);

    const workspace = container.querySelector<HTMLInputElement>('#bailian-workspaceId')!;
    act(() => setInputValue(workspace, 'bad-value'));

    await act(async () => {
      buttonByLabel('会管服务').click();
    });

    // Only the field flush was attempted; the provider switch was never sent.
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0]).toEqual({
      configProvider: 'bailian',
      config: { workspaceId: 'bad-value' },
    });
    // Draft retained and the field reports the failure.
    expect(workspace.value).toBe('bad-value');
    expect(workspace.getAttribute('aria-invalid')).toBe('true');
    // A switch-level abort message is surfaced.
    const status = Array.from(container.querySelectorAll<HTMLElement>('[role="alert"]')).find(
      (el) => (el.textContent || '').includes('中止切换'),
    );
    expect(status).toBeTruthy();
  });

  it('renders the exact card description and title', () => {
    renderNotes(makeNotes(), makeSave());
    const text = container.textContent || '';
    expect(text).toContain('会议纪要服务方案');
    expect(text).toContain(
      '点击方案名称即时切换；修改字段停止输入后自动保存（失焦/回车立即保存），失败在字段下方提示。',
    );
  });

  it('shows 已保存 on all three cards initially', () => {
    renderNotes(makeNotes(), makeSave());
    expect(statusChips()).toEqual(['已保存', '已保存', '已保存']);
  });

  it('shows 保存中… during a save, then 已保存 once it resolves', async () => {
    vi.useFakeTimers();
    let resolveSave!: () => void;
    const save = vi.fn(
      async (_patch: NotesPatch): Promise<void> =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        }),
    );
    renderNotes(makeNotes(), save);

    const model = container.querySelector<HTMLInputElement>('#bailian-llmModelId')!;
    act(() => setInputValue(model, 'qwen-plus'));
    await act(async () => {
      vi.advanceTimersByTime(600);
    });

    // Bailian card is saving; the other cards are untouched and still saved.
    expect(statusChips()).toEqual(['保存中…', '已保存', '已保存']);

    await act(async () => {
      resolveSave();
    });
    expect(statusChips()).toEqual(['已保存', '已保存', '已保存']);
  });

  it('shows 保存失败 and a field error when a save fails', async () => {
    vi.useFakeTimers();
    const save = vi.fn(async (_patch: NotesPatch): Promise<void> => {
      throw new Error('boom');
    });
    renderNotes(makeNotes(), save);

    const model = container.querySelector<HTMLInputElement>('#bailian-llmModelId')!;
    act(() => setInputValue(model, 'qwen-plus'));
    await act(async () => {
      vi.advanceTimersByTime(600);
    });

    expect(statusChips()).toContain('保存失败');
    expect(model.getAttribute('aria-invalid')).toBe('true');
  });
});
