import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import RoomAvOnlyStage, { isRoomAvOnlyMode } from '../roomAvOnlyStage';

/*
 * UI-20261225-03: when the join URL carries room_av_only=1 (or the legacy
 * recording_variant=media_only), the client renders a pure audio/video
 * stage: a root node with [data-room-av-only], the participant video grid
 * and the audio elements mounted, and none of the meeting chrome (footer,
 * chat textarea, side panels, header). Normal joins are unaffected.
 */

const mockState: any = {
  roomSettings: { columnCameraWidth: '', columnCameraPosition: '' },
  bottomIconsActivity: {},
  session: { currentRoom: { metadata: { roomFeatures: {} } } },
};

vi.mock('../../../store', () => ({
  store: { getState: () => mockState },
  useAppDispatch: () => vi.fn(),
  useAppSelector: (selector: (state: any) => unknown) => selector(mockState),
}));

vi.mock('../../../helpers/livekit/utils', () => ({
  getMediaServerConn: () => ({
    videoSubscribersMap: new Map(),
    audioSubscribersMap: new Map(),
    on: vi.fn(),
    off: vi.fn(),
  }),
}));

vi.mock('../../main-area/hooks/useMainAreaState', () => ({
  useMainAreaState: () => ({ hasVideoSubscribers: true }),
}));

vi.mock('../../media-elements/videos', () => ({
  default: () => React.createElement('div', { 'data-test-videos': '1' }),
}));
vi.mock('../../media-elements/audios', () => ({
  default: () => React.createElement('div', { 'data-test-audios': '1' }),
}));

describe('isRoomAvOnlyMode (UI-20261225-03)', () => {
  it('is true for room_av_only=1 with or without other params', () => {
    expect(isRoomAvOnlyMode('?room_av_only=1')).toBe(true);
    expect(isRoomAvOnlyMode('?access_token=abc.def.ghi&room_av_only=1')).toBe(true);
    expect(isRoomAvOnlyMode('?room_av_only=1&other=2')).toBe(true);
  });

  it('is compatible with recording_variant=media_only', () => {
    expect(isRoomAvOnlyMode('?recording_variant=media_only')).toBe(true);
  });

  it('is false for normal joins and malformed values', () => {
    expect(isRoomAvOnlyMode('')).toBe(false);
    expect(isRoomAvOnlyMode('?access_token=abc')).toBe(false);
    expect(isRoomAvOnlyMode('?room_av_only=0')).toBe(false);
    expect(isRoomAvOnlyMode('?room_av_only=2')).toBe(false);
    expect(isRoomAvOnlyMode('?room_av_only=true')).toBe(false);
  });
});

describe('RoomAvOnlyStage (UI-20261225-03)', () => {
  it('renders a root [data-room-av-only] node with video grid and audio mounted', () => {
    const html = renderToStaticMarkup(React.createElement(RoomAvOnlyStage));

    expect(html).toContain('data-room-av-only="true"');
    expect(html).toContain('data-test-videos="1"');
    expect(html).toContain('data-test-audios="1"');
  });

  it('renders none of the meeting chrome (footer / chat / header)', () => {
    const html = renderToStaticMarkup(React.createElement(RoomAvOnlyStage));

    expect(html).not.toContain('id="main-footer"');
    expect(html).not.toContain('message-textarea');
    expect(html).not.toContain('id="main-header"');
  });

  it('App wires the av-only branch and keeps the normal path untouched', () => {
    const appSource = readFileSync(join(import.meta.dirname, '../index.tsx'), 'utf8');

    expect(appSource).toContain('RoomAvOnlyStage');
    expect(appSource).toContain('isRoomAvOnlyMode(window.location.search)');
    // normal join keeps the full chrome
    expect(appSource).toContain('<Footer />');
    expect(appSource).toContain('<Header />');
  });
});
