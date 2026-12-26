// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import en from '../../../assets/locales/en/translation.json';
import zhCn from '../../../assets/locales/zh-CN/translation.json';
import minutesReducer, {
  addMinutesCards,
  addMinutesTranscript,
  setActualMinutesFlags,
  toggleMinutesCard,
} from '../../../store/slices/minutesPanelSlice';
import MinutesPanel from '../minutesPanel';

type PanelState = ReturnType<typeof minutesReducer>;

const { mockState, dispatch } = vi.hoisted(() => ({
  mockState: {
    minutesPanel: null as unknown as PanelState,
    session: {
      currentRoom: { metadata: { roomFeatures: {} } },
      currentUser: { metadata: { isAdmin: true } },
    },
  },
  dispatch: vi.fn(),
}));

vi.hoisted(() => {
  (globalThis as Record<string, unknown>).IS_PRODUCTION = true;
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

vi.mock('../../../store', () => ({
  useAppDispatch: () => dispatch,
  useAppSelector: (selector: (state: typeof mockState) => unknown) => selector(mockState),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback?: string) => fallback ?? key }),
}));

let container: HTMLDivElement;
let root: Root;
let onToggleSummary: Mock<() => void>;

const renderPanel = (canControl = true) => {
  act(() => {
    root.render(
      React.createElement(MinutesPanel, {
        onToggleSummary,
        canControl,
        blocked: false,
        open: true,
      }),
    );
  });
};

const seedTimeline = (): PanelState => {
  let state = minutesReducer(
    undefined,
    setActualMinutesFlags({
      running: true,
      transcription_enabled: true,
      summarization_enabled: true,
    }),
  );
  state = minutesReducer(
    state,
    addMinutesTranscript({
      text: '大家好！',
      isPartial: false,
      fromUserName: '管理员',
      fromUserId: 'u-15-aaa',
    }),
  );
  state = minutesReducer(
    state,
    addMinutesTranscript({
      text: '今天我们讨论，',
      isPartial: true,
      fromUserName: '管理员',
      fromUserId: 'u-15-aaa',
    }),
  );
  state = minutesReducer(
    state,
    addMinutesCards([
      {
        id: 'card-1',
        seq: 1,
        text: '**要点**：确认了发布计划\n\n- 负责人张三\n- 下周上线',
        start_time: '2026-10-01T00:00:00Z',
        end_time: '2026-10-01T00:05:00Z',
      },
    ]),
  );
  state = minutesReducer(
    state,
    addMinutesTranscript({
      text: '好的没问题。',
      isPartial: false,
      fromUserName: '张三',
      fromUserId: 'u-15-bbb',
    }),
  );
  return state;
};

describe('minutes panel', () => {
  beforeEach(() => {
    mockState.minutesPanel = seedTimeline();
    onToggleSummary = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    dispatch.mockClear();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('renders a real timeline between icon-only header and footer controls', () => {
    renderPanel();
    const panel = container.querySelector('[data-minutes-panel="true"]')!;
    expect(panel).not.toBeNull();
    expect(panel.querySelector('h3')?.textContent).toBe('会议纪要');
    for (const label of ['下载会议纪要', '关闭会议纪要', '停止会中总结']) {
      const btn = panel.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
      expect(btn).not.toBeNull();
      expect(btn.querySelector('svg')).not.toBeNull();
      expect(btn.textContent).toBe('');
    }
    expect(panel.textContent).not.toMatch(/会议概览|行动项|启用会议摘要|AI 洞察观点/);
  });

  it('labels summary cards 会中总结 and renders markdown with real <strong> and no literal **', () => {
    renderPanel();
    const cards = container.querySelectorAll('[data-minutes-summary-card="true"]');
    expect(cards).toHaveLength(1);
    const card = cards[0];
    const toggleBtn = card.querySelector('button[aria-expanded]')!;
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(toggleBtn.textContent).toBe('会中总结');
    expect(card.textContent).not.toContain('阶段总结');

    const body = card.querySelector('.markdown-content') as HTMLElement;
    expect(body).not.toBeNull();
    const strong = body.querySelector('strong, b');
    expect(strong).not.toBeNull();
    expect(strong?.textContent).toContain('要点');
    expect(body.textContent).not.toContain('**');
    expect(body.textContent).toContain('要点：确认了发布计划');
    expect(body.querySelectorAll('li')).toHaveLength(2);

    // Toggle still dispatches collapse by card id and hides markdown body when collapsed.
    mockState.minutesPanel = minutesReducer(mockState.minutesPanel, toggleMinutesCard('card-1'));
    renderPanel();
    const collapsedCard = container.querySelector('[data-minutes-summary-card="true"]')!;
    expect(
      collapsedCard.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded'),
    ).toBe('false');
    expect(collapsedCard.querySelector('.markdown-content')).toBeNull();
  });

  it('renders transcript segments with 显示名(用户ID):  prefix and space-separated punctuation-free word stream', () => {
    renderPanel();
    const segments = Array.from(container.querySelectorAll('[data-minutes-transcript="true"]'));
    expect(segments).toHaveLength(2);
    expect(segments[0].textContent).toBe('管理员(u-15-aaa): 大家好 今天我们讨论');
    expect(segments[1].textContent).toBe('张三(u-15-bbb): 好的没问题');
    for (const seg of segments) {
      expect(seg.querySelector('br')).toBeNull();
      expect(seg.textContent).toMatch(/^[^()]+\([^()]+\): [\p{L}\p{N} ]+$/u);
    }
  });

  it('exports downloaded Markdown with ## 会中总结 (...) and speaker-prefixed transcripts', async () => {
    let exported: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      exported = obj as Blob;
      return 'blob:minutes-test';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    renderPanel();
    container.querySelector<HTMLButtonElement>('button[aria-label="下载会议纪要"]')!.click();

    expect(clickSpy).toHaveBeenCalledOnce();
    expect(exported).toBeDefined();
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(exported!);
    });
    expect(text).toContain('# 会议纪要');
    expect(text).toMatch(/## 会中总结 \([^\n]+\)/);
    expect(text).not.toContain('阶段总结');
    expect(text).toContain('管理员(u-15-aaa): 大家好');
    expect(text).toContain('张三(u-15-bbb): 好的没问题');
  });

  it('sends only the summary callback when the footer is clicked', () => {
    renderPanel();
    act(() => {
      container.querySelector<HTMLButtonElement>('button[data-minutes-summary-toggle]')!.click();
    });
    expect(onToggleSummary).toHaveBeenCalledOnce();
    expect(dispatch).not.toHaveBeenCalled();

    mockState.minutesPanel = minutesReducer(
      mockState.minutesPanel,
      setActualMinutesFlags({
        running: true,
        transcription_enabled: true,
        summarization_enabled: false,
      }),
    );
    renderPanel();
    expect(
      container.querySelector('button[data-minutes-summary-toggle]')?.getAttribute('aria-label'),
    ).toBe('启动会中总结');
  });

  it('keeps the summary control disabled for read-only attendees', () => {
    renderPanel(false);
    const btn = container.querySelector<HTMLButtonElement>('button[data-minutes-summary-toggle]')!;
    expect(btn.disabled).toBe(true);
  });
});

describe('minutes i18n entries', () => {
  it('zh-CN uses 会中总结 for summary card title without stale 阶段总结 and keeps en key structure in sync', () => {
    expect(zhCn.productRoom.minutes.summaryCardTitle).toBe('会中总结');
    expect(JSON.stringify(zhCn.productRoom.minutes)).not.toContain('阶段总结');
    expect(Object.keys(zhCn.productRoom.minutes).sort()).toEqual(
      Object.keys(en.productRoom.minutes).sort(),
    );
    expect(typeof en.productRoom.minutes.summaryCardTitle).toBe('string');
    expect(en.productRoom.minutes.summaryCardTitle.length).toBeGreaterThan(0);
  });
});
