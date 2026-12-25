import { describe, expect, it } from 'vitest';
import {
  buildMeetingLink,
  canDownloadOwnRecording,
  canDownloadRecording,
  combineLocalDateTime,
  formatFullDateTime,
  formatMeetingTime,
} from '../scheduleUtils';

describe('scheduleUtils', () => {
  it('combines local date and time into a valid RFC3339 UTC string', () => {
    const iso = combineLocalDateTime('2026-12-20', '14:30');
    const parsed = new Date(iso);
    expect(parsed.getFullYear()).toBe(2026);
    expect(parsed.getMonth()).toBe(11);
    expect(parsed.getDate()).toBe(20);
    expect(parsed.getHours()).toBe(14);
    expect(parsed.getMinutes()).toBe(30);
    expect(iso).toMatch(/Z$/);
  });

  it('rejects invalid dates and times', () => {
    expect(() => combineLocalDateTime('2026-02-30', '10:00')).toThrow();
    expect(() => combineLocalDateTime('2026-12-20', '25:00')).toThrow();
    expect(() => combineLocalDateTime('', '10:00')).toThrow();
  });

  it('builds meeting links and formats time', () => {
    expect(buildMeetingLink('http://localhost:8080/', '123456789')).toBe(
      'http://localhost:8080/portal.html#/join/123456789',
    );
    expect(formatMeetingTime('2026-12-20T06:30:00Z')).toMatch(/\d{2}\/\d{2} \d{2}:\d{2}/);
    expect(formatFullDateTime('2026-12-20T06:30:00Z')).toContain('2026');
  });

  it('allows recording download only for recorded non-cancelled meetings', () => {
    expect(canDownloadRecording({ has_recording: true, status: 'ended' })).toBe(true);
    expect(canDownloadRecording({ has_recording: false, status: 'ended' })).toBe(false);
    expect(canDownloadRecording({ has_recording: true, status: 'cancelled' })).toBe(false);
  });

  it('allows own-recording download only when recorded and the requester is the owner (PM-frontend)', () => {
    expect(canDownloadOwnRecording({ has_recording: true, is_owner: true })).toBe(true);
    expect(canDownloadOwnRecording({ has_recording: true, is_owner: false })).toBe(false);
    expect(canDownloadOwnRecording({ has_recording: false, is_owner: true })).toBe(false);
    expect(canDownloadOwnRecording({ has_recording: true })).toBe(false);
    expect(canDownloadOwnRecording({})).toBe(false);
  });
});
