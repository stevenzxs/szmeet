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
