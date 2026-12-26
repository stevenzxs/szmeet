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
  it('formats final/partial as a punctuation-free word stream with no sentence-ending punctuation', () => {
    let state = send(undefined, '你好，世界！', false, '管理员', 'u-15-aaa');
    expect(state.items).toHaveLength(1);

    state = send(state, 'Hello World, 123.', false, '管理员', 'u-15-aaa');
    // Short fragments like 嗯。对。对。 become space-separated words without 。 or any trailing punctuation.
    for (const fragment of ['嗯。', '对。', '对。']) {
      state = send(state, fragment, false, '管理员', 'u-15-aaa');
    }
    // Mixed Chinese / English / digits within one chunk.
    state = send(state, '2026年Q4增长35%，OK！', false, '管理员', 'u-15-aaa');

    expect(transcripts(state)).toEqual([
      {
        kind: 'transcript',
        speaker: '管理员',
        speakerId: 'u-15-aaa',
        completedText: '你好世界 HelloWorld123 嗯 对 对 2026年Q4增长35OK',
        partialText: '',
      },
    ]);
    const rendered = transcriptTexts(state)[0];
    const prefix = '管理员(u-15-aaa): ';
    expect(rendered).toBe(`${prefix}你好世界 HelloWorld123 嗯 对 对 2026年Q4增长35OK`);
    const wordStream = rendered.slice(prefix.length);
    expect(wordStream).not.toMatch(/[^\p{L}\p{N} ]/u);
    expect(wordStream.endsWith(' ')).toBe(false);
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
      partialText: '我觉得方案可行',
    });

    state = send(state, '我觉得方案可行，而且成本低。', true, '张三', 'u-2');
    state = send(state, '我也补充一点！', false, '王五', 'u-3');
    expect(state.items).toHaveLength(3);
    expect(transcriptTexts(state)).toEqual([
      '管理员(u-1): 我们先看一下进度',
      '张三(u-2): 我觉得方案可行而且成本低',
      '王五(u-3): 我也补充一点',
    ]);
  });

  it('segments by fromUserName|fromUserId even when one part of identity matches', () => {
    // Same userId, changed display name -> different identity key.
    let state = send(undefined, '改名前发言', false, '旧名字', 'u-1');
    state = send(state, '改名后发言', false, '新名字', 'u-1');
    // Same display name, different userId -> different segment too.
    state = send(state, '另一个同名用户', false, '旧名字', 'u-2');
    expect(state.items).toHaveLength(3);
    expect(transcriptTexts(state)).toEqual([
      '旧名字(u-1): 改名前发言',
      '新名字(u-1): 改名后发言',
      '旧名字(u-2): 另一个同名用户',
    ]);
  });

  it('merges same-speaker chunks and lets final supersede partial without duplication', () => {
    let state = send(undefined, '今天', true);
    state = send(state, '今天我们讨论预算', true);
    expect(state.items).toHaveLength(1);
    expect(transcripts(state)[0]).toMatchObject({
      speaker: '张三',
      speakerId: 'u-1',
      completedText: '',
      partialText: '今天我们讨论预算',
    });

    // Final replaces the pending partial rather than appending behind it.
    state = send(state, '今天我们讨论预算，结论是通过。', false);
    expect(transcripts(state)[0]).toMatchObject({
      completedText: '今天我们讨论预算结论是通过',
      partialText: '',
    });
    expect(transcriptTexts(state)[0]).toBe('张三(u-1): 今天我们讨论预算结论是通过');

    // Next partial renders after completed words separated by a single space.
    state = send(state, '接下来看排期', true);
    expect(transcriptTexts(state)[0]).toBe('张三(u-1): 今天我们讨论预算结论是通过 接下来看排期');

    // Punctuation-only final still flushes pending partial into completed words without punctuation.
    state = send(state, '？', false);
    expect(state.items).toHaveLength(1);
    expect(transcriptTexts(state)[0]).toBe('张三(u-1): 今天我们讨论预算结论是通过 接下来看排期');
  });

  it('does not create empty segments or corrupt current segment on punctuation-only cross-speaker input', () => {
    let state = send(undefined, '管理员的话', true, '管理员', 'u-1');
    // Punctuation-only partial from another speaker cleans to '' -> ignored, no dangling prefix segment.
    state = send(state, '……', true, '张三', 'u-2');
    expect(state.items).toHaveLength(1);
    expect(transcriptTexts(state)).toEqual(['管理员(u-1): 管理员的话']);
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
    expect(rendered).toEqual(['你好 世界', '无名氏: 补充一点']);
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
    // After cards, a new speaker starts a new segment, and switching back to the first speaker starts another.
    state = send(state, '第二个人的段落，无标点', false, '张三', 'u-2');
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
      completedText: '第一段',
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
      '管理员(u-1): 第一段',
      '张三(u-2): 第二个人的段落无标点',
      '管理员(u-1): 管理员接着说',
    ]);
  });

  it('keeps summary-only insertion and session reset behavior unchanged', () => {
    let state = minutes.default(undefined, minutes.addMinutesCards([card(1)]));
    expect(state.items).toEqual([expect.objectContaining({ kind: 'summary', id: 'card-1' })]);
    // An empty punctuation-only chunk must not create an empty transcript segment.
    state = minutes.default(
      state,
      minutes.addMinutesTranscript({ text: '？！', isPartial: false }),
    );
    expect(state.items).toHaveLength(1);

    const room = addCurrentRoom({ roomId: 'meeting', sid: 'one' });
    state = minutes.default(state, room);
    state = send(state, '会议', false, '甲', 'u-a');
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
