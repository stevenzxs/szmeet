import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';

import { Brand } from '../ui';
import PortalRail from '../components/PortalRail';

const g = globalThis as Record<string, unknown>;

afterEach(() => {
  delete g.BUILD_TIME;
});

describe('portal Brand logo', () => {
  it('renders the versioned brand PNG logo image instead of the hardcoded character square', () => {
    g.BUILD_TIME = 12345;
    const html = renderToStaticMarkup(React.createElement(Brand));
    expect(html).toContain('<img');
    expect(html).toContain('src="./assets/imgs/main-logo-light.png?v=12345"');
    expect(html).toContain('h-10');
    expect(html).toContain('w-10');
    expect(html).toContain('rounded-xl');
    expect(html).not.toMatch(/>\s*会\s*<\/div>/);
    expect(html).toContain('会聚会议');
    expect(html).toContain('MEETING SUITE');
  });

  it('renders the versioned brand PNG logo in PortalRail home entry instead of hardcoded text square', () => {
    g.BUILD_TIME = 12345;
    const html = renderToStaticMarkup(React.createElement(PortalRail));
    expect(html).toContain('aria-label="会聚会议首页"');
    expect(html).toContain('src="./assets/imgs/main-logo-light.png?v=12345"');
    expect(html).not.toMatch(/>\s*会\s*<\/a>/);
    expect(html).toContain('会议');
    expect(html).toContain('历史');
    expect(html).toContain('纪要');
  });
});

describe('favicon asset', () => {
  it('is a valid multi-size ICO containing a 256x256 PNG frame', () => {
    const ico = readFileSync(new URL('../../assets/imgs/favicon.ico', import.meta.url));
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    const count = ico.readUInt16LE(4);
    expect(count).toBeGreaterThanOrEqual(4);
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    let has256Png = false;
    for (let i = 0; i < count; i++) {
      const off = 6 + i * 16;
      const w = ico.readUInt8(off) || 256;
      const h = ico.readUInt8(off + 1) || 256;
      const imgOffset = ico.readUInt32LE(off + 12);
      const isPng = ico.subarray(imgOffset, imgOffset + 8).equals(pngSig);
      if (w === 256 && h === 256 && isPng) has256Png = true;
    }
    expect(has256Png).toBe(true);
  });
});
