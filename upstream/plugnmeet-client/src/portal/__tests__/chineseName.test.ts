// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  CHINESE_NAME_HINT,
  CHINESE_NAME_PLACEHOLDER,
  CHINESE_NAME_TOO_LONG,
  validateChineseName,
} from '../components/CreateUserDialog';

describe('user Chinese name validation (UI-20261231-02 / 08, 30)', () => {
  it('allows an empty optional value', () => {
    expect(validateChineseName('')).toBe('');
    expect(validateChineseName('   ')).toBe('');
  });

  it('counts runes and rejects values over 64 characters', () => {
    expect(validateChineseName('林'.repeat(64))).toBe('');
    expect(validateChineseName('😀'.repeat(64))).toBe('');
    expect(validateChineseName('林'.repeat(65))).toBe(CHINESE_NAME_TOO_LONG);
    expect(CHINESE_NAME_TOO_LONG).toBe('中文名最长 64 个字符');
  });

  it('keeps the exact placeholder and hint copy', () => {
    expect(CHINESE_NAME_PLACEHOLDER).toBe('请输入中文名，最长 64 个字符');
    expect(CHINESE_NAME_HINT).toBe('用于列表与卡片展示；留空时显示 —，最长 64 个字符');
  });
});
