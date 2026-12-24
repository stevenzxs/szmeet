import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * UI-20261224-04: dialogs must be viewport-centered from the very first frame.
 *
 * Centering comes from `fixed top-1/2 left-1/2` plus Tailwind v4's translate
 * utilities (the CSS `translate` property). The data-slot animation below may
 * only ever animate `transform: scale(...)` around the dialog's own center —
 * a translate() inside those keyframes would compose with the utility
 * translate and shove the dialog off-center for the whole animation, snapping
 * back when the animation ends.
 */

const keyframesCss = readFileSync(
  join(import.meta.dirname, '../../../styles/keyframes-animation.css'),
  'utf8',
);
const dialogSource = readFileSync(join(import.meta.dirname, '../dialog.tsx'), 'utf8');

function keyframesBlock(name: string): string {
  const start = keyframesCss.indexOf('@keyframes ' + name);
  if (start === -1) throw new Error('@keyframes ' + name + ' not found in keyframes-animation.css');
  const open = keyframesCss.indexOf('{', start);
  const end = keyframesCss.indexOf('\n}', open);
  if (open === -1 || end === -1) throw new Error('@keyframes ' + name + ' is malformed');
  return keyframesCss.slice(open + 1, end);
}

describe('dialog viewport-centering contract (UI-20261224-04)', () => {
  it('keeps suite-dialog-in centered: opacity fade + own-center scale only, no translate', () => {
    const body = keyframesBlock('suite-dialog-in');
    expect(body).not.toContain('translate');
    expect(body).toContain('opacity: 0');
    expect(body).toContain('opacity: 1');
    expect(body).toContain('scale(0.95)');
    expect(body).toContain('scale(1)');
  });

  it('keeps suite-dialog-out centered: opacity fade + own-center scale only, no translate', () => {
    const body = keyframesBlock('suite-dialog-out');
    expect(body).not.toContain('translate');
    expect(body).toContain('opacity: 0');
    expect(body).toContain('scale(0.95)');
    expect(body).toContain('scale(1)');
  });

  it('animates dialog-content only via the suite-dialog-in/out keyframes', () => {
    const openRule = keyframesCss.match(
      /\[data-slot='dialog-content'\]\[data-state='open'\]\s*\{([^}]*)\}/,
    );
    const closedRule = keyframesCss.match(
      /\[data-slot='dialog-content'\]\[data-state='closed'\]\s*\{([^}]*)\}/,
    );
    expect(openRule?.[1]).toContain('suite-dialog-in');
    expect(closedRule?.[1]).toContain('suite-dialog-out');
  });

  it('keeps DialogContent fixed-center positioned and free of transform-overriding zoom classes', () => {
    expect(dialogSource).toContain('fixed top-1/2 left-1/2');
    expect(dialogSource).toContain('-translate-x-1/2 -translate-y-1/2');
    expect(dialogSource).not.toContain('zoom-in-95');
    expect(dialogSource).not.toContain('zoom-out-95');
  });
});
