import { describe, expect, it } from 'vitest';
import {
  getTranscriptSeparator,
  hasTranscriptWord,
  joinTranscriptText,
  normalizeTranscriptText,
} from '../transcriptText';

describe('language-aware transcript text joining', () => {
  it('trims and collapses internal consecutive whitespace in each side', () => {
    expect(normalizeTranscriptText('  你好   世界  ')).toBe('你好 世界');
    expect(normalizeTranscriptText('\n hello \t world \n')).toBe('hello world');
    expect(joinTranscriptText('  hello  ', '  world  ')).toBe('hello world');
    expect(joinTranscriptText('', '  你好  ')).toBe('你好');
    expect(joinTranscriptText(' 你好 ', '   ')).toBe('你好');
    expect(joinTranscriptText('   ', '')).toBe('');
  });

  it('joins adjacent Chinese words and Chinese punctuation without spaces', () => {
    expect(joinTranscriptText('你好，', '世界！')).toBe('你好，世界！');
    expect(joinTranscriptText('你好。', '我们继续')).toBe('你好。我们继续');
    expect(joinTranscriptText('今天', '。')).toBe('今天。');
    expect(joinTranscriptText('「', '你好')).toBe('「你好');
    expect(joinTranscriptText('（', '重点')).toBe('（重点');
    expect(joinTranscriptText('你好', '」')).toBe('你好」');
  });

  it('puts no space before punctuation and after opening brackets', () => {
    expect(joinTranscriptText('hello', ', world')).toBe('hello, world');
    expect(joinTranscriptText('hello', '!')).toBe('hello!');
    expect(joinTranscriptText('hello', '?')).toBe('hello?');
    expect(joinTranscriptText('(', 'hello world)')).toBe('(hello world)');
    expect(getTranscriptSeparator('(', 'hello')).toBe('');
    expect(joinTranscriptText('（', '英文')).toBe('（英文');
  });

  it('joins Chinese and Latin/digits without spaces in either direction', () => {
    expect(joinTranscriptText('中文', 'hello')).toBe('中文hello');
    expect(joinTranscriptText('hello', '中文')).toBe('hello中文');
    expect(joinTranscriptText('第', '2026')).toBe('第2026');
    expect(joinTranscriptText('2026', '年')).toBe('2026年');
  });

  it('keeps a single space between English words or numbers', () => {
    expect(joinTranscriptText('hello', 'world')).toBe('hello world');
    expect(joinTranscriptText('123', '456')).toBe('123 456');
    expect(joinTranscriptText('hello', '(world)')).toBe('hello (world)');
    expect(getTranscriptSeparator('hello', 'world')).toBe(' ');
    expect(getTranscriptSeparator('你好', '世界')).toBe('');
    expect(getTranscriptSeparator('你好', 'hello')).toBe('');
  });

  it('never produces whitespace between Chinese characters/punctuation across joined boundaries', () => {
    const lefts = ['你好', '你好。', '你好，', '「你好', 'hello', '你好（'];
    const rights = ['世界', '。', '，世界', 'world', '！好'];
    for (const l of lefts) {
      for (const r of rights) {
        const joined = joinTranscriptText(l, r);
        expect(joined).not.toMatch(/[一-龥。，、！？；：]\s+[一-龥]/u);
      }
    }
  });

  it('distinguishes word-bearing text from punctuation-only or whitespace-only chunks', () => {
    expect(hasTranscriptWord('。！？')).toBe(false);
    expect(hasTranscriptWord('  \n ')).toBe(false);
    expect(hasTranscriptWord('')).toBe(false);
    expect(hasTranscriptWord('你。')).toBe(true);
    expect(hasTranscriptWord('abc,')).toBe(true);
    expect(hasTranscriptWord('123。')).toBe(true);
  });
});
