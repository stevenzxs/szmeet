// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { UnknownAction } from '@reduxjs/toolkit';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import en from '../../../assets/locales/en/translation.json';
import zhCn from '../../../assets/locales/zh-CN/translation.json';
import minutesReducer, {
  addMinutesCards,
  addMinutesTranscript,
  setActualMinutesFlags,
  setOptimisticMinutesFlags,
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
let onToggleTranscription: Mock<(enabled: boolean) => void>;

const renderPanel = (canControl = true, overrides?: { blocked?: boolean; open?: boolean }) => {
  act(() => {
    root.render(
      React.createElement(MinutesPanel, {
        onToggleSummary,
        onToggleTranscription,
        canControl,
        blocked: overrides?.blocked ?? false,
        open: overrides?.open ?? true,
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

const installGeometry = (
  el: HTMLElement,
  clientHeight: number,
  naturalScrollHeight: () => number,
) => {
  let scrollTop = 0;
  Object.defineProperty(el, 'clientHeight', {
    configurable: true,
    get: () => clientHeight,
  });
  Object.defineProperty(el, 'scrollHeight', {
    configurable: true,
    get: () => {
      const inlinePad = parseFloat(el.style.paddingBottom || '0');
      return naturalScrollHeight() + (Number.isFinite(inlinePad) ? inlinePad : 0);
    },
  });
  Object.defineProperty(el, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => {
      const max = Math.max(
        0,
        naturalScrollHeight() + (parseFloat(el.style.paddingBottom || '0') || 0) - clientHeight,
      );
      scrollTop = Math.max(0, Math.min(value, max));
    },
  });
};

const appendFinal = (text: string, speaker: string, id: string) => {
  mockState.minutesPanel = minutesReducer(
    mockState.minutesPanel,
    addMinutesTranscript({ text, isPartial: false, fromUserName: speaker, fromUserId: id }),
  );
};

describe('minutes panel', () => {
  beforeEach(() => {
    mockState.minutesPanel = seedTimeline();
    onToggleSummary = vi.fn();
    onToggleTranscription = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    dispatch.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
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
    expect(panel.textContent).not.toMatch(/会议概览|行动项|启用会议摘要|AI 洞察观点|转写未开启/);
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

    mockState.minutesPanel = minutesReducer(mockState.minutesPanel, toggleMinutesCard('card-1'));
    renderPanel();
    const collapsedCard = container.querySelector('[data-minutes-summary-card="true"]')!;
    expect(
      collapsedCard.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded'),
    ).toBe('false');
    expect(collapsedCard.querySelector('.markdown-content')).toBeNull();
  });

  it('renders transcript segments with 显示名(用户ID):  prefix, ASR punctuation and no Chinese-internal spaces', () => {
    renderPanel();
    const segments = Array.from(container.querySelectorAll('[data-minutes-transcript="true"]'));
    expect(segments).toHaveLength(2);
    expect(segments[0].textContent).toBe('管理员(u-15-aaa): 大家好！今天我们讨论，');
    expect(segments[1].textContent).toBe('张三(u-15-bbb): 好的没问题。');
    for (const seg of segments) {
      expect(seg.querySelector('br')).toBeNull();
      expect(seg.textContent).not.toContain('\n');
      expect(seg.textContent).toMatch(/^[^()]+\([^()]+\): /);
      expect(seg.textContent).not.toMatch(/[一-龥。，、！？；：]\s+[一-龥]/);
      expect(seg.textContent).toMatch(/[。！？]/);
    }
  });

  it('exports downloaded Markdown with ## 会中总结 (...), speaker prefixes, punctuation and clean Chinese spacing', async () => {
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
    expect(text).toContain('管理员(u-15-aaa): 大家好！今天我们讨论，');
    expect(text).toContain('张三(u-15-bbb): 好的没问题。');
    const transcriptLines = text.split('\n\n').filter((line) => line.includes('): '));
    expect(transcriptLines.length).toBeGreaterThanOrEqual(2);
    for (const line of transcriptLines) {
      expect(line).not.toMatch(/[一-龥。，、！？；：]\s+[一-龥]/);
      expect(line).not.toContain('\n');
    }
  });

  it('keeps the footer summary control pure icon with summary-only callback', () => {
    renderPanel();
    const summaryBtn = container.querySelector<HTMLButtonElement>(
      'button[data-minutes-summary-toggle]',
    )!;
    expect(summaryBtn.textContent).toBe('');
    expect(summaryBtn.querySelector('svg')).not.toBeNull();
    expect(summaryBtn.getAttribute('aria-label')).toBe('停止会中总结');

    act(() => {
      summaryBtn.click();
    });
    expect(onToggleSummary).toHaveBeenCalledOnce();
    expect(onToggleTranscription).not.toHaveBeenCalled();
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

  it('renders transcription switch and summary 开/关 statuses bound to optimistic ?? actual flags', () => {
    renderPanel();
    const panel = container.querySelector('[data-minutes-panel="true"]')!;
    const footer = panel.querySelector('footer')!;
    expect(footer).not.toBeNull();

    const switchEl = footer.querySelector<HTMLButtonElement>(
      'button[data-minutes-transcription-toggle]',
    )!;
    expect(switchEl).not.toBeNull();
    expect(switchEl.getAttribute('role')).toBe('switch');
    expect(switchEl.getAttribute('aria-checked')).toBe('true');
    expect(switchEl.getAttribute('aria-label')).toBe('字幕开关');
    expect(switchEl.disabled).toBe(false);
    expect(footer.textContent).toContain('字幕');
    expect(footer.textContent).toContain('会中总结');
    expect(footer.querySelector('[data-minutes-transcription-status]')?.textContent).toBe('开');
    expect(footer.querySelector('[data-minutes-summary-status]')?.textContent).toBe('开');

    // Optimistic state wins over stale actual for both flags.
    mockState.minutesPanel = minutesReducer(
      mockState.minutesPanel,
      setOptimisticMinutesFlags({
        running: false,
        transcription_enabled: false,
        summarization_enabled: true,
      }),
    );
    mockState.minutesPanel = minutesReducer(
      mockState.minutesPanel,
      setActualMinutesFlags({
        running: true,
        transcription_enabled: true,
        summarization_enabled: false,
      }),
    );
    renderPanel();
    expect(switchEl.getAttribute('aria-checked')).toBe('false');
    expect(footer.querySelector('[data-minutes-transcription-status]')?.textContent).toBe('关');
    expect(footer.querySelector('[data-minutes-summary-status]')?.textContent).toBe('开');
    expect(
      footer.querySelector('button[data-minutes-summary-toggle]')?.getAttribute('aria-label'),
    ).toBe('停止会中总结');

    // Optimistic summary off while actual summary on.
    mockState.minutesPanel = minutesReducer(
      mockState.minutesPanel,
      setOptimisticMinutesFlags({
        running: false,
        transcription_enabled: true,
        summarization_enabled: false,
      }),
    );
    renderPanel();
    expect(switchEl.getAttribute('aria-checked')).toBe('true');
    expect(footer.querySelector('[data-minutes-transcription-status]')?.textContent).toBe('开');
    expect(footer.querySelector('[data-minutes-summary-status]')?.textContent).toBe('关');
    expect(
      footer.querySelector('button[data-minutes-summary-toggle]')?.getAttribute('aria-label'),
    ).toBe('启动会中总结');
  });

  it('calls onToggleTranscription with next boolean on switch click without closing panel or touching summary callback', () => {
    renderPanel();
    const switchEl = container.querySelector<HTMLButtonElement>(
      'button[data-minutes-transcription-toggle]',
    )!;

    act(() => {
      switchEl.click();
    });
    expect(onToggleTranscription).toHaveBeenCalledTimes(1);
    expect(onToggleTranscription).toHaveBeenLastCalledWith(false);
    expect(onToggleSummary).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();

    mockState.minutesPanel = minutesReducer(
      mockState.minutesPanel,
      setActualMinutesFlags({
        running: true,
        transcription_enabled: false,
        summarization_enabled: true,
      }),
    );
    renderPanel();
    expect(switchEl.getAttribute('aria-checked')).toBe('false');
    act(() => {
      switchEl.click();
    });
    expect(onToggleTranscription).toHaveBeenCalledTimes(2);
    expect(onToggleTranscription).toHaveBeenLastCalledWith(true);
  });

  it('disables both footer controls for read-only attendees and disables transcription switch for E2EE blocked rooms', () => {
    renderPanel(false);
    expect(
      container.querySelector<HTMLButtonElement>('button[data-minutes-transcription-toggle]')!
        .disabled,
    ).toBe(true);
    expect(
      container.querySelector<HTMLButtonElement>('button[data-minutes-summary-toggle]')!.disabled,
    ).toBe(true);

    renderPanel(true, { blocked: true });
    const switchBlocked = container.querySelector<HTMLButtonElement>(
      'button[data-minutes-transcription-toggle]',
    )!;
    expect(switchBlocked.disabled).toBe(true);
    act(() => {
      switchBlocked.click();
    });
    expect(onToggleTranscription).not.toHaveBeenCalled();
  });

  it('keeps root flex column with shrink-0 footer and min-h-0 flex-1 overflow-y-auto content without scroll anchoring', () => {
    renderPanel();
    const rootEl = container.querySelector<HTMLElement>('[data-minutes-panel="true"]')!;
    const content = container.querySelector<HTMLElement>('[data-minutes-content="true"]')!;
    const footer = rootEl.querySelector('footer')!;
    expect(rootEl.className).toContain('flex');
    expect(rootEl.className).toContain('flex-col');
    expect(rootEl.className).toContain('min-h-0');
    expect(content.className).toContain('min-h-0');
    expect(content.className).toContain('flex-1');
    expect(content.className).toContain('overflow-y-auto');
    expect(content.className).toContain('[overflow-anchor:none]');
    expect(footer.className).toContain('shrink-0');
  });

  it('pauses bottom-following after manual scroll up (>40px) and resumes when back near bottom (<=40px)', () => {
    const clientHeight = 160;
    let naturalHeight = 300 + mockState.minutesPanel.items.length * 50;
    renderPanel(true, { open: false });
    const content = container.querySelector<HTMLElement>('[data-minutes-content="true"]')!;
    installGeometry(content, clientHeight, () => naturalHeight);

    renderPanel(true, { open: true });
    expect(content.scrollTop).toBe(naturalHeight - clientHeight);

    // User scrolls up beyond the 40px threshold, then a new ASR final arrives.
    content.scrollTop = 100;
    act(() => {
      content.dispatchEvent(new Event('scroll'));
    });
    naturalHeight += 50;
    appendFinal('新的转写内容。', '李四', 'u-new-1');
    renderPanel(true, { open: true });
    expect(content.scrollTop).toBe(100);
    expect(naturalHeight - clientHeight - content.scrollTop).toBeGreaterThan(20);

    // A second update while still scrolled up also leaves scrollTop untouched.
    naturalHeight += 50;
    appendFinal('第二条转写。', '李四', 'u-new-2');
    renderPanel(true, { open: true });
    expect(content.scrollTop).toBe(100);

    // User returns within 40px of bottom -> following resumes on next update.
    content.scrollTop = naturalHeight - clientHeight - 20;
    act(() => {
      content.dispatchEvent(new Event('scroll'));
    });
    naturalHeight += 50;
    appendFinal('恢复跟随。', '李四', 'u-new-3');
    renderPanel(true, { open: true });
    expect(content.scrollTop).toBe(naturalHeight - clientHeight);

    // And subsequent updates stay pinned to bottom (TC-MI-002 behavior).
    naturalHeight += 50;
    appendFinal('继续吸底。', '李四', 'u-new-4');
    renderPanel(true, { open: true });
    expect(content.scrollTop).toBe(naturalHeight - clientHeight);
  });

  it('pauses following immediately on upward wheel before the next scroll event arrives', () => {
    const clientHeight = 160;
    let naturalHeight = 500;
    renderPanel(true, { open: false });
    const content = container.querySelector<HTMLElement>('[data-minutes-content="true"]')!;
    installGeometry(content, clientHeight, () => naturalHeight);
    renderPanel(true, { open: true });
    expect(content.scrollTop).toBe(naturalHeight - clientHeight);

    // Wheel up: native scrollTop has not moved yet and no scroll event dispatched.
    act(() => {
      content.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }));
    });
    naturalHeight += 60;
    appendFinal('滚轮刚触发时的转写。', '张三', 'u-wheel');
    renderPanel(true, { open: true });
    expect(content.scrollTop).toBe(naturalHeight - 60 - clientHeight);

    // Once scroll event lands >40px from bottom, following stays paused.
    content.scrollTop = 40;
    act(() => {
      content.dispatchEvent(new Event('scroll'));
    });
    expect(naturalHeight - clientHeight - content.scrollTop).toBeGreaterThan(40);
  });

  it('anchors a clicked summary card header (top delta 0) on collapse and expand even while following bottom, across refreshes in the window', () => {
    vi.useFakeTimers();
    const clientHeight = 420;
    const itemHeight = (item: PanelState['items'][number]) =>
      item.kind === 'transcript' ? 60 : 44 + (item.expanded ? 140 : 0);
    const naturalScrollHeight = () =>
      16 + mockState.minutesPanel.items.reduce((sum, it) => sum + itemHeight(it) + 16, 0);

    mockState.minutesPanel = minutesReducer(
      mockState.minutesPanel,
      addMinutesCards([
        {
          id: 'card-2',
          seq: 2,
          text: '第二张卡片正文',
          start_time: '2026-10-01T00:05:00Z',
          end_time: '2026-10-01T00:10:00Z',
        },
      ]),
    );

    renderPanel(true, { open: false });
    const content = container.querySelector<HTMLElement>('[data-minutes-content="true"]')!;
    installGeometry(content, clientHeight, naturalScrollHeight);
    renderPanel(true, { open: true });

    // Start pinned to the bottom so collapse would otherwise pull scrollTop to new maxScroll.
    expect(content.scrollTop).toBe(naturalScrollHeight() - clientHeight);
    expect(content.scrollTop).toBeGreaterThan(0);

    const allCards = Array.from(container.querySelectorAll('[data-minutes-summary-card="true"]'));
    const lastCard = allCards[allCards.length - 1];
    const header = lastCard.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(lastCard.querySelector('.markdown-content')).not.toBeNull();

    const docTopOfHeader = () => {
      const sections = Array.from(content.querySelectorAll('[data-minutes-summary-card="true"]'));
      const targetIdx = sections.indexOf(lastCard as Element);
      let seen = -1;
      let offset = 16;
      for (const it of mockState.minutesPanel.items) {
        if (it.kind === 'summary') {
          seen += 1;
          if (seen === targetIdx) return offset;
        }
        offset += itemHeight(it) + 16;
      }
      return offset;
    };
    const rectSpy = vi
      .spyOn(header, 'getBoundingClientRect')
      .mockImplementation(() => ({ top: docTopOfHeader() - content.scrollTop }) as DOMRect);

    const topBefore = header.getBoundingClientRect().top;
    const naturalBefore = naturalScrollHeight();

    dispatch.mockImplementation((action: UnknownAction) => {
      mockState.minutesPanel = minutesReducer(mockState.minutesPanel, action);
      renderPanel(true, { open: true });
      return action;
    });

    act(() => {
      header.click();
    });

    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(lastCard.querySelector('.markdown-content')).toBeNull();
    expect(naturalScrollHeight()).toBeLessThan(naturalBefore);
    // Header viewport position stays fixed (within 6px, target 0px).
    expect(Math.abs(header.getBoundingClientRect().top - topBefore)).toBeLessThanOrEqual(6);
    expect(header.getBoundingClientRect().top).toBe(topBefore);

    // Status/poll-driven store updates and partial ASR refreshes within 1s must not pull header down.
    mockState.minutesPanel = minutesReducer(
      mockState.minutesPanel,
      setActualMinutesFlags({
        running: true,
        transcription_enabled: true,
        summarization_enabled: true,
      }),
    );
    renderPanel(true, { open: true });
    expect(header.getBoundingClientRect().top).toBe(topBefore);

    act(() => {
      vi.advanceTimersByTime(500);
    });
    appendFinal('窗口内少量迟到转写。', '王五', 'u-late');
    renderPanel(true, { open: true });
    expect(header.getBoundingClientRect().top).toBe(topBefore);

    // Expand again -> header still does not jump, node identity preserved (stable key).
    act(() => {
      header.click();
    });
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(lastCard.querySelector('.markdown-content')).not.toBeNull();
    expect(header.getBoundingClientRect().top).toBe(topBefore);
    rectSpy.mockRestore();
  });

  it('keeps a collapsed header anchored when user is scrolled away from bottom (following=false)', () => {
    const clientHeight = 200;
    const itemHeight = (item: PanelState['items'][number]) =>
      item.kind === 'transcript' ? 60 : 44 + (item.expanded ? 140 : 0);
    const naturalScrollHeight = () =>
      16 + mockState.minutesPanel.items.reduce((sum, it) => sum + itemHeight(it) + 16, 0);

    renderPanel(true, { open: false });
    const content = container.querySelector<HTMLElement>('[data-minutes-content="true"]')!;
    installGeometry(content, clientHeight, naturalScrollHeight);
    renderPanel(true, { open: true });

    content.scrollTop = 40;
    act(() => {
      content.dispatchEvent(new Event('scroll'));
    });

    const header = container.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    vi.spyOn(header, 'getBoundingClientRect').mockImplementation(
      () => ({ top: 60 - content.scrollTop }) as DOMRect,
    );
    const topBefore = header.getBoundingClientRect().top;

    dispatch.mockImplementation((action: UnknownAction) => {
      mockState.minutesPanel = minutesReducer(mockState.minutesPanel, action);
      renderPanel(true, { open: true });
      return action;
    });
    act(() => {
      header.click();
    });
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(header.getBoundingClientRect().top).toBe(topBefore);
  });

  it('keeps the summary control disabled for read-only attendees', () => {
    renderPanel(false);
    const btn = container.querySelector<HTMLButtonElement>('button[data-minutes-summary-toggle]')!;
    expect(btn.disabled).toBe(true);
  });
});

describe('minutes i18n entries', () => {
  it('zh-CN uses 会中总结/字幕/开/关 and keeps en key structure in sync', () => {
    expect(zhCn.productRoom.minutes.summaryCardTitle).toBe('会中总结');
    expect(zhCn.productRoom.minutes.transcriptionLabel).toBe('字幕');
    expect(zhCn.productRoom.minutes.stateOn).toBe('开');
    expect(zhCn.productRoom.minutes.stateOff).toBe('关');
    expect(JSON.stringify(zhCn.productRoom.minutes)).not.toContain('阶段总结');
    expect(Object.keys(zhCn.productRoom.minutes).sort()).toEqual(
      Object.keys(en.productRoom.minutes).sort(),
    );
    expect(typeof en.productRoom.minutes.summaryCardTitle).toBe('string');
    expect(en.productRoom.minutes.summaryCardTitle.length).toBeGreaterThan(0);
    expect(en.productRoom.minutes.transcriptionLabel.length).toBeGreaterThan(0);
  });
});
