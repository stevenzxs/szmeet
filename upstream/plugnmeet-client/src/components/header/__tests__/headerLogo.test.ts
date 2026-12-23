import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import HeaderLogo from '../headerLogo';

// Mock only external boundaries (redux state and window runtime config); the real
// HeaderLogo -> useLogo -> logoAssetUrl chain runs unmocked.
const mockEnv = { theme: 'light', config: {} as Record<string, unknown> };

vi.mock('../../../store', () => ({
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector({ roomSettings: { theme: mockEnv.theme } }),
}));

vi.mock('../../../helpers/utils', () => ({
  getConfigValue: (key: string, defaultValue: unknown) =>
    key in mockEnv.config ? mockEnv.config[key] : defaultValue,
  isValidHttpUrl: (value: string) => /^https?:\/\//i.test(value),
}));

describe('HeaderLogo -> useLogo brand asset contract', () => {
  beforeEach(() => {
    mockEnv.theme = 'light';
    mockEnv.config = {};
    (globalThis as Record<string, unknown>).BUILD_TIME = 12345;
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>).BUILD_TIME;
  });

  it('renders light brand logo with cache-busting version in light theme', () => {
    const html = renderToStaticMarkup(React.createElement(HeaderLogo));
    expect(html).toContain('<img');
    expect(html).toContain('src="./assets/imgs/main-logo-light.png?v=12345"');
  });

  it('renders dark brand logo with cache-busting version in dark theme', () => {
    mockEnv.theme = 'dark';
    const html = renderToStaticMarkup(React.createElement(HeaderLogo));
    expect(html).toContain('src="./assets/imgs/main-logo-dark.png?v=12345"');
  });

  it('renders default light logo on initial render before customLogo effect applies', () => {
    mockEnv.config = { customLogo: 'https://cdn.example.com/custom.png' };
    const html = renderToStaticMarkup(React.createElement(HeaderLogo));
    // customLogo is applied in useEffect (client mount), initial SSR render uses default logo
    expect(html).toContain('src="./assets/imgs/main-logo-light.png?v=12345"');
  });
});
