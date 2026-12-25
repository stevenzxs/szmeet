import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudRecordingVariants } from 'plugnmeet-protocol-js';

import { buildRecordingRadioOptions } from '../recordingModal';
import { RecordingType } from '../IRecording';
import RadioOptions from '../../../../../helpers/ui/radioOptions';

/*
 * UI-20261225-03: the recording dialog becomes a flat list of exactly three
 * options — 云录制：全屏 / 房间视音流录制 / 屏幕录制 — with no group section
 * headings (no 云记录 / 本地录音 labels). Self-hosted rooms (isCloud = false)
 * must also see the media-only (房间视音流录制) option, and the five zh-CN
 * copy values must match the new wording exactly.
 */

const zhCn = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '../../../../../assets/locales/zh-CN/translation.json'),
    'utf8',
  ),
);
const translate = (key: string): string =>
  key.split('.').reduce((acc: any, k) => acc?.[k], zhCn) ?? key;

const mockEnv = {
  state: {
    session: {
      isCloud: false,
      currentRoom: {
        metadata: {
          roomFeatures: {
            recordingFeatures: { isAllow: true, isAllowCloud: true, isAllowLocal: true },
          },
        },
      },
    },
  },
};

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: translate }),
}));

vi.mock('../../../../../store', () => ({
  store: { getState: () => mockEnv.state },
  useAppDispatch: () => vi.fn(),
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockEnv.state),
}));

const baseFeatures: any = {
  isAllow: true,
  isAllowCloud: true,
  isAllowLocal: true,
};

const build = (overrides?: { features?: any; e2ee?: any }) =>
  buildRecordingRadioOptions({
    recordingFeatures: overrides?.features ?? baseFeatures,
    e2eeFeatures: overrides?.e2ee,
    t: translate,
  });

describe('buildRecordingRadioOptions (UI-20261225-03)', () => {
  it('returns exactly three flat options for a self-hosted room', () => {
    const options = build();

    expect(options).toHaveLength(3);
    expect(options.map((o) => o.id)).toEqual(['full-screen', 'media-only', 'local']);
    expect(options.map((o) => o.value)).toEqual([
      CloudRecordingVariants.FULL_SCREEN_CLOUD_RECORDING,
      CloudRecordingVariants.MEDIA_ONLY_CLOUD_RECORDING,
      RecordingType.RECORDING_TYPE_LOCAL,
    ]);
    // the two cloud radio values are the enum numbers 0 and 1
    expect(options[0].value).toBe(0);
    expect(options[1].value).toBe(1);
    expect(options[2].value).toBe('local');
  });

  it('sets no sectionLabel on any option (pure flat list)', () => {
    const options = build();
    options.forEach((o) => expect(o.sectionLabel).toBeUndefined());
  });

  it('uses the new zh-CN labels: 云录制：全屏 / 房间视音流录制 / 屏幕录制', () => {
    const options = build();

    expect(options[0].label).toBe('云录制：全屏');
    expect(options[1].label).toBe('房间视音流录制');
    expect(options[2].label).toBe('屏幕录制');
  });

  it('carries the exact new zh-CN help copy on each option', () => {
    const options = build();

    expect(options[0].helpText).toBe(
      '录制会议房间的完整视图与活动（含参会者画面和所有人的发言音频），集中保存到服务器云端。',
    );
    expect(options[1].helpText).toBe(
      '只录制会议房间内参会者的视频与所有人的音频发言，不录制你的电脑桌面。',
    );
    expect(options[2].helpText).toBe(
      '录制你选择的电脑屏幕或窗口内容并直接保存到你的设备（会录入整个共享屏幕）。为了获得最佳效果，请使用 Google Chrome 浏览器。',
    );
  });

  it('keeps the E2EE self-insert-key block on full-screen with a description', () => {
    const options = build({
      e2ee: { enabledSelfInsertEncryptionKey: true },
    });

    expect(options[0].disabled).toBe(true);
    expect(options[0].description).toBe(
      translate('notifications.cloud-recording-not-supported-self-key'),
    );
    expect(options[0].helpText).toBeUndefined();
  });

  it('keeps the E2EE enabled block on media-only with a description', () => {
    const options = build({ e2ee: { isEnabled: true } });

    expect(options[1].disabled).toBe(true);
    expect(options[1].description).toBe(
      translate('notifications.media-only-recording-not-support-e2ee'),
    );
    expect(options[1].helpText).toBeUndefined();
  });

  it('omits cloud options when cloud recording is not allowed', () => {
    const options = build({
      features: { isAllow: true, isAllowCloud: false, isAllowLocal: true },
    });
    expect(options.map((o) => o.id)).toEqual(['local']);
  });

  it('omits the local option when local recording is not allowed', () => {
    const options = build({
      features: { isAllow: true, isAllowCloud: true, isAllowLocal: false },
    });
    expect(options.map((o) => o.id)).toEqual(['full-screen', 'media-only']);
  });
});

describe('RecordingModal option rendering (UI-20261225-03)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const renderOptions = (options: ReturnType<typeof build>) =>
    renderToStaticMarkup(
      React.createElement(RadioOptions, {
        name: 'recording-type',
        options,
        checked: undefined,
        onChange: () => {},
      }),
    );

  it('renders the three options flat, with help text inside each option block', () => {
    const html = renderOptions(build());

    expect(html.match(/name="recording-type"/g)?.length).toBe(3);
    expect(html).toContain('id="full-screen"');
    expect(html).toContain('id="media-only"');
    expect(html).toContain('id="local"');
    expect(html).toContain('value="0"');
    expect(html).toContain('value="1"');
    expect(html).toContain('value="local"');

    // media-only block mentions 视频, 音频 and 桌面 (black-box contract)
    const start = html.indexOf('id="media-only"');
    const end = html.indexOf('id="local"');
    const mediaOnlyBlock = html.slice(start, end);
    expect(mediaOnlyBlock).toContain('视频');
    expect(mediaOnlyBlock).toContain('音频');
    expect(mediaOnlyBlock).toContain('桌面');
  });

  it('renders no group section headings at all', () => {
    const html = renderOptions(build());

    expect(html).not.toContain('云记录');
    expect(html).not.toContain('本地录音');
    expect(html).not.toContain('此装置');
    // the section heading style is never emitted
    expect(html).not.toContain('font-semibold uppercase');
  });
});
