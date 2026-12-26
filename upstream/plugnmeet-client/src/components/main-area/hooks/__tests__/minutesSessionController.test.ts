import { afterEach, describe, expect, it, vi } from 'vitest';
import * as minutes from '../minutesSessionController';
import type { MinutesFlags, MinutesSessionAction } from '../../../../helpers/api/minutesAPI';

const flags = (transcription: boolean, summary: boolean): MinutesFlags => ({
  running: transcription || summary,
  transcription_enabled: transcription,
  summarization_enabled: summary,
});

function setUp(initialOpen = false, canControl = true, canRead = true) {
  vi.useFakeTimers();
  const context = { generation: 1, open: initialOpen, canControl, canRead };
  const commands: { action: MinutesSessionAction; seq: number }[] = [];
  const replies: {
    resolve: (value: MinutesFlags & { seq: number }) => void;
    reject: () => void;
  }[] = [];
  const readStatus = vi.fn(async (_signal: AbortSignal) => flags(false, false));
  const readCards = vi.fn(async (_since: number, _signal: AbortSignal) => ({
    ...flags(false, false),
    cards: [],
  }));
  const write = (action: MinutesSessionAction, seq: number) => {
    commands.push({ action, seq });
    return new Promise<MinutesFlags & { seq: number }>((resolve, reject) => {
      replies.push({ resolve, reject: () => reject(new Error('timeout')) });
    });
  };
  let currentFlags = flags(initialOpen, initialOpen);
  const optimistic = vi.fn((nextFlags: MinutesFlags) => {
    currentFlags = nextFlags;
  });
  const settle = vi.fn();
  const actual = vi.fn();
  const appendCards = vi.fn();
  const controller = new minutes.MinutesSessionController({
    write,
    readStatus,
    readCards,
    optimistic,
    settle,
    actual,
    appendCards,
    getCursor: () => 4,
    getFlags: () => currentFlags,
  });
  controller.sync(context);

  return {
    controller,
    commands,
    optimistic,
    settle,
    actual,
    appendCards,
    readStatus,
    readCards,
    sync: (open: boolean, generation = 1) => controller.sync({ ...context, open, generation }),
    resolve: async (state: MinutesFlags, seq = 0) => {
      replies.shift()?.resolve({ ...state, seq });
      await vi.advanceTimersByTimeAsync(0);
    },
    reject: async () => {
      replies.shift()?.reject();
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

describe('minutes session synchronization', () => {
  afterEach(() => vi.useRealTimers());

  it('preserves a queued full start ahead of a footer-only stop after a delayed close', async () => {
    const { controller, commands, optimistic, settle, sync, resolve } = setUp(true);
    expect(commands).toEqual([]);
    sync(false);
    sync(true);
    controller.setSummary(false);
    expect(commands.map(({ action }) => action)).toEqual(['stop']);
    expect(optimistic).toHaveBeenLastCalledWith(flags(true, false));
    const floor = commands[0].seq + 100;
    await resolve(flags(false, false), floor);
    await resolve(flags(true, true));
    expect(settle).not.toHaveBeenCalled();
    expect(commands.map(({ action }) => action)).toEqual(['stop', 'start', 'stop_summary']);
    expect(commands[1].seq).toBeGreaterThan(floor);
    expect(commands[2].seq).toBeGreaterThan(commands[1].seq);
    await resolve(flags(true, false));
    expect(settle).toHaveBeenCalledExactlyOnceWith(flags(true, false));
  });

  it('coalesces rapid clicks to a close and drops a queued summary toggle', async () => {
    const { controller, commands, sync, resolve, settle } = setUp();
    sync(true);
    controller.setSummary(false);
    sync(false);
    sync(true);
    sync(false);
    await resolve(flags(true, true));
    await resolve(flags(false, false));
    expect(commands.map(({ action }) => action)).toEqual(['start', 'stop']);
    expect(settle).toHaveBeenCalledExactlyOnceWith(flags(false, false));
  });

  it('keeps an inline error if the required full start fails before a queued summary action succeeds', async () => {
    const { controller, commands, sync, resolve, reject, settle } = setUp(true);
    sync(false);
    sync(true);
    controller.setSummary(false);
    await resolve(flags(false, false));
    await reject();
    expect(commands.map(({ action }) => action)).toEqual(['stop', 'start', 'stop_summary']);
    await resolve(flags(false, false));
    expect(settle).toHaveBeenCalledExactlyOnceWith(flags(false, false), expect.any(String));
  });

  it('ignores earlier reads while optimistic intent is pending and writes from an old room', async () => {
    const { actual, appendCards, settle, readStatus, readCards, sync, resolve } = setUp();
    let reply!: (state: MinutesFlags) => void;
    readStatus.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          reply = resolve;
        }),
    );
    sync(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(readCards).toHaveBeenCalledWith(0, expect.any(AbortSignal));
    expect(actual).not.toHaveBeenCalled();
    expect(appendCards).toHaveBeenCalledOnce();
    sync(false, 2);
    reply(flags(true, true));
    await resolve(flags(true, true));
    expect(settle).not.toHaveBeenCalled();
    expect(actual).not.toHaveBeenCalled();
  });

  it('polls from the current cursor without overlapping and starts at zero again on reopen', async () => {
    const { readCards, sync } = setUp(true, false);
    await vi.advanceTimersByTimeAsync(2500);
    expect(readCards.mock.calls.map(([cursor]) => cursor)).toEqual([0, 4]);
    sync(false);
    await vi.advanceTimersByTimeAsync(2500);
    sync(true);
    expect(readCards.mock.calls.map(([cursor]) => cursor)).toEqual([0, 4, 0]);
  });

  it('ignores a slow status response arriving after a footer-only write', async () => {
    const { controller, readStatus, actual, settle, sync, resolve } = setUp();
    let reply!: (state: MinutesFlags) => void;
    readStatus.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          reply = resolve;
        }),
    );
    sync(true);
    await resolve(flags(true, true));
    controller.setSummary(false);
    await resolve(flags(true, false));
    reply(flags(true, true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settle).toHaveBeenLastCalledWith(flags(true, false));
    expect(actual).not.toHaveBeenCalled();
  });

  it('allows read-only participants to fetch without posting, and blocks both under custom E2EE', () => {
    const viewer = setUp(false, false);
    viewer.sync(true);
    viewer.controller.setSummary(true);
    viewer.sync(false);
    expect(viewer.commands).toEqual([]);
    expect(viewer.readCards).toHaveBeenCalledOnce();
    const encrypted = setUp(false, true, false);
    encrypted.sync(true);
    encrypted.controller.setSummary(true);
    expect(encrypted.commands).toEqual([]);
    expect(encrypted.readStatus).not.toHaveBeenCalled();
    expect(encrypted.readCards).not.toHaveBeenCalled();
  });

  it('setTranscription posts stop_transcription / start_transcription with optimistic flags and leaves summary unchanged', async () => {
    const { controller, commands, optimistic, settle, sync, resolve } = setUp();
    sync(true);
    await resolve(flags(true, true), 10);

    optimistic.mockClear();
    settle.mockClear();
    controller.setTranscription(false);
    expect(commands.map(({ action }) => action)).toEqual(['start', 'stop_transcription']);
    expect(optimistic).toHaveBeenCalledTimes(1);
    expect(optimistic).toHaveBeenLastCalledWith(flags(false, true));
    await resolve(flags(false, true), 11);
    expect(settle).toHaveBeenCalledExactlyOnceWith(flags(false, true));

    controller.setTranscription(true);
    expect(commands.map(({ action }) => action)).toEqual([
      'start',
      'stop_transcription',
      'start_transcription',
    ]);
    expect(optimistic).toHaveBeenLastCalledWith(flags(true, true));
    await resolve(flags(true, true), 12);
    expect(settle).toHaveBeenLastCalledWith(flags(true, true));
    expect(commands[0].seq).toBeLessThan(commands[1].seq);
    expect(commands[1].seq).toBeLessThan(commands[2].seq);
  });

  it('setTranscription keeps a single write in flight, coalesces rapid clicks and converges with summary intent', async () => {
    const { controller, commands, optimistic, settle, sync, resolve } = setUp();
    sync(true);
    await resolve(flags(true, true), 10);
    settle.mockClear();

    controller.setTranscription(false);
    controller.setTranscription(true);
    controller.setTranscription(false);
    // Only the first transcription write may be in flight; clicks coalesce.
    expect(commands.map(({ action }) => action)).toEqual(['start', 'stop_transcription']);
    expect(optimistic).toHaveBeenLastCalledWith(flags(false, true));

    controller.setSummary(false);
    expect(optimistic).toHaveBeenLastCalledWith(flags(false, false));
    expect(commands).toHaveLength(2);
    expect(settle).not.toHaveBeenCalled();

    const floor = commands[1].seq + 1000;
    await resolve(flags(false, true), floor);
    // In-flight stop_transcription already satisfied transcription=false; only summary remains.
    expect(commands.map(({ action }) => action)).toEqual([
      'start',
      'stop_transcription',
      'stop_summary',
    ]);
    expect(commands[2].seq).toBeGreaterThan(floor);
    expect(settle).not.toHaveBeenCalled();

    await resolve(flags(false, false), commands[2].seq);
    expect(settle).toHaveBeenCalledExactlyOnceWith(flags(false, false));
  });

  it('setTranscription converges to a newer opposite intent without settling on stale responses', async () => {
    const { controller, commands, optimistic, settle, sync, resolve } = setUp();
    sync(true);
    await resolve(flags(true, true), 10);
    settle.mockClear();
    optimistic.mockClear();

    controller.setTranscription(false);
    controller.setTranscription(true);
    expect(optimistic).toHaveBeenLastCalledWith(flags(true, true));
    expect(commands.map(({ action }) => action)).toEqual(['start', 'stop_transcription']);

    // Old stop_transcription finishes after user asked to turn transcription back on.
    await resolve(flags(false, true), commands[1].seq + 50);
    expect(settle).not.toHaveBeenCalled();
    expect(optimistic).toHaveBeenLastCalledWith(flags(true, true));
    expect(commands.map(({ action }) => action)).toEqual([
      'start',
      'stop_transcription',
      'start_transcription',
    ]);
    expect(commands[2].seq).toBeGreaterThan(commands[1].seq + 50);

    await resolve(flags(true, true), commands[2].seq);
    expect(settle).toHaveBeenCalledExactlyOnceWith(flags(true, true));
  });

  it('does not apply poll/card status results over pending transcription intent or stale in-flight polls', async () => {
    const { controller, readCards, actual, settle, sync, resolve } = setUp();
    sync(true);
    await resolve(flags(true, true), 10);
    await vi.advanceTimersByTimeAsync(0);
    actual.mockClear();
    settle.mockClear();

    // Start stop_transcription and keep its write in flight across a 2.5s card poll tick.
    controller.setTranscription(false);
    let replyPoll!: (value: MinutesFlags & { cards: never[] }) => void;
    readCards.mockImplementationOnce(
      () =>
        new Promise((resolvePoll) => {
          replyPoll = resolvePoll;
        }),
    );
    await vi.advanceTimersByTimeAsync(2500);
    expect(replyPoll).toBeDefined();

    // Write settles while poll is still in flight.
    await resolve(flags(false, true), 20);
    expect(settle).toHaveBeenCalledWith(flags(false, true));

    // Now a poll issued during pending intent returns stale transcription_enabled=true.
    replyPoll({ ...flags(true, true), cards: [] });
    await vi.advanceTimersByTimeAsync(0);
    expect(actual).not.toHaveBeenCalled();
  });

  it('converges combined transcription and summary changes made during one in-flight write without clobbering either flag', async () => {
    const { controller, commands, settle, sync, resolve } = setUp();
    sync(true);
    await resolve(flags(true, true), 10);
    settle.mockClear();

    controller.setTranscription(false); // in-flight stop_transcription
    controller.setSummary(false); // summary target -> false
    controller.setTranscription(true); // transcription target -> true (summary stays false)

    const floor = commands[1].seq + 100;
    await resolve(flags(false, true), floor);
    expect(settle).not.toHaveBeenCalled();
    await resolve(flags(true, true), commands[2].seq);
    expect(settle).not.toHaveBeenCalled();
    await resolve(flags(true, false), commands[3].seq);

    expect(commands.map(({ action }) => action)).toEqual([
      'start',
      'stop_transcription',
      'start_transcription',
      'stop_summary',
    ]);
    expect(commands[1].seq).toBeLessThan(commands[2].seq);
    expect(commands[2].seq).toBeLessThan(commands[3].seq);
    expect(commands[2].seq).toBeGreaterThan(floor);
    expect(settle).toHaveBeenCalledExactlyOnceWith(flags(true, false));
  });

  it('panel close supersedes queued transcription toggles and converges both flags off', async () => {
    const { controller, commands, optimistic, settle, sync, resolve } = setUp();
    sync(true);
    await resolve(flags(true, true), 10);
    settle.mockClear();

    controller.setTranscription(false);
    sync(false);
    expect(optimistic).toHaveBeenLastCalledWith(flags(false, false));
    await resolve(flags(false, true));
    expect(settle).not.toHaveBeenCalled();
    await resolve(flags(false, false));
    expect(commands.map(({ action }) => action)).toEqual(['start', 'stop_transcription', 'stop']);
    expect(settle).toHaveBeenCalledExactlyOnceWith(flags(false, false));
  });

  it('ignores setTranscription when closed, read-only or E2EE-blocked', () => {
    const closed = setUp(false, true, true);
    closed.controller.setTranscription(true);
    expect(closed.commands).toEqual([]);
    expect(closed.optimistic).not.toHaveBeenCalled();

    const viewer = setUp(true, false, true);
    viewer.controller.setTranscription(true);
    expect(viewer.commands).toEqual([]);
    expect(viewer.optimistic).not.toHaveBeenCalled();

    const encrypted = setUp(true, true, false);
    encrypted.controller.setTranscription(true);
    expect(encrypted.commands).toEqual([]);
    expect(encrypted.optimistic).not.toHaveBeenCalled();
  });
});
