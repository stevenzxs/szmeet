import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from '../roomTitleAPI';

const { session, fallbackToken } = vi.hoisted(() => ({
  session: { token: 'room-token' },
  fallbackToken: { value: 'fallback-token' },
}));
vi.mock('../../utils', () => ({
  getConfigValue: () => 'https://meet.example.test/',
  getAccessToken: () => fallbackToken.value,
}));
vi.mock('../../../store', () => ({ store: { getState: () => ({ session }) } }));

describe('room title API (UI-20261228-01)', () => {
  afterEach(() => {
    session.token = 'room-token';
    fallbackToken.value = 'fallback-token';
    vi.unstubAllGlobals();
  });

  it('posts the trimmed title to /api/room/updateTitle with the raw room token', async () => {
    const fetch = vi.fn(async () =>
      Response.json({
        status: true,
        room_id: '500430441',
        title: '产品周会 · 方案评审',
      }),
    );
    vi.stubGlobal('fetch', fetch);
    const controller = new AbortController();

    await expect(api.updateRoomTitle('产品周会 · 方案评审', controller.signal)).resolves.toEqual({
      roomId: '500430441',
      title: '产品周会 · 方案评审',
    });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      'https://meet.example.test/api/room/updateTitle',
      {
        method: 'POST',
        headers: { Authorization: 'room-token', 'Content-Type': 'application/json' },
        body: '{"title":"产品周会 · 方案评审"}',
        signal: expect.any(AbortSignal),
      },
    );
  });

  it.each([
    [400, 'room_title_empty'],
    [400, 'room_title_too_long'],
    [401, 'unauthorized'],
    [403, 'room_title_forbidden'],
    [404, 'room_inactive'],
    [500, 'internal_error'],
  ])('exposes HTTP %i with the backend error code', async (status, code) => {
    const fetch = vi.fn(async () =>
      Response.json({ status: false, code, msg: 'backend failure' }, { status }),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(api.updateRoomTitle('新主题')).rejects.toMatchObject({
      status,
      code,
      message: 'backend failure',
    });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('rejects malformed success payloads instead of applying an empty title', async () => {
    const fetch = vi.fn(async () => Response.json({ status: true, room_id: '123', title: '   ' }));
    vi.stubGlobal('fetch', fetch);
    await expect(api.updateRoomTitle('新主题')).rejects.toThrow('Invalid room title response');
  });

  it('falls back to the URL access token and refuses to call without a room token', async () => {
    session.token = '';
    const fetch = vi.fn(async () =>
      Response.json({ status: true, room_id: '123', title: '新主题' }),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(api.updateRoomTitle('新主题')).resolves.toEqual({
      roomId: '123',
      title: '新主题',
    });
    expect(fetch).toHaveBeenCalledWith(
      'https://meet.example.test/api/room/updateTitle',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'fallback-token' }),
      }),
    );

    session.token = '';
    fallbackToken.value = '';
    vi.unstubAllGlobals();
    const missingFetch = vi.fn();
    vi.stubGlobal('fetch', missingFetch);
    await expect(api.updateRoomTitle('新主题')).rejects.toMatchObject({
      status: 401,
      code: 'missing_token',
      message: 'Missing room token',
    });
    expect(missingFetch).not.toHaveBeenCalled();
  });
});
