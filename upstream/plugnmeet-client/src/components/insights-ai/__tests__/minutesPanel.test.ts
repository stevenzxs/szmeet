import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import MinutesPanel from '../minutesPanel';

const { mockState, dispatch } = vi.hoisted(() => ({
  mockState: {
    minutesPanel: {
      items: [
        { kind: 'transcript', completedText: '你好世界！', partialText: '第二句' },
        {
          kind: 'summary',
          id: 'one',
          seq: 1,
          expanded: true,
          text: '真实总结内容',
          start_time: '2026-10-01T00:00:00Z',
          end_time: '2026-10-01T00:05:00Z',
        },
      ],
      error: '',
      actual: { transcription_enabled: true, summarization_enabled: true },
      optimistic: undefined,
    },
    session: {
      currentRoom: { metadata: { roomFeatures: {} } },
      currentUser: { metadata: { isAdmin: true } },
    },
  },
  dispatch: vi.fn(),
}));

const handlers = vi.hoisted(() => new Map<string, () => void>());
vi.mock('../../../store', () => ({
  useAppDispatch: () => dispatch,
  useAppSelector: (selector: (state: typeof mockState) => unknown) => selector(mockState),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback: string) => fallback ?? key }),
}));
vi.mock('../../ui/button', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../ui/button')>();
  return {
    ...actual,
    Button: (props: React.ComponentProps<typeof actual.Button>) => {
      if (props['aria-label'] && props.onClick) {
        handlers.set(props['aria-label'], () => props.onClick?.({} as never));
      }
      return React.createElement(actual.Button, props);
    },
  };
});

const render = (onToggleSummary = vi.fn(), canControl = true) =>
  renderToStaticMarkup(
    React.createElement(MinutesPanel, { onToggleSummary, canControl, blocked: false, open: true }),
  );

describe('minutes panel', () => {
  beforeEach(() => {
    handlers.clear();
    dispatch.mockClear();
    mockState.minutesPanel.actual.summarization_enabled = true;
  });

  it('renders a real timeline between icon-only header and footer controls', () => {
    const html = render();
    expect(html).toContain('data-minutes-panel="true"');
    expect(html).toContain('>会议纪要</h3>');
    for (const label of ['下载会议纪要', '关闭会议纪要', '停止会中总结']) {
      expect(html).toMatch(new RegExp(`<button[^>]+aria-label="${label}"[^>]*><svg`));
    }
    expect(html).toMatch(
      /data-minutes-transcript="true"[^>]*>你好世界！<span[^>]*>第二句<\/span><\/p>/,
    );
    expect(html).toMatch(/data-minutes-summary-card="true".*aria-expanded="true".*真实总结内容/);
    expect(html).not.toMatch(/会议概览|行动项|启用会议摘要|AI 洞察观点/);
  });

  it('sends only the summary callback when the footer is clicked', () => {
    const toggle = vi.fn();
    render(toggle);
    // Radix clears its browser timer when clicking the tooltip trigger.
    vi.stubGlobal('window', { clearTimeout });
    try {
      handlers.get('停止会中总结')?.();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(toggle).toHaveBeenCalledOnce();
    expect(dispatch).not.toHaveBeenCalled();
    mockState.minutesPanel.actual.summarization_enabled = false;
    expect(render()).toContain('aria-label="启动会中总结"');
  });

  it('keeps the summary control disabled for read-only attendees', () => {
    expect(render(vi.fn(), false)).toMatch(
      /<button(?=[^>]*disabled)(?=[^>]*data-minutes-summary-toggle)[^>]*>/,
    );
  });
});
