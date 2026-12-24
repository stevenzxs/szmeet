import { once } from 'es-toolkit';
import { InsightsServiceType, InsightsSupportedLangInfo } from 'plugnmeet-protocol-js';

import { getSupportedLanguages } from './apiConnections';
import { buildSubtitleLangs, resolveEffectiveSubtitleLang, SupportedLangs } from './subtitleLangs';
import { store } from '../../../store';
import i18n from '../../../helpers/i18n';

// Create Maps for efficient lookups (O(1) complexity)
const speechLangsMap = new Map<string, InsightsSupportedLangInfo>();
//supportedSpeechToTextLangs.map((lang) => [lang.code, lang]),
const translationLangsMap = new Map<string, InsightsSupportedLangInfo>();
// supportedTranslationLangs.map((lang) => [lang.code, lang]),

const getSubtitleLangs = (speechLangs?: string[], transLangs?: string[]): Array<SupportedLangs> => {
  // If the language lists are not provided, fall back to the Redux store.
  if (!speechLangs || !transLangs) {
    const transcriptionFeatures =
      store.getState().session.currentRoom.metadata?.roomFeatures?.insightsFeatures
        ?.transcriptionFeatures;
    if (!speechLangs) {
      speechLangs = transcriptionFeatures?.allowedSpokenLangs;
    }
    if (!transLangs) {
      transLangs = transcriptionFeatures?.allowedTransLangs;
    }
  }

  // Options are always based on the supported spoken languages (locales).
  // The translation list is merged in addition when available, but an empty
  // translation list (backend without a translation service) must never
  // leave only the placeholder option behind.
  return buildSubtitleLangs({
    speechLangs,
    transLangs,
    speechLangsMap,
    translationLangsMap,
    selectLabel: i18n.t('speech-services.select-one-lang'),
  });
};

/**
 * Returns the subtitle language that should currently be used for matching
 * incoming subtitle messages: the user's selection, falling back to the
 * room's default subtitle language and then to the first allowed spoken
 * language's locale. Never returns an empty string when any language source
 * is available, so subtitles are never silently dropped.
 */
export const getEffectiveSubtitleLang = (): string => {
  const state = store.getState();
  const transcriptionFeatures =
    state.session.currentRoom.metadata?.roomFeatures?.insightsFeatures?.transcriptionFeatures;
  return resolveEffectiveSubtitleLang(
    state.speechServices.selectedSubtitleLang,
    {
      defaultSubtitleLang: transcriptionFeatures?.defaultSubtitleLang,
      allowedSpokenLangs: transcriptionFeatures?.allowedSpokenLangs,
    },
    speechLangsMap,
  );
};

export const supportedTranscriptionLangs = once(async () => {
  const res = await getSupportedLanguages(InsightsServiceType.TRANSCRIPTION);
  if (res.status) {
    return res.languages.map((l) => {
      speechLangsMap.set(l.code, l);
      return {
        value: l.code,
        text: l.name,
      };
    });
  }
  return [];
});

export const supportedTranslationLangs = once(async () => {
  const res = await getSupportedLanguages(InsightsServiceType.TRANSLATION);
  if (res.status) {
    return res.languages.map((l) => {
      translationLangsMap.set(l.code, l);
      return {
        value: l.code,
        text: l.name,
      };
    });
  }
  return [];
});

export { speechLangsMap, translationLangsMap, getSubtitleLangs };
