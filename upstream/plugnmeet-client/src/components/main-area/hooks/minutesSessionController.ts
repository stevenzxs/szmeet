import type {
  MinutesFlags,
  MinutesSessionAction,
  MinutesSummaryCard,
} from '../../../helpers/api/minutesAPI';

interface Context {
  generation: number;
  open: boolean;
  canRead: boolean;
  canControl: boolean;
}

interface Dependencies {
  write: (action: MinutesSessionAction, seq: number) => Promise<MinutesFlags & { seq: number }>;
  readStatus: (signal: AbortSignal) => Promise<MinutesFlags>;
  readCards: (
    since: number,
    signal: AbortSignal,
  ) => Promise<MinutesFlags & { cards: MinutesSummaryCard[] }>;
  getCursor: () => number;
  getFlags: () => MinutesFlags;
  optimistic: (flags: MinutesFlags) => void;
  settle: (flags?: MinutesFlags, error?: string) => void;
  actual: (flags: MinutesFlags) => void;
  appendCards: (cards: MinutesSummaryCard[]) => void;
}

const flagsFor = (transcription: boolean, summary: boolean): MinutesFlags => ({
  running: transcription || summary,
  transcription_enabled: transcription,
  summarization_enabled: summary,
});
const UPDATE_ERROR = '暂时无法更新会议纪要，请重试。';

let seqFloor = 0;

export class MinutesSessionController {
  private context?: Context;
  private panelAction?: 'start' | 'stop';
  private transcriptionAction?: 'start_transcription' | 'stop_transcription';
  private summaryAction?: 'start_summary' | 'stop_summary';
  private intentVersion = 0;
  private failedStart = false;
  private processing = false;
  private lastProcessedSeq = 0;
  private readScope?: AbortController;
  private pollTimer?: ReturnType<typeof setTimeout>;
  private readOrder = 0;
  private appliedRead = 0;

  constructor(private readonly deps: Dependencies) {}

  sync(context: Context) {
    const previous = this.context;
    this.context = context;
    const sameSession = previous?.generation === context.generation;
    const wasReading = sameSession && previous.open && previous.canRead;
    const shouldRead = context.open && context.canRead;

    if (!sameSession || (previous?.canControl && !context.canControl)) {
      this.clearIntent();
      if (sameSession) this.deps.settle();
    }
    if ((wasReading && !shouldRead) || !sameSession) this.stopReading();

    if (sameSession && previous.open !== context.open && context.canControl && context.canRead) {
      this.panelAction = context.open ? 'start' : 'stop';
      this.transcriptionAction = undefined;
      this.summaryAction = undefined;
      this.failedStart = false;
      this.queue(flagsFor(context.open, context.open));
    }
    if (shouldRead && !wasReading) this.startReading();
  }

  setSummary(enabled: boolean) {
    if (!this.context?.open || !this.context.canControl || !this.context.canRead) return;
    this.summaryAction = enabled ? 'start_summary' : 'stop_summary';
    this.queue(flagsFor(this.deps.getFlags().transcription_enabled, enabled));
  }

  setTranscription(enabled: boolean) {
    if (!this.context?.open || !this.context.canControl || !this.context.canRead) return;
    this.transcriptionAction = enabled ? 'start_transcription' : 'stop_transcription';
    this.queue(flagsFor(enabled, this.deps.getFlags().summarization_enabled));
  }

  detach() {
    this.stopReading();
    this.clearIntent();
    this.context = undefined;
    this.deps.settle();
  }

  private clearIntent() {
    this.intentVersion++;
    this.panelAction = undefined;
    this.transcriptionAction = undefined;
    this.summaryAction = undefined;
    this.failedStart = false;
  }

  private queue(nextFlags: MinutesFlags) {
    this.intentVersion++;
    this.deps.optimistic(nextFlags);
    void this.reconcile();
  }

  private async reconcile() {
    if (this.processing) return;
    this.processing = true;
    try {
      while (this.panelAction || this.transcriptionAction || this.summaryAction) {
        // A full opening must reach the server before a later single-flag click.
        const action = this.panelAction ?? this.transcriptionAction ?? this.summaryAction!;
        if (this.panelAction) this.panelAction = undefined;
        else if (this.transcriptionAction) this.transcriptionAction = undefined;
        else this.summaryAction = undefined;

        const version = this.intentVersion;
        const generation = this.context?.generation;
        const seq = Math.max(Date.now(), seqFloor + 1, this.lastProcessedSeq + 1);
        seqFloor = seq;
        let response: MinutesFlags | undefined;
        try {
          const {
            seq: returnedSeq,
            running,
            transcription_enabled,
            summarization_enabled,
          } = await this.deps.write(action, seq);
          if (Number.isSafeInteger(returnedSeq)) seqFloor = Math.max(seqFloor, returnedSeq);
          response = { running, transcription_enabled, summarization_enabled };
        } catch {
          // A failed, bounded write must not block a newer intent.
        }
        this.lastProcessedSeq = seq;
        // If newer clicks repeated the very flag change just applied successfully,
        // the in-flight write already satisfied that slot; drop the duplicate.
        if (response) {
          if (this.transcriptionAction === action) this.transcriptionAction = undefined;
          if (this.summaryAction === action) this.summaryAction = undefined;
        }
        const sameSession = this.context?.generation === generation;
        if (action === 'start' && sameSession && this.context?.canControl && !this.panelAction) {
          this.failedStart = !response;
        }
        // A queued single-flag action can be part of the same intent as this write.
        if (
          sameSession &&
          version === this.intentVersion &&
          !this.panelAction &&
          !this.transcriptionAction &&
          !this.summaryAction
        ) {
          if (!response || this.failedStart) this.deps.settle(response, UPDATE_ERROR);
          else this.deps.settle(response);
          this.failedStart = false;
        }
      }
    } finally {
      this.processing = false;
    }
  }

  private startReading() {
    const scope = new AbortController();
    this.readScope = scope;
    void this.read(scope, () => this.deps.readStatus(scope.signal));
    void this.pollCards(scope, 0);
  }

  private stopReading() {
    this.readScope?.abort();
    this.readScope = undefined;
    clearTimeout(this.pollTimer);
  }

  private async pollCards(scope: AbortController, cursor: number) {
    await this.read(
      scope,
      () => this.deps.readCards(cursor, scope.signal),
      (result) => {
        if (Array.isArray(result.cards)) this.deps.appendCards(result.cards);
      },
    );
    if (!scope.signal.aborted) {
      this.pollTimer = setTimeout(() => void this.pollCards(scope, this.deps.getCursor()), 2500);
    }
  }

  private async read<T extends MinutesFlags>(
    scope: AbortController,
    request: () => Promise<T>,
    onResult?: (result: T) => void,
  ) {
    const version = this.intentVersion;
    const pending =
      this.processing || !!this.panelAction || !!this.transcriptionAction || !!this.summaryAction;
    const order = ++this.readOrder;
    try {
      const result = await request();
      if (scope.signal.aborted) return;
      onResult?.(result);
      if (!pending && version === this.intentVersion && order > this.appliedRead) {
        this.appliedRead = order;
        const { running, transcription_enabled, summarization_enabled } = result;
        this.deps.actual({ running, transcription_enabled, summarization_enabled });
      }
    } catch {
      // A failed read leaves the current timeline intact; the next poll can recover.
    }
  }
}
