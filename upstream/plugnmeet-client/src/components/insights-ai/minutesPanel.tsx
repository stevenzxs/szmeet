import React, { useId, useLayoutEffect, useRef } from 'react';
import { Switch } from '@headlessui/react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Download, PlayerPlay, PlayerStop } from '@ricons/tabler';

import { useAppDispatch, useAppSelector } from '../../store';
import {
  formatTranscriptSpeakerPrefix,
  toggleMinutesCard,
} from '../../store/slices/minutesPanelSlice';
import { setShowLocalSubtitles } from '../../store/slices/speechServicesSlice';
import { getTranscriptSeparator } from '../../helpers/transcriptText';
import { Button } from '../ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip';
import { MarkdownContent } from './ai-text-chat/markdownContent';

interface MinutesPanelProps {
  open: boolean;
  blocked: boolean;
  canControl: boolean;
  onToggleSummary: () => void;
  summaryDownload: {
    download: () => Promise<void>;
    pending: boolean;
    error: string;
  };
}

type AnchorSession = {
  cardId: string;
  el: HTMLButtonElement;
  top: number;
  scrollTop: number;
  until: number;
};

const FOLLOW_THRESHOLD_PX = 40;
const ANCHOR_WINDOW_MS = 1500;
const ANCHOR_PROBE_EXTRA_PX = 1000;

const formatTime = (time: string) =>
  new Date(time).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

const findCardHeader = (content: HTMLElement, cardId: string): HTMLButtonElement | null => {
  for (const section of content.querySelectorAll('[data-minutes-card-id]')) {
    if (section.getAttribute('data-minutes-card-id') === cardId) {
      return section.querySelector<HTMLButtonElement>('button[aria-expanded]');
    }
  }
  return null;
};

// Once the content fits the viewport, `scrollHeight` is clamped to `clientHeight`,
// which makes the naive deficit (`scrollTop + clientHeight - scrollHeight`) far too
// small and lets the browser clamp `scrollTop` back to 0 on collapse. Probe the
// unclamped content height with a temporary bottom padding so the spacer is large
// enough to keep the clicked header anchored even when the collapsed content no
// longer overflows.
const resolveAnchorExtraPadding = (
  content: HTMLElement,
  scrollTop: number,
  baseInlinePadding: string,
  baseComputedPadding: number,
): number => {
  const targetScrollHeight = scrollTop + content.clientHeight;
  content.style.paddingBottom = baseInlinePadding;
  const measuredScrollHeight = content.scrollHeight;
  let unclampedScrollHeight = measuredScrollHeight;
  if (measuredScrollHeight === content.clientHeight && measuredScrollHeight < targetScrollHeight) {
    const probe = content.clientHeight + ANCHOR_PROBE_EXTRA_PX;
    content.style.paddingBottom = `${baseComputedPadding + probe}px`;
    unclampedScrollHeight = content.scrollHeight - probe;
    content.style.paddingBottom = baseInlinePadding;
  }
  return Math.max(0, targetScrollHeight - unclampedScrollHeight);
};

const MinutesPanel = ({
  open,
  blocked,
  canControl,
  onToggleSummary,
  summaryDownload,
}: MinutesPanelProps) => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { items, actual, optimistic, error } = useAppSelector((state) => state.minutesPanel);
  const showLocalSubtitles = useAppSelector((state) => state.speechServices.showLocalSubtitles);
  // In this meeting stack both the host (房主) and room admins share the single
  // PlugNmeet room-admin flag, which is also what the summary endpoint checks.
  const canDownloadMinutes = useAppSelector(
    (state) => state.session.currentUser?.metadata?.isAdmin === true,
  );
  const summaryCardTitle = t('productRoom.minutes.summaryCardTitle', '小结');
  const summaryFooterLabel = t('productRoom.minutes.summaryFooterLabel', '会中总结');
  const summaryRunningText = t('productRoom.minutes.summaryRunning', '停止');
  const summaryStoppedText = t('productRoom.minutes.summaryStopped', '启动');
  const onText = t('productRoom.minutes.stateOn', '开');
  const offText = t('productRoom.minutes.stateOff', '关');
  const flags = optimistic ?? actual;
  const summaryRunning = flags.summarization_enabled;
  const summaryLabel = summaryRunning ? '停止会中总结' : '启动会中总结';
  const SummaryIcon = summaryRunning ? PlayerStop : PlayerPlay;
  const downloadStatusId = useId();
  const downloadLabel = t('productRoom.minutes.downloadMeetingSummary', '下载会议纪要');
  const downloadStatus = summaryDownload.pending
    ? t('productRoom.minutes.downloadGenerating', '正在生成会议总结…')
    : summaryDownload.error;

  const contentRef = useRef<HTMLDivElement>(null);
  const followingRef = useRef(true);
  const initializedRef = useRef(false);
  const prevOpenRef = useRef(open);
  const extraBottomPadRef = useRef(0);
  const baseInlinePaddingRef = useRef('');
  const baseComputedPaddingRef = useRef(0);
  const anchorSessionRef = useRef<AnchorSession | null>(null);
  const anchorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Content signature ignores card `expanded` so pure collapse/expand toggles are
  // never mistaken for new or growing content.
  const contentSignature = items
    .map((item) =>
      item.kind === 'transcript'
        ? `t:${item.speaker}\u0000${item.speakerId}\u0000${item.completedText}\u0000${item.partialText}`
        : `s:${item.id}\u0000${item.text}\u0000${item.start_time}\u0000${item.end_time}`,
    )
    .join('\u0001');
  const prevContentSigRef = useRef(contentSignature);

  const clearAnchorSession = (snapToBottom: boolean) => {
    if (anchorTimerRef.current !== null) {
      clearTimeout(anchorTimerRef.current);
      anchorTimerRef.current = null;
    }
    anchorSessionRef.current = null;
    const content = contentRef.current;
    if (content) {
      content.style.paddingBottom = baseInlinePaddingRef.current;
      extraBottomPadRef.current = 0;
      if (snapToBottom && open && !blocked && followingRef.current) {
        content.scrollTop = content.scrollHeight;
      }
    }
  };

  useLayoutEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;
    const prevSig = prevContentSigRef.current;
    prevContentSigRef.current = contentSignature;

    const content = contentRef.current;
    if (!open || blocked || !content) {
      if (anchorSessionRef.current) clearAnchorSession(false);
      return;
    }

    if (!initializedRef.current || !wasOpen) {
      initializedRef.current = true;
      clearAnchorSession(false);
      followingRef.current = true;
      content.scrollTop = content.scrollHeight;
      return;
    }

    const anchor = anchorSessionRef.current;
    if (anchor) {
      if (Date.now() < anchor.until) {
        const target = anchor.el.isConnected ? anchor.el : findCardHeader(content, anchor.cardId);
        if (target) {
          // Temporarily pad the bottom if the collapsed card shrank scrollHeight so
          // far that the browser would clamp scrollTop and push the header down.
          const needed = resolveAnchorExtraPadding(
            content,
            anchor.scrollTop,
            baseInlinePaddingRef.current,
            baseComputedPaddingRef.current,
          );
          extraBottomPadRef.current = needed;
          if (needed > 0) {
            content.style.paddingBottom = `${baseComputedPaddingRef.current + needed}px`;
          }
          content.scrollTop = anchor.scrollTop;
          const delta = target.getBoundingClientRect().top - anchor.top;
          if (delta !== 0) content.scrollTop += delta;
          return;
        }
      }
      clearAnchorSession(true);
    }

    if (prevSig !== contentSignature && followingRef.current) {
      content.scrollTop = content.scrollHeight;
    }
  });

  useLayoutEffect(() => {
    return () => {
      if (anchorTimerRef.current !== null) clearTimeout(anchorTimerRef.current);
    };
  }, []);

  const handleContentScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const distance = el.scrollHeight - extraBottomPadRef.current - el.clientHeight - el.scrollTop;
    followingRef.current = distance <= FOLLOW_THRESHOLD_PX;
  };

  const handleCardHeaderToggle = (cardId: string, button: HTMLButtonElement) => {
    const content = contentRef.current;
    if (content) {
      if (anchorTimerRef.current !== null) clearTimeout(anchorTimerRef.current);
      if (!anchorSessionRef.current) {
        baseInlinePaddingRef.current = content.style.paddingBottom;
        baseComputedPaddingRef.current =
          parseFloat(window.getComputedStyle(content).paddingBottom || '') || 0;
      }
      const session: AnchorSession = {
        cardId,
        el: button,
        top: button.getBoundingClientRect().top,
        scrollTop: content.scrollTop,
        until: Date.now() + ANCHOR_WINDOW_MS,
      };
      anchorSessionRef.current = session;
      anchorTimerRef.current = setTimeout(() => {
        if (anchorSessionRef.current !== session) return;
        anchorTimerRef.current = null;
        anchorSessionRef.current = null;
        const el = contentRef.current;
        if (el) {
          el.style.paddingBottom = baseInlinePaddingRef.current;
          extraBottomPadRef.current = 0;
          if (open && !blocked && followingRef.current) el.scrollTop = el.scrollHeight;
        }
      }, ANCHOR_WINDOW_MS + 50);
    }
    dispatch(toggleMinutesCard(cardId));
  };

  return (
    <TooltipProvider delayDuration={200}>
      <div
        data-minutes-panel="true"
        className="flex h-full max-h-full min-h-0 flex-col overflow-hidden bg-suite-surface text-suite-text dark:bg-suite-surface-dark dark:text-suite-text-dark"
      >
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-suite-border px-4 dark:border-suite-border-dark">
          <h3 className="text-sm font-semibold">会议纪要</h3>
          {canDownloadMinutes && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-11"
                    data-minutes-header-download="true"
                    aria-label={downloadLabel}
                    aria-describedby={downloadStatus ? downloadStatusId : undefined}
                    aria-busy={summaryDownload.pending}
                    disabled={summaryDownload.pending}
                    onClick={summaryDownload.download}
                  >
                    <Download width={16} height={16} aria-hidden="true" />
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" collisionPadding={8}>
                {downloadLabel}
              </TooltipContent>
            </Tooltip>
          )}
        </header>
        {canDownloadMinutes && (
          <div
            id={downloadStatusId}
            role="status"
            className={downloadStatus ? 'shrink-0 px-4 py-1 text-xs' : 'sr-only'}
          >
            {downloadStatus}
          </div>
        )}

        <div
          ref={contentRef}
          data-minutes-content="true"
          onScroll={handleContentScroll}
          onWheel={(e) => {
            if (e.deltaY < 0) followingRef.current = false;
          }}
          style={{ overflowAnchor: 'none' }}
          className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-4 [overflow-anchor:none]"
        >
          {blocked ? (
            <p className="text-sm text-suite-muted dark:text-suite-muted-dark">
              会议使用自定义加密密钥，无法使用云端纪要。
            </p>
          ) : (
            <>
              <div className="space-y-4">
                {error && (
                  <p
                    role="status"
                    className="text-xs text-suite-danger dark:text-suite-danger-dark"
                  >
                    {error}
                  </p>
                )}
                {!items.length && (
                  <p className="text-sm text-suite-muted dark:text-suite-muted-dark">
                    暂无会议纪要。
                  </p>
                )}
                {items.map((item, index) =>
                  item.kind === 'transcript' ? (
                    <p
                      key={`transcript-${index}`}
                      data-minutes-transcript="true"
                      className="text-sm leading-7 break-words"
                    >
                      {formatTranscriptSpeakerPrefix(item.speaker, item.speakerId)}
                      {item.completedText}
                      {item.partialText && (
                        <>
                          {getTranscriptSeparator(item.completedText, item.partialText)}
                          <span className="text-suite-muted dark:text-suite-muted-dark">
                            {item.partialText}
                          </span>
                        </>
                      )}
                    </p>
                  ) : (
                    <section
                      key={item.id}
                      data-minutes-summary-card="true"
                      data-minutes-card-id={item.id}
                      className="rounded-lg border border-suite-border bg-suite-subtle dark:border-suite-border-dark dark:bg-suite-subtle-dark"
                    >
                      <Button
                        variant="ghost"
                        aria-expanded={item.expanded}
                        className="h-auto w-full justify-between px-3 py-2.5 text-start"
                        onClick={(e) => handleCardHeaderToggle(item.id, e.currentTarget)}
                      >
                        <span className="font-semibold">{summaryCardTitle}</span>
                        <ChevronDown
                          width={15}
                          height={15}
                          aria-hidden="true"
                          className={item.expanded ? 'rotate-180' : undefined}
                        />
                      </Button>
                      {item.expanded && (
                        <div className="space-y-2 px-3 pt-0.5 pb-3">
                          <div className="text-xs text-suite-muted dark:text-suite-muted-dark">
                            <time dateTime={item.start_time}>{formatTime(item.start_time)}</time>
                            {'–'}
                            <time dateTime={item.end_time}>{formatTime(item.end_time)}</time>
                          </div>
                          <MarkdownContent text={item.text} className="text-sm leading-6" />
                        </div>
                      )}
                    </section>
                  ),
                )}
              </div>
            </>
          )}
        </div>

        <footer className="flex min-h-14 shrink-0 flex-nowrap items-center justify-between gap-x-2 border-t border-suite-border px-3 py-2 dark:border-suite-border-dark">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex shrink-0 items-center text-[15px] font-bold leading-none text-suite-text dark:text-suite-text-dark">
              <span data-minutes-transcription-label>
                {t('productRoom.minutes.transcriptionLabel', '字幕')}
              </span>
              <span data-minutes-transcription-status>{showLocalSubtitles ? onText : offText}</span>
            </span>
            <Switch
              checked={showLocalSubtitles}
              onChange={(enabled) => dispatch(setShowLocalSubtitles(enabled))}
              disabled={blocked}
              data-minutes-transcription-toggle="true"
              aria-label={t('productRoom.minutes.transcriptionSwitchLabel', '字幕开关')}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-suite-primary/40 ${
                showLocalSubtitles
                  ? 'bg-suite-primary dark:bg-suite-primary-dark'
                  : 'bg-slate-300 dark:bg-slate-600'
              } ${blocked ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
            >
              <span
                aria-hidden="true"
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  showLocalSubtitles
                    ? 'ltr:translate-x-6 rtl:-translate-x-6'
                    : 'ltr:translate-x-1 rtl:-translate-x-1'
                }`}
              />
            </Switch>
          </div>

          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex shrink-0 items-center text-[15px] font-bold leading-none text-suite-text dark:text-suite-text-dark">
              <span data-minutes-summary-label>{summaryFooterLabel}</span>
              <span data-minutes-summary-status>
                {summaryRunning ? summaryRunningText : summaryStoppedText}
              </span>
            </span>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="soft"
                  size="icon"
                  className="h-11 w-11"
                  data-minutes-summary-toggle
                  aria-label={summaryLabel}
                  disabled={!canControl}
                  onClick={onToggleSummary}
                >
                  <SummaryIcon width={17} height={17} aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{summaryLabel}</TooltipContent>
            </Tooltip>
          </div>
        </footer>
      </div>
    </TooltipProvider>
  );
};

export default MinutesPanel;
