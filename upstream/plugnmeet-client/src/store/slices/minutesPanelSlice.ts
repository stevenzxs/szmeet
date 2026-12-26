import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import type { MinutesFlags, MinutesSummaryCard } from '../../helpers/api/minutesAPI';
import {
  hasTranscriptWord,
  joinTranscriptText,
  normalizeTranscriptText,
} from '../../helpers/transcriptText';
import { addCurrentRoom } from './sessionSlice';

type TranscriptItem = {
  kind: 'transcript';
  speaker: string;
  speakerId: string;
  completedText: string;
  partialText: string;
};
type SummaryItem = MinutesSummaryCard & { kind: 'summary'; expanded: boolean };

interface MinutesPanelState {
  generation: number;
  roomId: string;
  roomSid: string;
  ended: boolean;
  items: (TranscriptItem | SummaryItem)[];
  lastCardSeq: number;
  actual: MinutesFlags;
  optimistic?: MinutesFlags;
  error?: string;
}

const initialState: MinutesPanelState = {
  generation: 0,
  roomId: '',
  roomSid: '',
  ended: false,
  items: [],
  lastCardSeq: 0,
  actual: { running: false, transcription_enabled: false, summarization_enabled: false },
};

export const cleanTranscriptWords = (text: string): string => normalizeTranscriptText(text);

export const formatTranscriptSpeakerPrefix = (speaker?: string, speakerId?: string): string => {
  const name = typeof speaker === 'string' ? speaker : '';
  const id = typeof speakerId === 'string' ? speakerId : '';
  if (name && id) return `${name}(${id}): `;
  if (name) return `${name}: `;
  if (id) return `${id}: `;
  return '';
};

export const formatTranscriptText = (item: {
  completedText: string;
  partialText: string;
  speaker?: string;
  speakerId?: string;
}): string => {
  const body = joinTranscriptText(item.completedText, item.partialText);
  return `${formatTranscriptSpeakerPrefix(item.speaker, item.speakerId)}${body}`;
};

const minutesPanelSlice = createSlice({
  name: 'minutesPanel',
  initialState,
  reducers: {
    addMinutesTranscript(
      state,
      {
        payload,
      }: PayloadAction<{
        text: string;
        isPartial: boolean;
        fromUserName?: string;
        fromUserId?: string;
      }>,
    ) {
      if (state.ended) return;
      const cleaned = cleanTranscriptWords(payload.text);
      const speaker = typeof payload.fromUserName === 'string' ? payload.fromUserName : '';
      const speakerId = typeof payload.fromUserId === 'string' ? payload.fromUserId : '';
      const segment = state.items[state.items.length - 1];
      if (
        segment?.kind !== 'transcript' ||
        segment.speaker !== speaker ||
        segment.speakerId !== speakerId
      ) {
        // Seal the previous segment and open a new one for this speaker. Ignore
        // punctuation-only/whitespace chunks so we never emit a prefix-only segment.
        if (!hasTranscriptWord(cleaned)) return;
        state.items.push({
          kind: 'transcript',
          speaker,
          speakerId,
          completedText: payload.isPartial ? '' : cleaned,
          partialText: payload.isPartial ? cleaned : '',
        });
        return;
      }
      if (payload.isPartial) {
        segment.partialText = cleaned;
        if (!segment.completedText && !segment.partialText) state.items.pop();
        return;
      }

      if (hasTranscriptWord(cleaned)) {
        segment.completedText = joinTranscriptText(segment.completedText, cleaned);
      } else if (segment.partialText) {
        // A punctuation-only final still flushes the pending partial and keeps its punctuation.
        segment.completedText = joinTranscriptText(
          segment.completedText,
          joinTranscriptText(segment.partialText, cleaned),
        );
      } else if (cleaned && segment.completedText) {
        segment.completedText = joinTranscriptText(segment.completedText, cleaned);
      }
      segment.partialText = '';
      if (!segment.completedText && !segment.partialText) state.items.pop();
    },
    addMinutesCards(state, { payload }: PayloadAction<MinutesSummaryCard[]>) {
      if (state.ended) return;
      const knownIds = new Set(
        state.items.flatMap((item) => (item.kind === 'summary' ? [item.id] : [])),
      );
      for (const card of [...payload].sort((a, b) => a.seq - b.seq)) {
        const previousCursor = state.lastCardSeq;
        state.lastCardSeq = Math.max(previousCursor, card.seq);
        if (knownIds.has(card.id) || card.seq <= previousCursor) continue;
        state.items.push({ ...card, kind: 'summary', expanded: true });
        knownIds.add(card.id);
      }
    },
    toggleMinutesCard(state, { payload }: PayloadAction<string>) {
      const card = state.items.find((item) => item.kind === 'summary' && item.id === payload);
      if (card?.kind === 'summary') card.expanded = !card.expanded;
    },
    setOptimisticMinutesFlags(state, { payload }: PayloadAction<MinutesFlags>) {
      state.optimistic = payload;
      state.error = undefined;
    },
    setActualMinutesFlags(state, { payload }: PayloadAction<MinutesFlags>) {
      state.actual = payload;
    },
    settleMinutesIntent(
      state,
      { payload }: PayloadAction<{ flags?: MinutesFlags; error?: string }>,
    ) {
      if (payload.flags) state.actual = payload.flags;
      state.optimistic = undefined;
      state.error = payload.error;
    },
    endMinutesSession(state) {
      if (state.ended) return;
      return { ...initialState, generation: state.generation + 1, ended: true };
    },
  },
  extraReducers: (builder) =>
    builder.addCase(addCurrentRoom, (state, { payload }) => {
      if (state.roomId === payload.roomId && state.roomSid === payload.sid && !state.ended) return;
      return {
        ...initialState,
        generation: state.generation + 1,
        roomId: payload.roomId,
        roomSid: payload.sid,
      };
    }),
});

export const {
  addMinutesTranscript,
  addMinutesCards,
  toggleMinutesCard,
  setOptimisticMinutesFlags,
  setActualMinutesFlags,
  settleMinutesIntent,
  endMinutesSession,
} = minutesPanelSlice.actions;

export default minutesPanelSlice.reducer;
