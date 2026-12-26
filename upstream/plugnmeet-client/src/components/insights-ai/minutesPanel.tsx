import React, { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Download, PlayerPlay, PlayerStop, X } from '@ricons/tabler';

import { useAppDispatch, useAppSelector } from '../../store';
import { closeActiveSidePanel } from '../../store/slices/bottomIconsActivitySlice';
import {
  formatTranscriptSpeakerPrefix,
  formatTranscriptText,
  toggleMinutesCard,
} from '../../store/slices/minutesPanelSlice';
import { Button } from '../ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip';
import { MarkdownContent } from './ai-text-chat/markdownContent';

interface MinutesPanelProps {
  open: boolean;
  blocked: boolean;
  canControl: boolean;
  onToggleSummary: () => void;
}

const formatTime = (time: string) =>
  new Date(time).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

const MinutesPanel = ({ open, blocked, canControl, onToggleSummary }: MinutesPanelProps) => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { items, actual, optimistic, error } = useAppSelector((state) => state.minutesPanel);
  const summaryCardTitle = t('productRoom.minutes.summaryCardTitle', '会中总结');
  const contentRef = useRef<HTMLDivElement>(null);
  const summaryRunning = (optimistic ?? actual).summarization_enabled;
  const summaryLabel = summaryRunning ? '停止会中总结' : '启动会中总结';
  const SummaryIcon = summaryRunning ? PlayerStop : PlayerPlay;

  useLayoutEffect(() => {
    if (!open || blocked || !items.length) return;
    const content = contentRef.current;
    if (content) content.scrollTop = content.scrollHeight;
  }, [items, blocked, open]);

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
        className="flex h-full min-h-0 flex-col bg-suite-surface text-suite-text dark:bg-suite-surface-dark dark:text-suite-text-dark"
      >
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-suite-border px-4 py-2.5 dark:border-suite-border-dark">
          <h3 className="text-sm font-semibold">会议纪要</h3>
          <div className="flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="下载会议纪要"
                  onClick={download}
                  disabled={blocked}
                >
                  <Download width={17} height={17} aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>下载会议纪要</TooltipContent>
            </Tooltip>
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
          className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4"
        >
          {blocked ? (
            <p className="text-sm text-suite-muted dark:text-suite-muted-dark">
              会议使用自定义加密密钥，无法使用云端纪要。
            </p>
          ) : (
            <>
              {error && (
                <p role="status" className="text-xs text-suite-danger dark:text-suite-danger-dark">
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
                      <span className="text-suite-muted dark:text-suite-muted-dark">
                        {item.completedText ? ' ' : ''}
                        {item.partialText}
                      </span>
                    )}
                  </p>
                ) : (
                  <section
                    key={item.id}
                    data-minutes-summary-card="true"
                    className="rounded-lg border border-suite-border bg-suite-subtle dark:border-suite-border-dark dark:bg-suite-subtle-dark"
                  >
                    <Button
                      variant="ghost"
                      aria-expanded={item.expanded}
                      className="h-auto w-full justify-between px-3 py-2.5 text-start"
                      onClick={() => dispatch(toggleMinutesCard(item.id))}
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
            </>
          )}
        </div>

        <footer className="flex shrink-0 justify-end border-t border-suite-border px-4 py-2.5 dark:border-suite-border-dark">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="soft"
                size="icon"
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
        </footer>
      </div>
    </TooltipProvider>
  );
};

export default MinutesPanel;
