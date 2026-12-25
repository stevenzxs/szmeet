import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import RecordingIcon from '../recording';

/*
 * UI-20261225-01 (TC-MR-001): the header REC button tooltip must open
 * downward. RecordingIcon gains an optional `tooltipPlacement` prop
 * (default 'top' keeps every other usage unchanged); the header passes
 * 'bottom' and common.css scopes the downward geometry to #main-header so
 * the footer tooltips keep popping upward.
 *
 * UI-20261225-02 (TC-MU-001): the header REC button no longer renders any
 * visible text tooltip at all. RecordingIcon gains an optional `hideTooltip`
 * prop (default false keeps every other usage unchanged); the header passes
 * `hideTooltip` instead of `tooltipPlacement="bottom"` — no `has-tooltip`
 * class and no `.tooltip` span in the DOM, while `aria-label` and the click
 * logic stay intact.
 */

const mockEnv = {
  state: {
    session: {
      isActiveRecording: false,
      userDeviceType: 'desktop',
      currentUser: {
        userId: 'user-1',
        name: 'Tester',
        metadata: { isAdmin: true },
      },
      currentRoom: {
        metadata: {
          roomFeatures: {
            recordingFeatures: { isAllow: true },
          },
        },
      },
    },
  },
};

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('../../../../store', () => ({
  store: {
    getState: () => mockEnv.state,
  },
  useAppDispatch: () => vi.fn(),
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockEnv.state),
}));

vi.mock('../../../../store/slices/roomSettingsSlice', () => ({
  addUserNotification: vi.fn(),
}));

vi.mock('../recording/useLocalRecording', () => ({
  default: () => ({
    hasError: false,
    recordingEvent: null,
    startRecording: vi.fn(),
    stopRecording: vi.fn(),
    resetError: vi.fn(),
  }),
}));

vi.mock('../recording/useCloudRecording', () => ({
  default: () => ({
    hasError: false,
    resetError: vi.fn(),
    startRecording: vi.fn(),
    stopRecording: vi.fn(),
  }),
}));

vi.mock('../recording/recordingModal', () => ({
  default: () => null,
}));

const renderRecording = (props?: {
  tooltipPlacement?: 'top' | 'bottom';
  hideTooltip?: boolean;
}): string => renderToStaticMarkup(React.createElement(RecordingIcon, props));

const commonCss = readFileSync(join(import.meta.dirname, '../../../../styles/common.css'), 'utf8');

describe('RecordingIcon tooltip placement (UI-20261225-01)', () => {
  beforeEach(() => {
    mockEnv.state.session.isActiveRecording = false;
    mockEnv.state.session.userDeviceType = 'desktop';
    mockEnv.state.session.currentUser.metadata = { isAdmin: true };
    mockEnv.state.session.currentRoom.metadata.roomFeatures = {
      recordingFeatures: { isAllow: true },
    };
  });

  it('keeps the default upward tooltip for footer usage (no placement prop)', () => {
    const html = renderRecording();

    expect(html).toContain('has-tooltip');
    expect(html).toContain('<span class="tooltip">footer.icons.start-recording</span>');
    expect(html).not.toContain('tooltip-bottom');
    expect(html).toContain('aria-label="footer.icons.start-recording"');
  });

  it('adds tooltip-bottom class when tooltipPlacement="bottom"', () => {
    const html = renderRecording({ tooltipPlacement: 'bottom' });

    expect(html).toContain('has-tooltip');
    expect(html).toContain(
      '<span class="tooltip tooltip-bottom">footer.icons.start-recording</span>',
    );
  });

  it('still hides the tooltip trigger on non-desktop devices with bottom placement', () => {
    mockEnv.state.session.userDeviceType = 'mobile';
    const html = renderRecording({ tooltipPlacement: 'bottom' });

    expect(html).not.toContain('has-tooltip');
    expect(html).toContain(
      '<span class="tooltip tooltip-bottom">footer.icons.start-recording</span>',
    );
  });

  it('renders nothing when recording is not allowed for the user', () => {
    mockEnv.state.session.currentUser.metadata = { isAdmin: false };
    expect(renderRecording({ tooltipPlacement: 'bottom' })).toBe('');
  });

  it('hides the tooltip entirely when hideTooltip is set (UI-20261225-02)', () => {
    const html = renderRecording({ hideTooltip: true });

    // No hover trigger class and no tooltip node at all in the DOM.
    expect(html).not.toContain('has-tooltip');
    expect(html).not.toContain('tooltip');
    // The button keeps its accessible name and stays functional.
    expect(html).toContain('aria-label="footer.icons.start-recording"');
    expect(html).toContain('<button');
  });

  it('hideTooltip wins over tooltipPlacement for the header usage', () => {
    const html = renderRecording({ tooltipPlacement: 'bottom', hideTooltip: true });

    expect(html).not.toContain('has-tooltip');
    expect(html).not.toContain('tooltip');
    expect(html).toContain('aria-label="footer.icons.start-recording"');
  });

  it('keeps the default tooltip for footer usage when hideTooltip is not set', () => {
    const html = renderRecording();

    expect(html).toContain('has-tooltip');
    expect(html).toContain('<span class="tooltip">footer.icons.start-recording</span>');
  });

  it('header mounts RecordingIcon with hideTooltip (UI-20261225-02)', () => {
    const headerSource = readFileSync(
      new URL('../../../header/index.tsx', import.meta.url),
      'utf8',
    );
    expect(headerSource).toContain('<RecordingIcon hideTooltip />');
    expect(headerSource).not.toContain('<RecordingIcon tooltipPlacement="bottom" />');
  });

  it('common.css scopes downward tooltip geometry to #main-header only', () => {
    const bottomRules = commonCss.split('\n').filter((line) => line.includes('.tooltip-bottom'));
    expect(bottomRules.length).toBeGreaterThan(0);
    expect(bottomRules.every((line) => line.trimStart().startsWith('#main-header'))).toBe(true);

    // Downward geometry: below the button by 8px, horizontally centered on it.
    expect(commonCss).toContain('top: calc(100% + 8px)');
    expect(commonCss).toContain('margin-left: -75px');
    // The base .tooltip must keep its upward bottom offset (footer untouched).
    expect(commonCss).toContain('bottom-[52px]');
    // Arrow flips to the top edge pointing up.
    expect(commonCss).toContain('#main-header .tooltip.tooltip-bottom::before');
    expect(commonCss).toContain('top: -6px');
  });
});
