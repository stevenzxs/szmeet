import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * UI-20261225-02 (TC-MU-004): the Export menu entry and the whole
 * export-hub dialog must read in Chinese for zh-CN users.
 *   - `header.menus.export` = 「导出会议数据」(menu item must contain 导出
 *     and must not contain the English word Export)
 *   - top-level `export-hub` block: exactly the same 47 keys as `en`,
 *     one-to-one, with identical {{...}} interpolation placeholders
 *   - every rendered zh value must be free of any [A-Za-z]{4,} English word
 *     (TXT / CSV three-letter format abbreviations are allowed)
 */

const localesDir = join(import.meta.dirname, '../');
const en = JSON.parse(readFileSync(join(localesDir, 'en/translation.json'), 'utf8'));
const zhCn = JSON.parse(readFileSync(join(localesDir, 'zh-CN/translation.json'), 'utf8'));

const PLACEHOLDER = /\{\{[^}]+\}\}/g;

const stripPlaceholders = (value: string): string => value.replace(PLACEHOLDER, '');

describe('zh-CN export-hub terms (UI-20261225-02)', () => {
  it('header.menus.export is 导出会议数据', () => {
    expect(zhCn.header.menus.export).toBe('导出会议数据');
    expect(zhCn.header.menus.export).not.toContain('Export');
  });

  it('export-hub exists with exactly the same 47 keys as en', () => {
    const enKeys = Object.keys(en['export-hub']).sort();
    const zhKeys = Object.keys(zhCn['export-hub'] ?? {}).sort();

    expect(enKeys).toHaveLength(47);
    expect(zhKeys).toEqual(enKeys);
  });

  it('every zh value keeps the same interpolation placeholders as en', () => {
    for (const key of Object.keys(en['export-hub'])) {
      const enPh = (en['export-hub'][key].match(PLACEHOLDER) ?? []).sort();
      const zhPh = ((zhCn['export-hub'][key] as string).match(PLACEHOLDER) ?? []).sort();
      expect(zhPh, `export-hub.${key} placeholders`).toEqual(enPh);
    }
  });

  it('no zh value contains any English word of 4+ letters', () => {
    for (const key of Object.keys(zhCn['export-hub'])) {
      const rendered = stripPlaceholders(zhCn['export-hub'][key] as string);
      const englishWords = rendered.match(/[A-Za-z]{4,}/g) ?? [];
      expect(englishWords, `export-hub.${key} contains English: ${englishWords.join(',')}`).toEqual(
        [],
      );
    }
  });

  it('existing neighbouring header menu keys stay untouched', () => {
    expect(zhCn.header.menus.settings).toBe('设置');
    expect(zhCn.header.menus['keyboard-shortcuts']).toBe('键盘快捷键');
    expect(zhCn.header.menus.menu).toBe('菜单');
    expect(zhCn.header.menus.logout).toBe('离开会议');
  });
});
