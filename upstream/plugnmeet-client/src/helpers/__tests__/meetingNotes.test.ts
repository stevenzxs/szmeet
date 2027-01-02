import { describe, expect, it, vi } from 'vitest';

vi.mock('../../store', () => ({
  store: { getState: () => ({ session: { currentRoom: { metadata: undefined } } }) },
}));
import {
  extractMeetingNotesEnabledFromRaw,
  resolveMeetingNotesEnabled,
} from '../meetingNotes';

describe('meetingNotes availability resolver', () => {
  it('defaults to enabled when the flag is absent or malformed', () => {
    expect(resolveMeetingNotesEnabled(undefined)).toBe(true);
    expect(resolveMeetingNotesEnabled(null)).toBe(true);
    expect(resolveMeetingNotesEnabled({})).toBe(true);
    expect(resolveMeetingNotesEnabled({ roomFeatures: { insightsFeatures: {} } })).toBe(true);
    expect(resolveMeetingNotesEnabled('not-an-object')).toBe(true);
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

  it('extracts the raw JSON flag before schema parsing so unknown fields survive', () => {
    expect(extractMeetingNotesEnabledFromRaw('{"meetingNotesEnabled":false}')).toBe(false);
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
