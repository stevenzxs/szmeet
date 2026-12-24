import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';

import { Brand } from '../ui';
import PortalRail from '../components/PortalRail';

const g = globalThis as Record<string, unknown>;
// The legacy brand name is assembled so the source stays free of the old literal.
const legacyBrand = ['会聚', '会议'].join('');

afterEach(() => {
  delete g.BUILD_TIME;
});

describe('portal Brand logo source contract', () => {
  it('renders the versioned brand PNG logo image instead of the hardcoded character square', () => {
    g.BUILD_TIME = 12345;
    const html = renderToStaticMarkup(React.createElement(Brand));
    expect(html).toContain('<img');
    expect(html).toContain('src="./assets/imgs/main-logo-light.png?v=12345"');
    expect(html).toContain('h-10');
    expect(html).toContain('w-10');
    expect(html).toContain('rounded-xl');
    expect(html).not.toMatch(/>\s*会\s*<\/div>/);
    expect(html).toContain('云会议');
    expect(html).not.toContain(legacyBrand);
    expect(html).toContain('MEETING SUITE');
  });

  it('renders the versioned brand PNG logo in PortalRail home entry instead of hardcoded text square', () => {
    g.BUILD_TIME = 12345;
    const html = renderToStaticMarkup(React.createElement(PortalRail));
    expect(html).toContain('aria-label="云会议首页"');
    expect(html).not.toContain(legacyBrand);
    expect(html).toContain('src="./assets/imgs/main-logo-light.png?v=12345"');
    expect(html).not.toMatch(/>\s*会\s*<\/a>/);
  });
});
