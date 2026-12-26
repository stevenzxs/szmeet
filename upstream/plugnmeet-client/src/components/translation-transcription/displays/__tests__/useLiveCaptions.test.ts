// @vitest-environment jsdom

import React, { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TextWithInfo } from '../../../../store/slices/interfaces/speechServices';
import { useLiveCaptions } from '../useLiveCaptions';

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
let latest: ReturnType<typeof useLiveCaptions>;
let seq = 0;

const Probe = () => {
  const value = useLiveCaptions();
  useEffect(() => {
    latest = value;
  }, [value]);
  return null;
};

const renderHook = () => {
  act(() => {
    root.render(React.createElement(Probe));
  });
};

const pushFinal = (text: string, from = '张三') => {
  seq += 1;
  mockState.speechServices.finalText = { id: `f-${seq}`, time: '10:00', from, text };
  mockState.speechServices.interimText = undefined;
  renderHook();
};

describe('useLiveCaptions', () => {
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

  it('appends Chinese finals without spaces and preserves ASR punctuation', () => {
    pushFinal('今天天气很好。');
    pushFinal('我们出去散步吧！');
    expect(latest.finalBuffer).toBe('今天天气很好。我们出去散步吧！');
    expect(latest.finalBuffer).not.toMatch(/[一-龥。，、！？；：]\s+[一-龥]/);
  });

  it('keeps single spaces between English words and joins Chinese/Latin directly', () => {
    pushFinal('hello');
    pushFinal('world');
    expect(latest.finalBuffer).toBe('hello world');

    pushFinal('你好');
    expect(latest.finalBuffer).toBe('hello world你好');
  });

  it('trims oversized Chinese buffers by code points without needing spaces', () => {
    pushFinal('测'.repeat(500));
    expect(Array.from(latest.finalBuffer)).toHaveLength(400);
    expect(latest.finalBuffer).toBe('测'.repeat(400));
  });

  it('trims by code point without cutting surrogate pairs', () => {
    pushFinal('😀'.repeat(450));
    expect(Array.from(latest.finalBuffer)).toHaveLength(400);
    expect(latest.finalBuffer).toBe('😀'.repeat(400));
  });

  it('clears the rolling buffer when the speaker changes', () => {
    pushFinal('你好。', 'u1');
    pushFinal('世界。', 'u2');
    expect(latest.finalBuffer).toBe('世界。');
    expect(latest.speaker).toBe('u2');

    mockState.speechServices.interimText = { id: 'i1', time: '10:01', from: 'u1', text: '新的' };
    renderHook();
    expect(latest.finalBuffer).toBe('');
  });
});
