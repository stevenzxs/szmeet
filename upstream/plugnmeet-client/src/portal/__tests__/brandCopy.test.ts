import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_SMTP_FROM_NAME } from '../components/SmtpSettingsCard';
import LoginPage from '../pages/LoginPage';

const g = globalThis as Record<string, unknown>;
// The legacy brand name is assembled so the source stays free of the old literal.
const legacyBrand = ['会聚', '会议'].join('');

describe('portal brand copy 云会议 (UI-20261224-04)', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      location: { origin: 'http://localhost:8080', hash: '#/login' },
      sessionStorage: {
        getItem: () => null,
        setItem: () => undefined,
        removeItem: () => undefined,
      },
      localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete g.BUILD_TIME;
  });

  it('renders the login subtitle with the 云会议 brand and no legacy brand text', () => {
    g.BUILD_TIME = 12345;
    const html = renderToStaticMarkup(React.createElement(LoginPage));
    expect(html).toContain('登录云会议，开始或加入视频会议');
    expect(html).not.toContain(legacyBrand);
  });

  it('sets the portal document title to 云会议', () => {
    const portalHtml = readFileSync(join(import.meta.dirname, '../../portal.html'), 'utf8');
    expect(portalHtml).toContain('<title>云会议</title>');
    expect(portalHtml).not.toContain(legacyBrand);
  });

  it('defaults the SMTP from-name to the 云会议 brand', () => {
    expect(DEFAULT_SMTP_FROM_NAME).toBe('云会议');
  });
});
