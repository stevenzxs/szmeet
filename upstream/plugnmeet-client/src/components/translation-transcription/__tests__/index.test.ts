// @vitest-environment jsdom

import React, { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import TranslationTranscription from '../index';

const { mockState, dispatch } = vi.hoisted(() => ({
  mockState: {
    speechServices: {
      selectedSubtitleLang: 'zh-CN',
      subtitleFontSize: 14,
      finalText: { id: 'f1', time: '10:00', from: '', text: '你好世界。' },
      interimText: undefined,
      lastFinalTexts: [],
      showLocalSubtitles: true,
    },
    session: {
      currentUser: { userId: 'u1', metadata: { isAdmin: true } },
      currentRoom: {
        sid: 'room-sid',
        metadata: {
          roomFeatures: {
            insightsFeatures: {
              transcriptionFeatures: {
                isEnabled: true,
                isAllow: true,
                defaultSubtitleLang: 'zh-CN',
                allowedSpeechUsers: ['u1'],
                allowedSpokenLangs: ['zh-CN'],
              },
            },
          },
        },
      },
    },
  },
  dispatch: vi.fn(),
}));

vi.hoisted(() => {
  (globalThis as Record<string, unknown>).IS_PRODUCTION = true;
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

vi.mock('../../../store', () => ({
  store: { getState: () => mockState, dispatch },
  useAppDispatch: () => dispatch,
  useAppSelector: (selector: (state: typeof mockState) => unknown) => selector(mockState),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../speech-settings-modal', () => ({
  default: () => null,
}));
vi.mock('../../../store/slices/speechServicesSlice', () => ({
  updateSelectedSubtitleLang: (lang: string) => ({ type: 'speech/updateLang', payload: lang }),
}));
vi.mock('../helpers/useSubtitleSpeechSynthesis', () => ({
  useSubtitleSpeechSynthesis: () => ({ start: vi.fn(), stop: vi.fn() }),
}));
vi.mock('../helpers/apiConnections', () => ({
  getUserTaskStatus: vi.fn(async () => ({ isActive: false, spokenLang: 'zh-CN' })),
  startOrStopUserSession: vi.fn(),
}));
vi.mock('../helpers/supportedLangs', () => ({
  getEffectiveSubtitleLang: () => 'zh-CN',
  supportedTranscriptionLangs: async () => ({}),
  supportedTranslationLangs: async () => ({}),
}));
vi.mock('../displays/history', () => ({
  default: ({ isOpenPopover }: { isOpenPopover: (open: boolean) => void }) => {
    const [open, setOpen] = useState(false);
    useEffect(() => {
      isOpenPopover(open);
    }, [open, isOpenPopover]);
    return React.createElement(
      'div',
      null,
      React.createElement(
        'button',
        { 'data-history-toggle': 'true', onClick: () => setOpen((v) => !v) },
        'toggle',
      ),
      open ? React.createElement('div', { className: 'SpeechHistory' }, '历史记录') : null,
    );
  },
}));

describe('TranslationTranscription live subtitle position with history popover', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('keeps .sub-title at the exact bottom-4 position and classes when .SpeechHistory opens and closes', () => {
    act(() => {
      root.render(React.createElement(TranslationTranscription));
    });

    const subBefore = container.querySelector('.sub-title')!;
    expect(subBefore).not.toBeNull();
    expect(subBefore.textContent).toContain('你好世界。');
    expect(subBefore.className).toContain('bottom-4');
    const liftWrapper = subBefore.closest('.sub-title-wrapper')!.parentElement as HTMLElement;
    const subClassBefore = subBefore.getAttribute('class');
    const liftClassBefore = liftWrapper.getAttribute('class');

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-history-toggle]')!.click();
    });

    expect(container.querySelector('.SpeechHistory')).not.toBeNull();
    const subOpen = container.querySelector('.sub-title')!;
    expect(subOpen).not.toBeNull();
    expect(subOpen.textContent).toContain('你好世界。');
    expect(subOpen.getAttribute('class')).toBe(subClassBefore);
    expect(liftWrapper.getAttribute('class')).toBe(liftClassBefore);
    expect(liftWrapper.className).not.toContain('translate-y-');
    expect(subOpen.className).toContain('bottom-4');

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-history-toggle]')!.click();
    });

    expect(container.querySelector('.SpeechHistory')).toBeNull();
    const subClosed = container.querySelector('.sub-title')!;
    expect(subClosed.textContent).toContain('你好世界。');
    expect(subClosed.getAttribute('class')).toBe(subClassBefore);
    expect(liftWrapper.getAttribute('class')).toBe(liftClassBefore);
  });
});
