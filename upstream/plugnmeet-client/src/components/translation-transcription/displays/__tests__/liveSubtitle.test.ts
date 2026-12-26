// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TextWithInfo } from '../../../../store/slices/interfaces/speechServices';
import LiveSubtitle from '../liveSubtitle';

const { mockState } = vi.hoisted(() => ({
  mockState: {
    speechServices: {
      selectedSubtitleLang: 'zh-CN',
      subtitleFontSize: 14,
      finalText: undefined as TextWithInfo | undefined,
      interimText: undefined as TextWithInfo | undefined,
      lastFinalTexts: [] as TextWithInfo[],
    },
  },
}));

vi.hoisted(() => {
  (globalThis as Record<string, unknown>).IS_PRODUCTION = true;
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

vi.mock('../../../../store', () => ({
  useAppSelector: (selector: (state: typeof mockState) => unknown) => selector(mockState),
}));

let container: HTMLDivElement;
let root: Root;

const renderSubtitle = () => {
  act(() => {
    root.render(React.createElement(LiveSubtitle));
  });
};

describe('LiveSubtitle', () => {
  beforeEach(() => {
    mockState.speechServices.finalText = undefined;
    mockState.speechServices.interimText = undefined;
    mockState.speechServices.selectedSubtitleLang = 'zh-CN';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('renders Chinese final and interim text together without a hardcoded space and keeps bottom-4 anchor', () => {
    mockState.speechServices.finalText = { id: 'f1', time: '10:00', from: '', text: '大家好。' };
    mockState.speechServices.interimText = { id: 'i1', time: '10:01', from: '', text: '我们继续' };
    renderSubtitle();

    const sub = container.querySelector('.sub-title')!;
    expect(sub).not.toBeNull();
    expect(sub.className).toContain('bottom-4');
    expect(sub.textContent).toBe('大家好。我们继续');
    expect(sub.textContent).not.toMatch(/[一-龥。，、！？；：]\s+[一-龥]/);
  });

  it('keeps a single space between English final and interim words', () => {
    mockState.speechServices.finalText = { id: 'f1', time: '10:00', from: '', text: 'hello' };
    mockState.speechServices.interimText = { id: 'i1', time: '10:01', from: '', text: 'world' };
    renderSubtitle();

    expect(container.querySelector('.sub-title')?.textContent).toBe('hello world');
  });
});
