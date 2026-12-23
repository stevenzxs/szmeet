import { afterEach, describe, expect, it } from 'vitest';

import { logoAssetUrl } from '../logoUrls';

const g = globalThis as Record<string, unknown>;

afterEach(() => {
  delete g.BUILD_TIME;
});

describe('logoAssetUrl', () => {
  it('appends explicit version query to bust stale browser image caches', () => {
    expect(logoAssetUrl('./assets', 'main-logo-light.png', 1766000001)).toBe(
      './assets/imgs/main-logo-light.png?v=1766000001',
    );
    expect(logoAssetUrl('./assets', 'main-logo-dark.png', 1766000001)).toBe(
      './assets/imgs/main-logo-dark.png?v=1766000001',
    );
  });

  it('strips trailing slashes from custom assetPath and omits query without version', () => {
    expect(logoAssetUrl('/static/assets/', 'main-logo-light.png', 99)).toBe(
      '/static/assets/imgs/main-logo-light.png?v=99',
    );
    expect(logoAssetUrl('./assets', 'main-logo-light.png', undefined)).toBe(
      './assets/imgs/main-logo-light.png',
    );
  });

  it('defaults version to global BUILD_TIME when injected by Vite, else omits it', () => {
    g.BUILD_TIME = 1766000123;
    expect(logoAssetUrl('./assets', 'main-logo-light.png')).toBe(
      './assets/imgs/main-logo-light.png?v=1766000123',
    );
    delete g.BUILD_TIME;
    expect(logoAssetUrl('./assets', 'main-logo-light.png')).toBe(
      './assets/imgs/main-logo-light.png',
    );
  });
});
