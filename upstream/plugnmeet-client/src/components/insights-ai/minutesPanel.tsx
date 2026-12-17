import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useAppDispatch, useAppSelector } from '../../store';
import {
  closeActiveSidePanel,
  updateDisplayInsightsAISettingsModal,
} from '../../store/slices/bottomIconsActivitySlice';
import MeetingSummarization from './meeting-summarization/settings';

const StatusPill: React.FC<{ active: boolean; label: string }> = ({ active, label }) => (
  <span
    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
      active
        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
    }`}
  >
    <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-emerald-500' : 'bg-slate-400'}`} />
    {label}
  </span>
);

const MinutesPanel: React.FC = () => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [errorMsg, setErrorMsg] = useState<string | undefined>();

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

  return (
    <div className="flex h-full flex-col bg-white dark:bg-dark-primary">
      <div className="flex items-center justify-between border-b border-Gray-100 px-4 py-3 dark:border-Gray-800">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-Gray-950 dark:text-white">
            {t('productRoom.minutes.title')}
          </h3>
          <StatusPill
            active={summarizationEnabled}
            label={
              summarizationEnabled
                ? t('productRoom.minutes.generating')
                : t('productRoom.minutes.idle')
            }
          />
        </div>
        <div className="flex items-center gap-1">
          {aiAllowed && isAdmin && (
            <button
              type="button"
              onClick={openAiSettings}
              title={t('footer.menus.ai-settings')}
              className="rounded-lg px-2 py-1 text-xs text-Gray-500 transition hover:bg-Gray-100 dark:text-Gray-400 dark:hover:bg-Gray-800"
            >
              {t('productRoom.minutes.settings')}
            </button>
          )}
          <button
            type="button"
            onClick={closePanel}
            aria-label={t('productRoom.minutes.close')}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-Gray-500 transition hover:bg-Gray-100 dark:text-Gray-400 dark:hover:bg-Gray-800"
          >
            ✕
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="rounded-xl border border-[#1478F0]/15 bg-[#F4F8FF] p-3.5 dark:border-[#3B8DFF]/20 dark:bg-[#1D2735]">
          <h4 className="text-sm font-semibold text-Gray-950 dark:text-white">
            {t('productRoom.minutes.overview')}
          </h4>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <StatusPill
              active={transcriptionEnabled}
              label={
                transcriptionEnabled
                  ? t('productRoom.minutes.asrOn')
                  : t('productRoom.minutes.asrOff')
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
          <p className="mt-2.5 text-xs leading-relaxed text-Gray-600 dark:text-Gray-300">
            {summarizationEnabled
              ? t('productRoom.minutes.overviewActive')
              : t('productRoom.minutes.overviewIdle')}
          </p>
        </div>

        {errorMsg && (
          <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600 dark:bg-red-950/40 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {summarizationAllowed ? (
          <div className="mt-4">
            <h4 className="mb-2 text-xs font-semibold text-Gray-500 dark:text-Gray-400">
              {t('productRoom.minutes.summarySettings')}
            </h4>
            <div className="overflow-hidden rounded-xl border border-Gray-200 dark:border-Gray-800">
              <MeetingSummarization setErrorMsg={setErrorMsg} closeModal={() => undefined} />
            </div>
            {summarizationEnabled && (
              <div className="mt-4 rounded-xl border border-Gray-100 bg-Gray-50 p-3.5 dark:border-Gray-800 dark:bg-dark-secondary">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-[#E5F0FF] px-2 py-0.5 text-xs font-medium text-[#1478F0] dark:bg-[#253B56] dark:text-[#3B8DFF]">
                    {t('productRoom.minutes.assistantName')}
                  </span>
                  <span className="text-[11px] text-Gray-400">
                    {t('productRoom.minutes.justNow')}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-Gray-700 dark:text-Gray-300">
                  {t('productRoom.minutes.timelineHint')}
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-4 flex flex-col items-center rounded-xl border border-dashed border-Gray-200 px-4 py-10 text-center dark:border-Gray-800">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-Gray-100 text-xl text-Gray-400 dark:bg-Gray-800 dark:text-Gray-500">
              ✦
            </div>
            <p className="mt-3 text-sm font-medium text-Gray-800 dark:text-Gray-200">
              {t('productRoom.minutes.notConfigured')}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-Gray-500 dark:text-Gray-400">
              {t('productRoom.minutes.notConfiguredHint')}
            </p>
            {aiAllowed && isAdmin && (
              <button
                type="button"
                onClick={openAiSettings}
                className="mt-4 rounded-lg bg-[#1478F0] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0f68d4] dark:bg-[#3B8DFF]"
              >
                {t('productRoom.minutes.configureNow')}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2.5 border-t border-Gray-100 px-4 py-3 dark:border-Gray-800">
        <span
          className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white ${
            aiAllowed ? 'bg-emerald-500' : 'bg-Gray-400 dark:bg-Gray-600'
          }`}
        >
          AI
        </span>
        <div className="min-w-0">
          <p className="text-xs font-medium text-Gray-800 dark:text-Gray-200">
            {t('productRoom.minutes.assistantName')}
          </p>
          <p className="truncate text-[11px] text-Gray-500 dark:text-Gray-400">
            {t('productRoom.minutes.assistantTagline')}
          </p>
        </div>
      </div>
    </div>
  );
};

export default MinutesPanel;
