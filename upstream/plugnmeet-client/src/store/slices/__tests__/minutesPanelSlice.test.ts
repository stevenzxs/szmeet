import { describe, expect, it } from 'vitest';
import * as minutes from '../minutesPanelSlice';
import { addCurrentRoom } from '../sessionSlice';

describe('minutes timeline', () => {
  const chunk = (text: string, isPartial = false) =>
    minutes.addMinutesTranscript({ text, isPartial });

  it('replaces partial text and normalizes completed sentences', () => {
    let state = minutes.default(undefined, chunk('你好，世界，', true));
    expect(state.items[0]).toMatchObject({ completedText: '', partialText: '你好世界' });
    state = minutes.default(state, chunk('你好世界今天', true));
    expect(state.items[0]).toMatchObject({ partialText: '你好世界今天' });
    state = minutes.default(state, chunk('你好，世界！'));
    state = minutes.default(state, chunk('再见\n世界', true));
    state = minutes.default(state, chunk('？！'));
    state = minutes.default(state, chunk('下次，见'));
    expect(state.items).toEqual([
      { kind: 'transcript', completedText: '你好世界！ 再见世界！ 下次见。', partialText: '' },
    ]);
  });

  it('deduplicates and orders cards, retains collapse state and starts a new paragraph', () => {
    const card = (seq: number) => ({
      id: `card-${seq}`,
      seq,
      text: `Summary ${seq}`,
      start_time: '2026-10-01T00:00:00Z',
      end_time: '2026-10-01T00:05:00Z',
    });
    let state = minutes.default(undefined, chunk('第一段?'));
    state = minutes.default(state, minutes.addMinutesCards([card(2), card(1), card(2)]));
    state = minutes.default(state, minutes.toggleMinutesCard('card-1'));
    state = minutes.default(state, chunk('第二段'));
    state = minutes.default(state, minutes.addMinutesCards([card(1), card(2)]));
    expect(state.lastCardSeq).toBe(2);
    expect(state.items).toMatchObject([
      { kind: 'transcript', completedText: '第一段？' },
      { kind: 'summary', id: 'card-1', expanded: false, text: 'Summary 1' },
      { kind: 'summary', id: 'card-2', expanded: true, text: 'Summary 2' },
      { kind: 'transcript', completedText: '第二段。' },
    ]);
  });

  it('clears the timeline and cursor on a different room session or logout', () => {
    const room = addCurrentRoom({ roomId: 'meeting', sid: 'one' });
    let state = minutes.default(undefined, room);
    state = minutes.default(state, chunk('会议'));
    expect(minutes.default(state, room)).toBe(state);
    expect(minutes.default(state, addCurrentRoom({ roomId: 'meeting', sid: 'two' }))).toMatchObject(
      { items: [], lastCardSeq: 0 },
    );
    expect(minutes.default(state, minutes.endMinutesSession())).toMatchObject({
      items: [],
      lastCardSeq: 0,
      ended: true,
    });
  });
});
