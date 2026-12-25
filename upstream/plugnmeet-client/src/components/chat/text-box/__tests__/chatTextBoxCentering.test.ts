import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { computeAutosizeHeight } from '../useAutosizeTextArea';

/*
 * UI-20261225-01 (TC-MR-002): the chat input placeholder and single-line text
 * must be vertically centered (text line-box center vs. the 46px input frame
 * and the send button, deviation ≤ 2px) from the very first mount, and
 * multi-line input must keep a readable line-height (1.2–1.9 × font-size;
 * 12px font ⇒ 14.4–22.8px, never a 28px leading hack).
 *
 * Root cause of the first-show misalignment: callers passed
 * `textAreaRef.current` during render, which is null on the first render, so
 * the effect that sets the inline height never ran until the value changed.
 * The hook must take the ref object and read `.current` inside the effect.
 */

const chatTextBoxDir = join(import.meta.dirname, '..');
const chatIndexSource = readFileSync(join(chatTextBoxDir, 'index.tsx'), 'utf8');
const hookSource = readFileSync(join(chatTextBoxDir, 'useAutosizeTextArea.tsx'), 'utf8');
const insightsTextBoxSource = readFileSync(
  join(import.meta.dirname, '../../../insights-ai/ai-text-chat/display/textBoxArea.tsx'),
  'utf8',
);

// 12px font (text-xs) and 20px leading (leading-5) as authored in index.tsx.
const FONT_SIZE_PX = 12;
const LINE_HEIGHT_PX = 20;

describe('computeAutosizeHeight', () => {
  it('adds border widths for border-box textareas', () => {
    expect(computeAutosizeHeight(40, 'border-box', 2, 2)).toBe(44);
  });

  it('uses scrollHeight as-is for content-box textareas', () => {
    expect(computeAutosizeHeight(40, 'content-box', 2, 2)).toBe(40);
  });

  it('keeps a single 20px line at 20px so it centers in the 46px frame', () => {
    expect(computeAutosizeHeight(20, 'border-box', 0, 0)).toBe(20);
  });
});

describe('useAutosizeTextArea ref contract', () => {
  it('accepts a ref object and reads .current inside the effect (mount-first sizing)', () => {
    expect(hookSource).toContain('RefObject<HTMLTextAreaElement | null>');
    // The element must be read inside the effect, not captured during render.
    expect(hookSource).toContain('textAreaRef.current');
    expect(hookSource).toContain('useEffect');
  });

  it('is consumed via the ref object (not .current) in both call sites', () => {
    expect(chatIndexSource).toContain('useAutosizeTextArea(textAreaRef, message)');
    expect(chatIndexSource).not.toContain('useAutosizeTextArea(textAreaRef.current');
    expect(insightsTextBoxSource).toContain('useAutosizeTextArea(textAreaRef, message)');
    expect(insightsTextBoxSource).not.toContain('useAutosizeTextArea(textAreaRef.current');
  });
});

describe('chat input vertical centering classes (UI-20261225-01)', () => {
  it('sizes the textarea from content with a 20px floor instead of a fixed 28px', () => {
    const classMatch = chatIndexSource.match(/<textarea[\s\S]*?className="([^"]*)"/);
    expect(classMatch).not.toBeNull();
    const className = classMatch?.[1] ?? '';

    expect(className).toContain('h-5');
    expect(className).toContain('min-h-[20px]');
    expect(className).toContain('max-h-28');
    expect(className).not.toContain('h-7');
  });

  it('uses leading-5 (20px) so multi-line keeps a readable line-height', () => {
    const classMatch = chatIndexSource.match(/<textarea[\s\S]*?className="([^"]*)"/);
    const className = classMatch?.[1] ?? '';

    expect(className).toContain('text-xs');
    expect(className).toContain('leading-5');
    expect(className).not.toContain('leading-7');

    const ratio = LINE_HEIGHT_PX / FONT_SIZE_PX;
    expect(ratio).toBeGreaterThanOrEqual(1.2);
    expect(ratio).toBeLessThanOrEqual(1.9);
  });

  it('keeps the 46px input row vertically centering its children', () => {
    expect(chatIndexSource).toContain('min-h-[46px] w-full items-center');
  });
});
