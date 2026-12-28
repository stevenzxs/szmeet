import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from '../minutesAPI';

vi.mock('../../utils', () => ({
  getConfigValue: () => 'https://meet.example.test/',
  getAccessToken: () => 'fallback-token',
}));
const { session } = vi.hoisted(() => ({ session: { token: 'room-token' } }));
vi.mock('../../../store', () => ({ store: { getState: () => ({ session }) } }));

const response = {
  status: true,
  running: true,
  transcription_enabled: true,
  summarization_enabled: false,
  seq: 10,
  ignored: true,
};

describe('minutes API', () => {
  afterEach(() => {
    session.token = 'room-token';
    vi.unstubAllGlobals();
  });

  it('requests a room summary with raw authorization and no body', async () => {
    const content =
      '\n# 会议纪要\r\n\r\n## 参会\r\n合成参会人\r\n\r\n## 讨论要点\r\n合成议题\r\n\r\n## ✅ 决议\r\n合成决议。\r\n';
    const fetch = vi.fn(async () =>
      Response.json({
        status: true,
        room_id: '123',
        filename: ' 会议纪要.md ',
        content,
      }),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(api.requestMeetingSummary(new AbortController().signal)).resolves.toEqual({
      roomId: '123',
      filename: ' 会议纪要.md ',
      content,
    });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      'https://meet.example.test/api/insights/minutes/meeting-summary',
      {
        method: 'POST',
        headers: { Authorization: 'room-token' },
        signal: expect.any(AbortSignal),
      },
    );
  });

  it.each([401, 403, 409, 422, 429, 502, 503, 504])(
    'exposes HTTP %i with the error code without retrying',
    async (status) => {
      const fetch = vi.fn(async () =>
        Response.json({ status: false, msg: 'backend failure', code: 'summary_code' }, { status }),
      );
      vi.stubGlobal('fetch', fetch);
      await expect(api.requestMeetingSummary(new AbortController().signal)).rejects.toMatchObject({
        status,
        code: 'summary_code',
        message: 'backend failure',
      });
      expect(fetch).toHaveBeenCalledOnce();
    },
  );

  it('rejects an empty or malformed success payload instead of writing an empty file', async () => {
    const fetch = vi.fn(async () =>
      Response.json({
        status: true,
        room_id: '123',
        filename: 'meeting-summary-123.md',
        content: '  ',
      }),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(api.requestMeetingSummary(new AbortController().signal)).rejects.toThrow(
      'Invalid meeting summary response',
    );
  });

  it('sends a raw room JWT with a sequenced JSON action and accepts an ignored write', async () => {
    const fetch = vi.fn(async () => Response.json(response));
    vi.stubGlobal('fetch', fetch);
    await expect(api.writeMinutesSession('stop_summary', 8)).resolves.toEqual(response);
    expect(fetch).toHaveBeenCalledWith('https://meet.example.test/api/insights/minutes/session', {
      method: 'POST',
      headers: { Authorization: 'room-token', 'Content-Type': 'application/json' },
      body: '{"action":"stop_summary","seq":8}',
      signal: expect.any(AbortSignal),
    });
  });

  it('posts transcription-only session actions with seq', async () => {
    const fetch = vi.fn(async () => Response.json(response));
    vi.stubGlobal('fetch', fetch);
    await api.writeMinutesSession('stop_transcription', 21);
    await api.writeMinutesSession('start_transcription', 22);
    expect(fetch).toHaveBeenNthCalledWith(
      1,
      'https://meet.example.test/api/insights/minutes/session',
      expect.objectContaining({
        method: 'POST',
        body: '{"action":"stop_transcription","seq":21}',
      }),
    );
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      'https://meet.example.test/api/insights/minutes/session',
      expect.objectContaining({
        method: 'POST',
        body: '{"action":"start_transcription","seq":22}',
      }),
    );
  });

  it('uses the fallback token for a cursor read and rejects a failed status envelope', async () => {
    session.token = '';
    const fetch = vi.fn(async () => Response.json({ status: false }));
    vi.stubGlobal('fetch', fetch);
    await expect(api.readMinutesCards(7, new AbortController().signal)).rejects.toThrow();
    expect(fetch).toHaveBeenCalledWith(
      'https://meet.example.test/api/insights/minutes/summary-cards?since_seq=7',
      expect.objectContaining({ headers: { Authorization: 'fallback-token' } }),
    );
  });
});
