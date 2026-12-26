import { describe, expect, it } from 'vitest';
import * as minutes from '../minutesPanelSlice';
import { addCurrentRoom } from '../sessionSlice';

type MinutesState = ReturnType<typeof minutes.default>;

const card = (seq: number) => ({
  id: `card-${seq}`,
  seq,
  text: `Summary **${seq}**`,
  start_time: '2026-10-01T00:00:00Z',
  end_time: '2026-10-01T00:05:00Z',
});

const transcripts = (state: MinutesState) =>
  state.items.filter((item) => item.kind === 'transcript');

const transcriptTexts = (state: MinutesState) =>
  transcripts(state).map((item) => minutes.formatTranscriptText(item));

const send = (
  state: MinutesState | undefined,
  text: string,
  isPartial: boolean,
  fromUserName = '张三',
  fromUserId = 'u-1',
): MinutesState =>
  minutes.default(
    state,
    minutes.addMinutesTranscript({ text, isPartial, fromUserName, fromUserId }),
  );

describe('minutes timeline', () => {
  it('cleanTranscriptWords only trims/collapses whitespace and preserves ASR punctuation', () => {
    expect(minutes.cleanTranscriptWords('  你好，  世界！？  ')).toBe('你好， 世界！？');
    expect(minutes.cleanTranscriptWords('Hello ,  world!\n')).toBe('Hello , world!');
    expect(minutes.cleanTranscriptWords('。')).toBe('。');
    expect(minutes.cleanTranscriptWords(undefined as unknown as string)).toBe('');
  });

  it('formats final transcript chunks with punctuation preserved and no spaces between Chinese', () => {
    let state = send(undefined, '你好，世界！', false, '管理员', 'u-15-aaa');
    expect(state.items).toHaveLength(1);

    state = send(state, 'Hello World, 123.', false, '管理员', 'u-15-aaa');
    for (const fragment of ['嗯。', '对。', '对。']) {
      state = send(state, fragment, false, '管理员', 'u-15-aaa');
    }
    state = send(state, '2026年Q4增长35%，OK！', false, '管理员', 'u-15-aaa');

    expect(transcripts(state)).toEqual([
      {
        kind: 'transcript',
        speaker: '管理员',
        speakerId: 'u-15-aaa',
        completedText: '你好，世界！Hello World, 123.嗯。对。对。2026年Q4增长35%，OK！',
        partialText: '',
      },
    ]);
    const rendered = transcriptTexts(state)[0];
    expect(rendered).toBe(
      '管理员(u-15-aaa): 你好，世界！Hello World, 123.嗯。对。对。2026年Q4增长35%，OK！',
    );
    expect(rendered).not.toMatch(/[一-龥。，、！？；：]\s+[一-龥]/);
    expect(rendered).toMatch(/[。！？]/);
    expect(rendered.endsWith(' ')).toBe(false);
  });

  it('keeps spaces between English words while joining Chinese fragments directly', () => {
    let state = send(undefined, 'hello', false, 'Alice', 'u-en');
    state = send(state, 'world', false, 'Alice', 'u-en');
    expect(transcriptTexts(state)[0]).toBe('Alice(u-en): hello world');

    state = send(state, '你好', false, 'Alice', 'u-en');
    expect(transcriptTexts(state)[0]).toBe('Alice(u-en): hello world你好');
  });

  it('starts a new transcript segment with 显示名(用户ID):  prefix when speaker changes', () => {
    let state = send(undefined, '我们先看一下进度。', false, '管理员', 'u-1');
    state = send(state, '我觉得方案可行，', true, '张三', 'u-2');
    expect(state.items).toHaveLength(2);
    expect(state.items[1]).toMatchObject({
      kind: 'transcript',
      speaker: '张三',
      speakerId: 'u-2',
      completedText: '',
      partialText: '我觉得方案可行，',
    });

    state = send(state, '我觉得方案可行，而且成本低。', true, '张三', 'u-2');
    state = send(state, '我也补充一点！', false, '王五', 'u-3');
    expect(state.items).toHaveLength(3);
    expect(transcriptTexts(state)).toEqual([
      '管理员(u-1): 我们先看一下进度。',
      '张三(u-2): 我觉得方案可行，而且成本低。',
      '王五(u-3): 我也补充一点！',
    ]);
  });

  it('segments by fromUserName|fromUserId even when one part of identity matches', () => {
    let state = send(undefined, '改名前发言。', false, '旧名字', 'u-1');
    state = send(state, '改名后发言。', false, '新名字', 'u-1');
    state = send(state, '另一个同名用户', false, '旧名字', 'u-2');
    expect(state.items).toHaveLength(3);
    expect(transcriptTexts(state)).toEqual([
      '旧名字(u-1): 改名前发言。',
      '新名字(u-1): 改名后发言。',
      '旧名字(u-2): 另一个同名用户',
    ]);
  });

  it('merges same-speaker finals and lets final supersede partial without space duplication', () => {
    let state = send(undefined, '今天', true);
    state = send(state, '今天我们讨论预算', true);
    expect(state.items).toHaveLength(1);
    expect(transcripts(state)[0]).toMatchObject({
      speaker: '张三',
      speakerId: 'u-1',
      completedText: '',
      partialText: '今天我们讨论预算',
    });

    state = send(state, '今天我们讨论预算，结论是通过。', false);
    expect(transcripts(state)[0]).toMatchObject({
      completedText: '今天我们讨论预算，结论是通过。',
      partialText: '',
    });
    expect(transcriptTexts(state)[0]).toBe('张三(u-1): 今天我们讨论预算，结论是通过。');

    state = send(state, '接下来看排期', true);
    expect(transcriptTexts(state)[0]).toBe('张三(u-1): 今天我们讨论预算，结论是通过。接下来看排期');

    // English pending partial joins completed English words with a single space, not double space.
    state = send(state, 'Hello', false, 'Alice', 'u-en');
    state = send(state, 'world', true, 'Alice', 'u-en');
    expect(transcriptTexts(state)[1]).toBe('Alice(u-en): Hello world');
  });

  it('flushes pending partial when a punctuation-only final arrives and keeps the punctuation', () => {
    let state = send(undefined, '接下来看排期', true, '张三', 'u-1');
    state = send(state, '。', false, '张三', 'u-1');
    expect(state.items).toHaveLength(1);
    expect(transcripts(state)[0]).toMatchObject({
      completedText: '接下来看排期。',
      partialText: '',
    });
    expect(transcriptTexts(state)[0]).toBe('张三(u-1): 接下来看排期。');

    // Pure punctuation with no pending partial stays attached to completed text without a space.
    state = send(state, '！', false, '张三', 'u-1');
    expect(transcriptTexts(state)[0]).toBe('张三(u-1): 接下来看排期。！');
  });

  it('does not create empty or punctuation-only segments for new speakers or after cards', () => {
    let state = send(undefined, '管理员的话。', true, '管理员', 'u-1');
    state = send(state, '……', true, '张三', 'u-2');
    state = send(state, '。', false, '张三', 'u-2');
    state = send(state, '   ', false, '张三', 'u-2');
    expect(state.items).toHaveLength(1);
    expect(transcriptTexts(state)).toEqual(['管理员(u-1): 管理员的话。']);

    // Clearing the only pending partial with an empty partial removes an otherwise empty segment.
    let emptyAfterClear = send(undefined, '临时片段', true, '张三', 'u-2');
    emptyAfterClear = send(emptyAfterClear, '', true, '张三', 'u-2');
    expect(emptyAfterClear.items).toHaveLength(0);
  });

  it('degrades gracefully when speaker fields are missing without emitting undefined', () => {
    let state = minutes.default(
      undefined,
      minutes.addMinutesTranscript({ text: '你好。', isPartial: false }),
    );
    state = minutes.default(
      state,
      minutes.addMinutesTranscript({
        text: '世界！',
        isPartial: false,
        fromUserName: undefined,
        fromUserId: undefined,
      }),
    );
    state = minutes.default(
      state,
      minutes.addMinutesTranscript({ text: '补充一点', isPartial: false, fromUserName: '无名氏' }),
    );

    expect(state.items).toHaveLength(2);
    const rendered = transcriptTexts(state);
    expect(rendered).toEqual(['你好。世界！', '无名氏: 补充一点']);
    for (const text of rendered) {
      expect(text).not.toContain('undefined');
    }
    expect(minutes.formatTranscriptSpeakerPrefix()).toBe('');
    expect(minutes.formatTranscriptSpeakerPrefix(undefined, undefined)).toBe('');
    expect(minutes.formatTranscriptSpeakerPrefix('管理员', 'u-15-xxx')).toBe('管理员(u-15-xxx): ');
  });

  it('seals current segment when inserting summary cards and starts a new speaker segment after them', () => {
    let state = send(undefined, '第一段接下来还有半句', true, '管理员', 'u-1');
    state = send(state, '第一段？', false, '管理员', 'u-1');
    state = minutes.default(state, minutes.addMinutesCards([card(2), card(1), card(2)]));
    state = minutes.default(state, minutes.toggleMinutesCard('card-1'));
    state = send(state, '第二个人的段落，保留逗号', false, '张三', 'u-2');
    state = send(state, '管理员接着说。', true, '管理员', 'u-1');
    state = minutes.default(state, minutes.addMinutesCards([card(1), card(2)]));

    expect(state.lastCardSeq).toBe(2);
    expect(state.items.map((item) => item.kind)).toEqual([
      'transcript',
      'summary',
      'summary',
      'transcript',
      'transcript',
    ]);
    expect(state.items[0]).toMatchObject({
      kind: 'transcript',
      speaker: '管理员',
      speakerId: 'u-1',
      completedText: '第一段？',
      partialText: '',
    });
    expect(state.items[1]).toMatchObject({
      kind: 'summary',
      id: 'card-1',
      expanded: false,
      text: 'Summary **1**',
    });
    expect(state.items[2]).toMatchObject({ kind: 'summary', id: 'card-2', expanded: true });
    expect(transcriptTexts(state)).toEqual([
      '管理员(u-1): 第一段？',
      '张三(u-2): 第二个人的段落，保留逗号',
      '管理员(u-1): 管理员接着说。',
    ]);
  });

  it('keeps summary-only insertion and session reset behavior unchanged', () => {
    let state = minutes.default(undefined, minutes.addMinutesCards([card(1)]));
    expect(state.items).toEqual([expect.objectContaining({ kind: 'summary', id: 'card-1' })]);
    state = minutes.default(
      state,
      minutes.addMinutesTranscript({ text: '？！', isPartial: false }),
    );
    expect(state.items).toHaveLength(1);

    const room = addCurrentRoom({ roomId: 'meeting', sid: 'one' });
    state = minutes.default(state, room);
    state = send(state, '会议。', false, '甲', 'u-a');
    expect(minutes.default(state, room)).toBe(state);
    expect(minutes.default(state, addCurrentRoom({ roomId: 'meeting', sid: 'two' }))).toMatchObject(
      {
        items: [],
        lastCardSeq: 0,
      },
    );
    const ended = minutes.default(state, minutes.endMinutesSession());
    expect(ended).toMatchObject({ items: [], lastCardSeq: 0, ended: true });
    expect(send(ended, '忽略', false, '甲', 'u-a').items).toHaveLength(0);
  });
});
