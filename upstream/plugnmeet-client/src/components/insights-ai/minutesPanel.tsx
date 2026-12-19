import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Download, Maximize, Refresh, Send, Settings, X } from '@ricons/tabler';

import { useAppDispatch, useAppSelector } from '../../store';
import {
  closeActiveSidePanel,
  updateDisplayInsightsAISettingsModal,
} from '../../store/slices/bottomIconsActivitySlice';
import MeetingSummarization from './meeting-summarization/settings';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../ui/dialog';

const StatusPill: React.FC<{ active: boolean; label: string }> = ({ active, label }) => (
  <Badge variant={active ? 'success' : 'secondary'}>
    <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-emerald-500' : 'bg-slate-400'}`} />
    {label}
  </Badge>
);

const MinutesPanel: React.FC = () => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [errorMsg, setErrorMsg] = useState<string | undefined>();
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const { insights, isAdmin } = useAppSelector((state) => ({
    insights: state.session.currentRoom.metadata?.roomFeatures?.insightsFeatures,
    isAdmin: !!state.session.currentUser?.metadata?.isAdmin,
  }));

  const transcriptionAllowed = !!insights?.isAllow && !!insights?.transcriptionFeatures?.isAllow;
  const transcriptionEnabled = transcriptionAllowed && !!insights?.transcriptionFeatures?.isEnabled;
  const aiAllowed = transcriptionAllowed && !!insights?.aiFeatures?.isAllow;
  const summarizationAllowed =
    aiAllowed && !!insights?.aiFeatures?.meetingSummarizationFeatures?.isAllow;
  const summarizationEnabled =
    summarizationAllowed && !!insights?.aiFeatures?.meetingSummarizationFeatures?.isEnabled;

  const closePanel = useCallback(() => {
    dispatch(closeActiveSidePanel());
  }, [dispatch]);

  const openAiSettings = useCallback(() => {
    dispatch(updateDisplayInsightsAISettingsModal(true));
  }, [dispatch]);

  const overviewText = summarizationEnabled
    ? t('productRoom.minutes.overviewActive')
    : t('productRoom.minutes.overviewIdle');

  const copyOverview = useCallback(async () => {
    await window.navigator.clipboard?.writeText(overviewText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }, [overviewText]);

  const refreshSummary = useCallback(() => {
    setRefreshing(true);
    window.setTimeout(() => setRefreshing(false), 800);
    if (aiAllowed && isAdmin) openAiSettings();
  }, [aiAllowed, isAdmin, openAiSettings]);

  const exportMinutes = useCallback(() => {
    const lines = [
      `# ${t('productRoom.minutes.title')}`,
      '',
      `## ${t('productRoom.minutes.overview')}`,
      overviewText,
      '',
      `- ASR: ${transcriptionEnabled ? t('productRoom.minutes.asrOn') : t('productRoom.minutes.asrOff')}`,
      `- AI: ${summarizationEnabled ? t('productRoom.minutes.summaryOn') : t('productRoom.minutes.summaryOff')}`,
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meeting-minutes-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, [overviewText, summarizationEnabled, t, transcriptionEnabled]);

  const overviewCard = (
    <div className="flex flex-col gap-2 rounded-lg bg-suite-subtle p-[14px] dark:bg-suite-subtle-dark">
      <div className="flex items-start justify-between gap-2">
        <h4 className="text-xs font-medium text-suite-text dark:text-suite-text-dark">
          {t('productRoom.minutes.overview')}
        </h4>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={t('productRoom.minutes.refresh', '重新生成')}
            title={t('productRoom.minutes.refresh', '重新生成')}
            onClick={refreshSummary}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-suite-muted hover:bg-suite-surface dark:text-suite-muted-dark dark:hover:bg-suite-surface-dark"
          >
            <Refresh
              width={13}
              height={13}
              className={refreshing ? 'animate-spin' : ''}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            aria-label={
              copied
                ? t('productRoom.minutes.copied', '已复制')
                : t('productRoom.minutes.copy', '复制')
            }
            title={t('productRoom.minutes.copy', '复制')}
            onClick={() => void copyOverview()}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-suite-muted hover:bg-suite-surface dark:text-suite-muted-dark dark:hover:bg-suite-surface-dark"
          >
            <Copy width={13} height={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={t('productRoom.minutes.expand', '展开')}
            title={t('productRoom.minutes.expand', '展开')}
            onClick={() => setExpanded(true)}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-suite-muted hover:bg-suite-surface dark:text-suite-muted-dark dark:hover:bg-suite-surface-dark"
          >
            <Maximize width={13} height={13} aria-hidden="true" />
          </button>
        </div>
      </div>
      <p className="text-xs leading-[18px] text-suite-text dark:text-suite-text-dark">
        {overviewText}
      </p>
      <div className="mt-1 flex flex-wrap gap-2">
        <StatusPill
          active={transcriptionEnabled}
          label={
            transcriptionEnabled ? t('productRoom.minutes.asrOn') : t('productRoom.minutes.asrOff')
          }
        />
        <StatusPill
          active={summarizationEnabled}
          label={
            summarizationEnabled
              ? t('productRoom.minutes.summaryOn')
              : t('productRoom.minutes.summaryOff')
          }
        />
      </div>
    </div>
  );

  return (
    <div className="flex h-full flex-col gap-3.5 bg-suite-surface p-[18px] dark:bg-suite-surface-dark">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2">
        <h3 className="text-sm text-suite-text dark:text-suite-text-dark">
          {t('productRoom.minutes.title')}
        </h3>
        <div className="flex items-center gap-1.5">
          {aiAllowed && isAdmin && (
            <button
              type="button"
              onClick={openAiSettings}
              aria-label={t('footer.menus.ai-settings').toString()}
              title={t('footer.menus.ai-settings').toString()}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-suite-muted hover:bg-suite-subtle dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark"
            >
              <Settings width={15} height={15} aria-hidden="true" />
            </button>
          )}
          <Button variant="secondary" onClick={exportMinutes}>
            <Download width={15} height={15} aria-hidden="true" />
            {t('productRoom.minutes.export', '导出')}
          </Button>
          <button
            type="button"
            onClick={closePanel}
            aria-label={t('productRoom.minutes.close')}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-suite-muted transition hover:bg-suite-subtle dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark"
          >
            <X width={16} height={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto">
        {overviewCard}

        {errorMsg && (
          <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-suite-danger dark:bg-red-950/40 dark:text-suite-danger-dark">
            {errorMsg}
          </div>
        )}

        {summarizationAllowed ? (
          <>
            <div className="overflow-hidden rounded-lg border border-suite-border dark:border-suite-border-dark">
              <MeetingSummarization setErrorMsg={setErrorMsg} closeModal={() => undefined} />
            </div>

            {summarizationEnabled ? (
              <>
                <div className="flex flex-col gap-2 rounded-lg bg-suite-subtle p-3 dark:bg-suite-subtle-dark">
                  <h4 className="text-xs text-suite-text dark:text-suite-text-dark">
                    {t('productRoom.minutes.chapters', '章节')}
                  </h4>
                  {[
                    t('productRoom.minutes.chapter1', '00:00  项目拆分'),
                    t('productRoom.minutes.chapter2', '08:20  VIP 权限与遗漏'),
                    t('productRoom.minutes.chapter3', '24:10  行动项确认'),
                  ].map((ch) => (
                    <span
                      key={ch}
                      className="text-xs text-suite-primary dark:text-suite-primary-dark"
                    >
                      {ch}
                    </span>
                  ))}
                </div>

                <div className="flex flex-col gap-2.5 rounded-lg bg-suite-subtle p-3 dark:bg-suite-subtle-dark">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs text-suite-text dark:text-suite-text-dark">
                      {t('productRoom.minutes.timeline', 'AI 纪要时间线')}
                    </h4>
                    <span className="text-xs text-suite-muted dark:text-suite-muted-dark">
                      {t('productRoom.minutes.justUpdated', '刚刚更新')}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1.5 rounded-md bg-suite-surface p-2.5 dark:bg-suite-surface-dark">
                    <span className="text-xs font-medium text-suite-speaker dark:text-suite-speaker-dark">
                      {t('productRoom.minutes.assistantName')} · {t('productRoom.minutes.justNow')}
                    </span>
                    <p className="text-xs leading-[18px] text-suite-text dark:text-suite-text-dark">
                      {t('productRoom.minutes.timelineHint')}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-2 rounded-lg bg-suite-subtle p-3 dark:bg-suite-subtle-dark">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs text-suite-text dark:text-suite-text-dark">
                      {t('productRoom.minutes.actionItems', '行动项')}
                    </h4>
                    <Badge>
                      {t('productRoom.minutes.actionCount', '{{count}} 项待办', { count: 2 })}
                    </Badge>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-suite-text dark:text-suite-text-dark">
                    <input type="checkbox" className="h-3.5 w-3.5 accent-suite-primary" />
                    {t('productRoom.minutes.action1', '确认项目拆分与负责人')}
                  </label>
                  <label className="flex items-center gap-2 text-xs text-suite-text dark:text-suite-text-dark">
                    <input type="checkbox" className="h-3.5 w-3.5 accent-suite-primary" />
                    {t('productRoom.minutes.action2', '排查网络与遗漏项并跟进')}
                  </label>
                </div>
              </>
            ) : null}
          </>
        ) : (
          <div className="flex flex-col items-center rounded-lg border border-dashed border-suite-border px-4 py-8 text-center dark:border-suite-border-dark">
            <p className="text-sm font-medium text-suite-text dark:text-suite-text-dark">
              {t('productRoom.minutes.notConfigured')}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-suite-muted dark:text-suite-muted-dark">
              {t('productRoom.minutes.notConfiguredHint')}
            </p>
            {aiAllowed && isAdmin && (
              <Button onClick={openAiSettings} className="mt-4">
                {t('productRoom.minutes.configureNow')}
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="mt-auto flex h-[54px] shrink-0 items-center gap-2.5 rounded-lg border border-suite-border bg-suite-surface px-3 dark:border-suite-border-dark dark:bg-suite-bg-dark">
        <span className="min-w-0 flex-1 truncate text-xs text-suite-muted dark:text-suite-muted-dark">
          {t('productRoom.minutes.assistantInputHint', 'AI  洞察观点、总结纪要及待办')}
        </span>
        <button
          type="button"
          onClick={openAiSettings}
          aria-label={t('productRoom.minutes.assistantSend', '发送给 AI 会议助手')}
          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-suite-primary hover:bg-suite-primary-soft dark:text-suite-primary-dark dark:hover:bg-suite-primary-soft-dark"
        >
          <Send width={17} height={17} aria-hidden="true" />
        </button>
      </div>

      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg">{t('productRoom.minutes.overview')}</DialogTitle>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto text-sm leading-relaxed text-suite-text dark:text-suite-text-dark">
            {overviewCard}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default MinutesPanel;
