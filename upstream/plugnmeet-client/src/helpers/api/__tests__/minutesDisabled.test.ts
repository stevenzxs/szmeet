import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../minutesAPI';

vi.mock('../../utils', () => ({
  getConfigValue: () => 'https://meet.example.test/',
  getAccessToken: () => 'fallback-token',
}));

const { session, toast } = vi.hoisted(() => ({
  toast: vi.fn(),
  session: {
    token: 'room-token',
    currentRoom: { metadata: undefined as unknown },
  },
}));
vi.mock('../../../store', () => ({ store: { getState: () => ({ session }) } }));
vi.mock('../../meetingToast', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../meetingToast')>();
  return { ...actual, showMeetingNotesDisabledToast: toast };
});

describe('minutes API when meeting notes are disabled', () => {
  beforeEach(() => {
    session.token = 'room-token';
    session.currentRoom.metadata = undefined;
    toast.mockReset();
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [403, () => api.readMinutesStatus(new AbortController().signal)],
    [409, () => api.writeMinutesSession('start', 1)],
  ])('shows the exact toast and throws for HTTP %i MEETING_NOTES_DISABLED', async (status, call) => {
    const fetch = vi.fn(async () =>
      Response.json({ status: false, code: 'MEETING_NOTES_DISABLED' }, { status }),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(call()).rejects.toMatchObject({ code: 'MEETING_NOTES_DISABLED' });
    expect(fetch).toHaveBeenCalledOnce();
    expect(toast).toHaveBeenCalledOnce();
  });

  it('shows the same toast when summary generation returns MEETING_NOTES_DISABLED', async () => {
    const fetch = vi.fn(async () =>
      Response.json(
        { status: false, code: 'MEETING_NOTES_DISABLED', msg: 'disabled' },
        { status: 403 },
      ),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(api.requestMeetingSummary(new AbortController().signal)).rejects.toMatchObject({
      status: 403,
      code: 'MEETING_NOTES_DISABLED',
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(toast).toHaveBeenCalledOnce();
  });

  it('does not even POST a summary when the room metadata says notes are disabled', async () => {
    session.currentRoom.metadata = { meetingNotesEnabled: false };
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(api.requestMeetingSummary(new AbortController().signal)).rejects.toMatchObject({
      status: 403,
      code: 'MEETING_NOTES_DISABLED',
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledOnce();
  });
});
