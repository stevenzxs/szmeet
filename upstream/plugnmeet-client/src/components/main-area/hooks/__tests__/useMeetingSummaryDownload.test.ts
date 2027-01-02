// @vitest-environment jsdom

import React, { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockState, toastMock } = vi.hoisted(() => ({
  toastMock: vi.fn(),
  mockState: {
    session: {
      currentRoom: {
        sid: 'room-sid' as string | null,
        metadata: undefined as { meetingNotesEnabled?: boolean } | undefined,
      },
      currentUser: { metadata: { isAdmin: true } } as
        | { metadata: { isAdmin: boolean } }
        | undefined,
    },
    minutesPanel: {
      items: [
        {
          kind: 'transcript' as 'transcript' | 'summary',
          completedText: '大家好。',
          partialText: '',
          text: '',
        },
      ],
    },
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback?: string) => fallback ?? _key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('../../../../store', () => ({
  store: { getState: () => mockState },
  useAppSelector: (selector: (state: typeof mockState) => unknown) => selector(mockState),
}));

vi.mock('../../../../helpers/api/minutesAPI', () => {
  class MeetingSummaryError extends Error {
    constructor(
      public readonly status: number,
      public readonly code?: string,
      serverMessage?: string,
    ) {
      super(serverMessage || `Meeting summary request failed (${status})`);
    }
  }
  return { MeetingSummaryError, requestMeetingSummary: vi.fn() };
});

vi.mock('../../../../portal/minutesDownload', () => ({
  triggerMinutesDownload: vi.fn(),
}));

vi.mock('../../../../helpers/meetingToast', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../helpers/meetingToast')>();
  return { ...actual, showMeetingNotesDisabledToast: toastMock };
});

import { MeetingSummaryError, requestMeetingSummary } from '../../../../helpers/api/minutesAPI';
import { triggerMinutesDownload } from '../../../../portal/minutesDownload';
import { REMOTE_SUMMARY_LOCK_MS, useMeetingSummaryDownload } from '../useMeetingSummaryDownload';

type HookResult = ReturnType<typeof useMeetingSummaryDownload>;

let container: HTMLDivElement;
let root: Root;
const hookRef: { current: HookResult | null } = { current: null };
let request: ReturnType<typeof vi.mocked<typeof requestMeetingSummary>>;
let trigger: ReturnType<typeof vi.mocked<typeof triggerMinutesDownload>>;

const Harness = () => {
  const result = useMeetingSummaryDownload();
  useEffect(() => {
    hookRef.current = result;
  });
  return null;
};

const hook = () => hookRef.current!;

const renderHook = () => {
  act(() => {
    root.render(React.createElement(Harness));
  });
};

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const summary = {
  roomId: '123',
  filename: 'meeting-summary-123.md',
  content: '# 会议总结\n\n服务端综合总结',
};

describe('useMeetingSummaryDownload (UI-20261226-05)', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    mockState.session.currentRoom.sid = 'room-sid';
    mockState.session.currentRoom.metadata = undefined;
    mockState.session.currentUser = { metadata: { isAdmin: true } };
    mockState.minutesPanel.items = [
      { kind: 'transcript', completedText: '大家好。', partialText: '', text: '' },
    ];
    request = vi.mocked(requestMeetingSummary);
    trigger = vi.mocked(triggerMinutesDownload);
    request.mockReset();
    trigger.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    renderHook();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('requests once, downloads the server Markdown with the returned filename and restores the action', async () => {
    request.mockResolvedValue(summary);
    await act(async () => {
      await hook().download();
    });
    expect(request).toHaveBeenCalledOnce();
    expect(trigger).toHaveBeenCalledExactlyOnceWith(summary.content, summary.filename);
    expect(hook().pending).toBe(false);
    expect(hook().error).toBe('');
  });

  it('does not POST for a non-admin and re-enables after a role grant', async () => {
    mockState.session.currentUser = { metadata: { isAdmin: false } };
    await act(async () => {
      await hook().download();
    });
    expect(request).not.toHaveBeenCalled();
    expect(trigger).not.toHaveBeenCalled();
    expect(hook().pending).toBe(false);
    expect(hook().error).toBe('');

    // An empty timeline must not let an unauthorized participant trigger the request either.
    mockState.minutesPanel.items = [];
    await act(async () => {
      await hook().download();
    });
    expect(request).not.toHaveBeenCalled();
    expect(trigger).not.toHaveBeenCalled();
    expect(hook().error).toBe('');

    // A missing/not-yet-loaded room user is denied without throwing.
    mockState.session.currentUser = undefined;
    mockState.minutesPanel.items = [
      { kind: 'transcript', completedText: '你好。', partialText: '', text: '' },
    ];
    await act(async () => {
      await hook().download();
    });
    expect(request).not.toHaveBeenCalled();
    expect(hook().error).toBe('');

    // Granting the host/room-admin role takes effect immediately.
    mockState.session.currentUser = { metadata: { isAdmin: true } };
    request.mockResolvedValueOnce(summary);
    await act(async () => {
      await hook().download();
    });
    expect(request).toHaveBeenCalledOnce();
    expect(trigger).toHaveBeenCalledOnce();
  });

  it('shows the disabled toast and never POSTs when meeting notes are disabled', async () => {
    mockState.session.currentRoom.metadata = { meetingNotesEnabled: false };
    await act(async () => {
      await hook().download();
    });
    expect(request).not.toHaveBeenCalled();
    expect(trigger).not.toHaveBeenCalled();
    expect(toastMock).toHaveBeenCalledOnce();
    expect(hook().pending).toBe(false);
  });

  it('maps MEETING_NOTES_DISABLED to the exact message without downloading', async () => {
    request.mockRejectedValue(new MeetingSummaryError(403, 'MEETING_NOTES_DISABLED'));
    await act(async () => {
      await hook().download();
    });
    expect(hook().error).toBe('会议纪要已关闭，请联系管理员');
    expect(hook().pending).toBe(false);
    expect(trigger).not.toHaveBeenCalled();
  });

  it('shows progress and ignores repeated clicks while the request is in flight', async () => {
    const pending = deferred<typeof summary>();
    request.mockReturnValue(pending.promise);
    let first: Promise<void>;
    act(() => {
      first = hook().download();
    });
    expect(hook().pending).toBe(true);
    expect(request).toHaveBeenCalledOnce();
    // A second click before the first resolves must not issue another POST.
    await act(async () => {
      await hook().download();
    });
    expect(request).toHaveBeenCalledOnce();
    await act(async () => {
      pending.resolve(summary);
      await first!;
    });
    expect(trigger).toHaveBeenCalledOnce();
    expect(hook().pending).toBe(false);
  });

  it('maps 409 no_transcript to the exact message without downloading', async () => {
    request.mockRejectedValue(new MeetingSummaryError(409, 'no_transcript'));
    await act(async () => {
      await hook().download();
    });
    expect(hook().error).toBe('暂无可用转写，无法生成会议纪要');
    expect(hook().pending).toBe(false);
    expect(trigger).not.toHaveBeenCalled();
  });

  it('downloads the server response even if the local timeline is empty', async () => {
    mockState.minutesPanel.items = [];
    request.mockResolvedValueOnce(summary);
    await act(async () => {
      await hook().download();
    });
    expect(request).toHaveBeenCalledOnce();
    expect(hook().error).toBe('');
    expect(hook().pending).toBe(false);
    expect(trigger).toHaveBeenCalledExactlyOnceWith(summary.content, summary.filename);
  });

  it('still POSTs when only a stage summary is present, and when only transcript is present', async () => {
    mockState.minutesPanel.items = [
      { kind: 'summary', completedText: '', partialText: '', text: '## 阶段小结\n\n讨论要点。' },
    ];
    request.mockResolvedValueOnce(summary);
    await act(async () => {
      await hook().download();
    });
    expect(request).toHaveBeenCalledOnce();
    expect(trigger).toHaveBeenCalledOnce();

    mockState.minutesPanel.items = [
      { kind: 'transcript', completedText: '没有小结时的转写。', partialText: '', text: '' },
    ];
    request.mockResolvedValueOnce(summary);
    await act(async () => {
      await hook().download();
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(trigger).toHaveBeenCalledTimes(2);
  });

  it.each([409, 502, 503, 504])(
    'maps HTTP %i to the retryable failure message and lets a manual retry POST again',
    async (status) => {
      request.mockRejectedValueOnce(new MeetingSummaryError(status));
      await act(async () => {
        await hook().download();
      });
      expect(hook().error).toBe('会议纪要下载失败，请重试');
      expect(hook().pending).toBe(false);
      expect(trigger).not.toHaveBeenCalled();
      expect(request).toHaveBeenCalledOnce();

      request.mockResolvedValueOnce(summary);
      await act(async () => {
        await hook().download();
      });
      expect(request).toHaveBeenCalledTimes(2);
      expect(trigger).toHaveBeenCalledOnce();
    },
  );

  it('maps a timeout to the retryable failure message', async () => {
    request.mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'));
    await act(async () => {
      await hook().download();
    });
    expect(hook().error).toBe('会议纪要下载失败，请重试');
    expect(hook().pending).toBe(false);
  });

  it.each([
    [401, '当前会话无法下载会议纪要，请检查连接和权限'],
    [403, '当前会话无法下载会议纪要，请检查连接和权限'],
    [422, '转写内容超出可生成会议总结的长度'],
  ])('presents HTTP %i with a recoverable message', async (status, message) => {
    request.mockRejectedValue(new MeetingSummaryError(status));
    await act(async () => {
      await hook().download();
    });
    expect(hook().error).toBe(message);
    expect(hook().pending).toBe(false);
  });

  it('keeps the action locked with generating progress for 429 summary_in_progress', async () => {
    vi.useFakeTimers();
    request.mockRejectedValueOnce(new MeetingSummaryError(429, 'summary_in_progress'));
    await act(async () => {
      await hook().download();
    });
    expect(hook().pending).toBe(true);
    expect(hook().error).toBe('');
    request.mockResolvedValueOnce(summary);
    await act(async () => {
      await hook().download();
    });
    expect(request).toHaveBeenCalledOnce();

    act(() => {
      vi.advanceTimersByTime(REMOTE_SUMMARY_LOCK_MS);
    });
    expect(hook().pending).toBe(false);
    expect(hook().error).toBe('会议总结正在生成中，请稍后重试');
    await act(async () => {
      await hook().download();
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(trigger).toHaveBeenCalledOnce();
  });

  it('drops a late response after the room session changes', async () => {
    const pending = deferred<typeof summary>();
    request.mockReturnValue(pending.promise);
    let first: Promise<void>;
    act(() => {
      first = hook().download();
    });
    mockState.session.currentRoom.sid = 'other-room';
    renderHook();
    await act(async () => {
      pending.resolve(summary);
      await first!;
    });
    expect(trigger).not.toHaveBeenCalled();
  });
});
