import React, { useLayoutEffect, useRef, useState } from 'react';
import { Switch } from '@headlessui/react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Download, PlayerPlay, PlayerStop, X } from '@ricons/tabler';

import { useAppDispatch, useAppSelector } from '../../store';
import { closeActiveSidePanel } from '../../store/slices/bottomIconsActivitySlice';
import {
  formatTranscriptSpeakerPrefix,
  formatTranscriptText,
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

const MinutesPanel = ({ open, blocked, canControl, onToggleSummary }: MinutesPanelProps) => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { items, actual, optimistic, error } = useAppSelector((state) => state.minutesPanel);
  const showLocalSubtitles = useAppSelector((state) => state.speechServices.showLocalSubtitles);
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
  const [docExpanded, setDocExpanded] = useState(true);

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
          content.style.paddingBottom = baseInlinePaddingRef.current;
          const needed = Math.max(
            0,
            anchor.scrollTop + content.clientHeight - content.scrollHeight,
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

  const download = () => {
    const lines = items.map((item) =>
      item.kind === 'transcript'
        ? formatTranscriptText(item)
        : `## ${summaryCardTitle} (${formatTime(item.start_time)}–${formatTime(item.end_time)})\n\n${item.text}`,
    );
    const blob = new Blob([['# 会议纪要', ...lines].join('\n\n')], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `meeting-minutes-${Date.now()}.md`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  return (
    <TooltipProvider delayDuration={200}>
      <div
        data-minutes-panel="true"
        className="flex h-full max-h-full min-h-0 flex-col overflow-hidden bg-suite-surface text-suite-text dark:bg-suite-surface-dark dark:text-suite-text-dark"
      >
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-suite-border px-4 py-2.5 dark:border-suite-border-dark">
          <h3 className="text-sm font-semibold">会议纪要</h3>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label="关闭会议纪要"
              onClick={() => dispatch(closeActiveSidePanel())}
            >
              <X width={17} height={17} aria-hidden="true" />
            </Button>
          </div>
        </header>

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
              <section
                data-minutes-document-card="true"
                className="sticky top-3 z-10 overflow-hidden rounded-[10px] border border-suite-border bg-suite-surface shadow-sm dark:border-suite-border-dark dark:bg-suite-surface-dark"
              >
                <div className="flex h-12 items-center justify-between gap-1 border-b border-suite-border px-3 dark:border-suite-border-dark">
                  <h4 className="text-sm font-semibold text-suite-text dark:text-suite-text-dark">
                    会议纪要
                  </h4>
                  <div className="flex items-center gap-1">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          data-minutes-document-download="true"
                          aria-label="下载会议纪要"
                          onClick={download}
                        >
                          <Download width={16} height={16} aria-hidden="true" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>下载会议纪要</TooltipContent>
                    </Tooltip>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-expanded={docExpanded}
                      aria-label="折叠会议纪要"
                      onClick={() => setDocExpanded(!docExpanded)}
                    >
                      <ChevronDown
                        width={15}
                        height={15}
                        aria-hidden="true"
                        className={docExpanded ? 'rotate-180' : undefined}
                      />
                    </Button>
                  </div>
                </div>
                {docExpanded && (
                  <div
                    data-minutes-document-content="true"
                    className="h-[112px] overflow-y-auto px-3 py-2 text-xs leading-6 text-suite-text dark:text-suite-text-dark"
                  >
                    {!items.length ? (
                      <p className="text-suite-muted dark:text-suite-muted-dark">暂无会议纪要。</p>
                    ) : (
                      items.map((item, index) =>
                        item.kind === 'transcript' ? (
                          <p key={`doc-transcript-${index}`} className="break-words">
                            {formatTranscriptText(item)}
                          </p>
                        ) : (
                          <div key={item.id} className="mt-2 first:mt-0">
                            <p className="font-semibold">
                              {summaryCardTitle} ({formatTime(item.start_time)}–
                              {formatTime(item.end_time)})
                            </p>
                            <MarkdownContent text={item.text} className="text-xs leading-5" />
                          </div>
                        ),
                      )
                    )}
                  </div>
                )}
              </section>

              <div className="mt-4 space-y-4">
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
