// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../store', () => ({
  store: { getState: () => ({ session: { currentRoom: { metadata: undefined } } }) },
}));
import {
  captureMeetingNotesEnabledFromResponse,
  clearMeetingNotesResponseHints,
  extractMeetingNotesEnabledFromRaw,
  isMeetingNotesEnabled,
  normalizeMeetingNotesFlag,
  rememberMeetingNotesEnabledForToken,
  resolveMeetingNotesEnabled,
} from '../meetingNotes';

beforeEach(() => {
  clearMeetingNotesResponseHints();
  window.history.replaceState({}, '', '/?access_token=token-1');
});

describe('meetingNotes availability resolver', () => {
  it('defaults to enabled when the flag is absent or malformed', () => {
    expect(resolveMeetingNotesEnabled(undefined)).toBe(true);
    expect(resolveMeetingNotesEnabled(null)).toBe(true);
    expect(resolveMeetingNotesEnabled({})).toBe(true);
    expect(resolveMeetingNotesEnabled({ roomFeatures: { insightsFeatures: {} } })).toBe(true);
    expect(resolveMeetingNotesEnabled('not-an-object')).toBe(true);
    expect(isMeetingNotesEnabled()).toBe(true);
  });

  it('honors explicit true/false at documented metadata locations', () => {
    expect(resolveMeetingNotesEnabled({ meetingNotesEnabled: false })).toBe(false);
    expect(resolveMeetingNotesEnabled({ meetingNotesEnabled: true })).toBe(true);
    expect(
      resolveMeetingNotesEnabled({ roomFeatures: { insightsFeatures: { meetingNotesEnabled: false } } }),
    ).toBe(false);
    expect(resolveMeetingNotesEnabled({ roomFeatures: { meetingNotes: { enabled: false } } })).toBe(
      false,
    );
    expect(resolveMeetingNotesEnabled({ meetingNotes: { provider: 'off' } })).toBe(false);
    expect(resolveMeetingNotesEnabled({ meeting_notes_enabled: false })).toBe(false);
  });

  it('supports protobuf extraData string values and top-level string values', () => {
    expect(
      resolveMeetingNotesEnabled({ extraData: { meetingNotesEnabled: 'false' } }),
    ).toBe(false);
    expect(resolveMeetingNotesEnabled({ extraData: { meetingNotesEnabled: 'true' } })).toBe(true);
    expect(resolveMeetingNotesEnabled({ meetingNotesEnabled: 'false' })).toBe(false);
    expect(resolveMeetingNotesEnabled({ meetingNotesEnabled: 'true' })).toBe(true);
    expect(
      resolveMeetingNotesEnabled({ metadata: { extraData: { meetingNotesEnabled: 'false' } } }),
    ).toBe(false);
    expect(normalizeMeetingNotesFlag(' FALSE ')).toBe(false);
    expect(normalizeMeetingNotesFlag('0')).toBe(false);
    expect(normalizeMeetingNotesFlag('TRUE')).toBe(true);
    expect(normalizeMeetingNotesFlag('1')).toBe(true);
    expect(normalizeMeetingNotesFlag('maybe')).toBeUndefined();
  });

  it('extracts the raw JSON flag before schema parsing so unknown fields survive', () => {
    expect(extractMeetingNotesEnabledFromRaw('{"meetingNotesEnabled":false}')).toBe(false);
    expect(extractMeetingNotesEnabledFromRaw('{"meetingNotesEnabled":"false"}')).toBe(false);
    expect(
      extractMeetingNotesEnabledFromRaw(
        JSON.stringify({ extraData: { meetingNotesEnabled: 'false' } }),
      ),
    ).toBe(false);
    expect(
      extractMeetingNotesEnabledFromRaw(
        JSON.stringify({ extraData: { meetingNotesEnabled: 'true' } }),
      ),
    ).toBe(true);
    expect(
      extractMeetingNotesEnabledFromRaw(
        JSON.stringify({ roomFeatures: { insightsFeatures: { meetingNotesEnabled: true } } }),
      ),
    ).toBe(true);
    expect(extractMeetingNotesEnabledFromRaw('{"meetingNotes":{"provider":"off"}}')).toBe(false);
    expect(extractMeetingNotesEnabledFromRaw('{"roomFeatures":{}}')).toBeUndefined();
    expect(extractMeetingNotesEnabledFromRaw('not-json')).toBeUndefined();
  });
});

describe('meetingNotes entry response initial state', () => {
  it('applies quick/join top-level meetingNotesEnabled=false before room metadata arrives', () => {
    const flag = rememberMeetingNotesEnabledForToken('token-1', false);
    expect(flag).toBe(false);
    expect(isMeetingNotesEnabled()).toBe(false);
    expect(sessionStorage.getItem('pnm.meetingNotesEnabled.token-1')).toBe('false');
  });

  it('applies join top-level true and falls back to enabled when absent', () => {
    rememberMeetingNotesEnabledForToken('token-1', true);
    expect(isMeetingNotesEnabled()).toBe(true);
    rememberMeetingNotesEnabledForToken('token-2', undefined);
    expect(isMeetingNotesEnabled()).toBe(true);
  });

  it('keeps effective disabled state when later room metadata has enabled or omits the flag', () => {
    captureMeetingNotesEnabledFromResponse({ status: true, meetingNotesEnabled: false }, 'token-1');
    expect(isMeetingNotesEnabled()).toBe(false);
    expect(isMeetingNotesEnabled({ meetingNotesEnabled: true })).toBe(false);
    expect(isMeetingNotesEnabled({ extraData: { meetingNotesEnabled: 'true' } })).toBe(false);
    expect(isMeetingNotesEnabled({ roomFeatures: {} })).toBe(false);
  });

  it('reads invite-info response top-level flag and disabled still wins over metadata true', () => {
    captureMeetingNotesEnabledFromResponse({
      status: true,
      title: 'room',
      has_password: false,
      is_host: false,
      meetingNotesEnabled: false,
    });
    expect(isMeetingNotesEnabled({ meetingNotesEnabled: true })).toBe(false);
  });

  it('respects a disabled flag encoded on the meeting entry URL', () => {
    window.history.replaceState({}, '', '/?access_token=token-1&meeting_notes_enabled=false');
    expect(isMeetingNotesEnabled({ extraData: { meetingNotesEnabled: 'true' } })).toBe(false);
    expect(isMeetingNotesEnabled()).toBe(false);
  });

  it('metadata explicit false wins over initial enabled response', () => {
    rememberMeetingNotesEnabledForToken('token-1', true);
    expect(isMeetingNotesEnabled({ extraData: { meetingNotesEnabled: 'false' } })).toBe(false);
  });
});
