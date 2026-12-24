import { describe, expect, it } from 'vitest';
import type { InsightsSupportedLangInfo } from 'plugnmeet-protocol-js';

import { buildSubtitleLangs, resolveEffectiveSubtitleLang } from '../subtitleLangs';

const lang = (code: string, name: string, locale: string): InsightsSupportedLangInfo =>
  ({ code, name, locale }) as InsightsSupportedLangInfo;

const SELECT_LABEL = '选择一种语言';

describe('buildSubtitleLangs', () => {
  it('builds options from spoken language locales, not from the translation map', () => {
    const speechLangsMap = new Map<string, InsightsSupportedLangInfo>([
      ['zh', lang('zh', '中文', 'zh-CN')],
      ['en', lang('en', 'English', 'en-US')],
    ]);
    const translationLangsMap = new Map<string, InsightsSupportedLangInfo>();

    const options = buildSubtitleLangs({
      speechLangs: ['zh', 'en'],
      transLangs: [],
      speechLangsMap,
      translationLangsMap,
      selectLabel: SELECT_LABEL,
    });

    expect(options).toEqual([
      { code: '', name: SELECT_LABEL },
      { code: 'zh-CN', name: '中文' },
      { code: 'en-US', name: 'English' },
    ]);
  });

  it('keeps spoken locale options even when the translation service is unavailable', () => {
    const speechLangsMap = new Map<string, InsightsSupportedLangInfo>([
      ['zh', lang('zh', '中文', 'zh-CN')],
    ]);
    // translationLangsMap stays empty because the backend answered
    // status=false for the TRANSLATION service (e.g. Aliyun Bailian).
    const options = buildSubtitleLangs({
      speechLangs: ['zh'],
      transLangs: undefined,
      speechLangsMap,
      translationLangsMap: new Map(),
      selectLabel: SELECT_LABEL,
    });

    expect(options.length).toBeGreaterThan(1);
    expect(options[1]).toEqual({ code: 'zh-CN', name: '中文' });
  });

  it('merges non-duplicate translation target languages with readable names', () => {
    const speechLangsMap = new Map<string, InsightsSupportedLangInfo>([
      ['zh', lang('zh', '中文', 'zh-CN')],
    ]);
    const translationLangsMap = new Map<string, InsightsSupportedLangInfo>([
      ['bn', lang('bn', 'Bengali', 'bn-BD')],
    ]);

    const options = buildSubtitleLangs({
      speechLangs: ['zh'],
      transLangs: ['bn'],
      speechLangsMap,
      translationLangsMap,
      selectLabel: SELECT_LABEL,
    });

    expect(options).toContainEqual({ code: 'bn', name: 'Bengali' });
    // no duplicates for overlapping codes
    expect(options.filter((o) => o.code === 'zh-CN').length).toBe(1);
  });

  it('always keeps the placeholder option first and never emits empty-code entries', () => {
    const options = buildSubtitleLangs({
      speechLangs: undefined,
      transLangs: undefined,
      speechLangsMap: new Map(),
      translationLangsMap: new Map(),
      selectLabel: SELECT_LABEL,
    });

    expect(options).toEqual([{ code: '', name: SELECT_LABEL }]);
  });
});

describe('resolveEffectiveSubtitleLang', () => {
  const speechLangsMap = new Map<string, InsightsSupportedLangInfo>([
    ['zh', lang('zh', '中文', 'zh-CN')],
  ]);

  it('returns the user-selected language when set', () => {
    expect(
      resolveEffectiveSubtitleLang('en-US', { defaultSubtitleLang: 'zh-CN' }, speechLangsMap),
    ).toBe('en-US');
  });

  it('falls back to the room default subtitle language', () => {
    expect(resolveEffectiveSubtitleLang('', { defaultSubtitleLang: 'zh-CN' }, speechLangsMap)).toBe(
      'zh-CN',
    );
  });

  it('falls back to the first allowed spoken language locale', () => {
    expect(resolveEffectiveSubtitleLang('', { allowedSpokenLangs: ['zh'] }, speechLangsMap)).toBe(
      'zh-CN',
    );
  });

  it('treats whitespace-only selections as empty', () => {
    expect(
      resolveEffectiveSubtitleLang('   ', { defaultSubtitleLang: 'zh-CN' }, speechLangsMap),
    ).toBe('zh-CN');
  });

  it('returns empty string only when no language source exists at all', () => {
    expect(resolveEffectiveSubtitleLang('', {}, speechLangsMap)).toBe('');
  });
});
