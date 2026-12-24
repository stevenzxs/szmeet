declare const BUILD_TIME: number;

export type LogoFileName = 'main-logo-light.png' | 'main-logo-dark.png';

/**
 * Logo file names stay stable (`main-logo-*.png`) for static-copy assets, so a
 * bare URL lets browsers reuse heuristic-cached pre-swap images for ~a day.
 * Appending the Vite build timestamp (`BUILD_TIME`) as `?v=` gives every build
 * a fresh URL and forces browsers to fetch the deployed image.
 */
export const logoAssetUrl = (
  assetPath: string,
  fileName: LogoFileName,
  version: number | string | undefined = typeof BUILD_TIME !== 'undefined' ? BUILD_TIME : undefined,
): string => {
  const base = `${assetPath.replace(/\/+$/, '')}/imgs/${fileName}`;
  return version !== undefined && version !== '' ? `${base}?v=${version}` : base;
};
