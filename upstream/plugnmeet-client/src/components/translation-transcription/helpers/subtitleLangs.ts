import type { InsightsSupportedLangInfo } from 'plugnmeet-protocol-js';

export type SupportedLangs = {
  name: string;
  code: string;
};

export interface BuildSubtitleLangsOptions {
  speechLangs?: string[];
  transLangs?: string[];
  speechLangsMap: Map<string, InsightsSupportedLangInfo>;
  translationLangsMap: Map<string, InsightsSupportedLangInfo>;
  selectLabel: string;
}

/**
 * Builds the subtitle language dropdown options.
 *
 * The options are always derived from the supported *spoken* languages:
 * subtitle messages carry spoken locales (e.g. `zh-CN` for the spoken code
 * `zh`), so each spoken code contributes its `locale` with a readable name.
 * Translation target languages are merged in addition when available, but an
 * empty translation list (e.g. the backend has no translation service
 * configured and returns `status=false`) must never shrink the list down to
 * the placeholder option only.
 */
export const buildSubtitleLangs = ({
  speechLangs,
  transLangs,
  speechLangsMap,
  translationLangsMap,
  selectLabel,
}: BuildSubtitleLangsOptions): SupportedLangs[] => {
  // locale code -> readable name
  const uniqueLangs = new Map<string, string>();

  // 1. spoken languages: subtitle text arrives with the spoken locale
  speechLangs?.forEach((code) => {
    const info = speechLangsMap.get(code);
    const locale = info?.locale ?? '';
    if (locale !== '' && !uniqueLangs.has(locale)) {
      uniqueLangs.set(locale, info?.name || locale);
    }
  });

  // 2. translation target languages (optional, may be unsupported by backend)
  transLangs?.forEach((code) => {
    if (code && !uniqueLangs.has(code)) {
      uniqueLangs.set(code, translationLangsMap.get(code)?.name ?? code);
    }
  });

  const availableLangs = Array.from(uniqueLangs, ([code, name]) => ({ code, name })).filter(
    (l) => l.code !== '' && l.name !== '',
  );

  // Prepend the "Select" placeholder; it must never be treated as a real,
  // submittable language value by callers.
  return [
    {
      name: selectLabel,
      code: '',
    },
    ...availableLangs,
  ];
};

export interface SubtitleLangFallbackSource {
  defaultSubtitleLang?: string;
  allowedSpokenLangs?: string[];
}

/**
 * Resolves the subtitle language that should actually be used for matching
 * incoming subtitle messages. Falls back to the room's configured default
 * subtitle language, then to the locale of the first allowed spoken language.
 * An empty selected language must never be returned here: an empty language
 * would make `handleSpeechSubtitleText` silently drop every message.
 */
export const resolveEffectiveSubtitleLang = (
  selectedLang: string | undefined,
  source: SubtitleLangFallbackSource,
  speechLangsMap: Map<string, InsightsSupportedLangInfo>,
): string => {
  const selected = selectedLang?.trim() ?? '';
  if (selected !== '') {
    return selected;
  }
  if (source.defaultSubtitleLang) {
    return source.defaultSubtitleLang;
  }
  const firstSpoken = source.allowedSpokenLangs?.[0];
  if (firstSpoken) {
    return speechLangsMap.get(firstSpoken)?.locale ?? '';
  }
  return '';
};
