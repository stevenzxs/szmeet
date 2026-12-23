import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Source-side brand asset & reference regression (for frontend bot `pnpm test`).
 * Purely static/filesystem based — does not read dist/ or touch Docker/browser.
 */

const SRC_DIR = path.resolve(import.meta.dirname, '..', '..');
const IMAGES_DIR = path.join(SRC_DIR, 'assets', 'imgs');

// SHA-256 of brand source zhsz.png (update together when brand artwork changes)
const BRAND_PNG_SHA256 = '9d3493bd304230e0bd6acc7cb5dcfc5578cef41592383b157fd72d70a71fa211';
// Legacy plugNmeet favicon SHA-256 (must never ship again)
const LEGACY_FAVICON_SHA256 = 'a55e246a0cc05f60647755a8906fa765240a15417a786a93d1069e087a21b62d';

const sha256 = (buf: Buffer): string => createHash('sha256').update(buf).digest('hex');

const ALLOWED_BRAND_PNG_REFERENCERS = new Set([
  'helpers/logoUrls.ts',
  'helpers/hooks/useLogo.tsx',
  'portal/ui.tsx',
  'portal/components/PortalRail.tsx',
]);

const ALLOWED_LOGO_ASSET_URL_CALLERS = new Set([
  'helpers/logoUrls.ts',
  'helpers/hooks/useLogo.tsx',
  'portal/ui.tsx',
  'portal/components/PortalRail.tsx',
]);

function walkFiles(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      out.push(...walkFiles(full, base));
    } else if (/\.(ts|tsx|js|jsx|html)$/.test(entry.name)) {
      out.push(path.relative(base, full).replace(/\\/g, '/'));
    }
  }
  return out.sort();
}

function collectSourceFiles(root = SRC_DIR): Record<string, string> {
  const map: Record<string, string> = {};
  for (const rel of walkFiles(root)) {
    map[rel] = readFileSync(path.join(root, rel), 'utf8');
  }
  return map;
}

/**
 * Returns human-readable violation strings naming offending file paths.
 * Pure function over file-content map so mutation tests can feed synthetic trees.
 */
export function auditBrandSourceReferences(files: Record<string, string>): string[] {
  const violations: string[] = [];
  const paths = Object.keys(files);

  for (const rel of paths) {
    const content = files[rel];

    if (/main-logo-(light|dark)\.png/.test(content) && !ALLOWED_BRAND_PNG_REFERENCERS.has(rel)) {
      violations.push(
        `${rel}: 直接引用了 main-logo-*.png 路径，未走统一入口（logoAssetUrl/useLogo）`,
      );
    }

    if (/logoAssetUrl\s*\(/.test(content) && !ALLOWED_LOGO_ASSET_URL_CALLERS.has(rel)) {
      violations.push(`${rel}: 未经批准的源码文件直接调用 logoAssetUrl，需先评审并加入白名单`);
    }

    if (/\.(tsx|jsx)$/.test(rel) && />\s*会\s*<\/(div|a|span)>/.test(content)) {
      violations.push(`${rel}: 仍包含硬编码「会」字品牌方块，应替换为品牌 logo 图片组件`);
    }

    const isRootEntryHtml = rel.endsWith('.html') && !rel.includes('/');
    if (isRootEntryHtml) {
      if (!/<link[^>]*rel="icon"[^>]*favicon\.ico/.test(content)) {
        violations.push(`${rel}: HTML 入口缺少指向 favicon.ico 的 <link rel="icon"> 声明`);
      }
    } else if (/favicon\.ico/.test(content)) {
      violations.push(`${rel}: 非 HTML 文件直接引用 favicon.ico，请确认是否需要复用统一入口`);
    }
  }

  return violations.sort();
}

function pngSize(buf: Buffer): { w: number; h: number } | null {
  if (buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

function checkIco(buf: Buffer) {
  if (buf.length < 6 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) {
    return { valid: false, count: 0, has256Png: false };
  }
  const count = buf.readUInt16LE(4);
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let has256Png = false;
  for (let i = 0; i < count; i++) {
    const off = 6 + i * 16;
    if (off + 16 > buf.length) return { valid: false, count, has256Png: false };
    const w = buf.readUInt8(off) || 256;
    const h = buf.readUInt8(off + 1) || 256;
    const imgOffset = buf.readUInt32LE(off + 12);
    const isPng =
      imgOffset + 8 <= buf.length && buf.subarray(imgOffset, imgOffset + 8).equals(pngSig);
    if (w === 256 && h === 256 && isPng) has256Png = true;
  }
  return { valid: true, count, has256Png };
}

describe('source brand image & favicon files', () => {
  it.each(['main-logo-light.png', 'main-logo-dark.png'])(
    '%s matches brand source zhsz.png and 256x256',
    (name) => {
      const buf = readFileSync(path.join(IMAGES_DIR, name));
      expect(sha256(buf)).toBe(BRAND_PNG_SHA256);
      expect(pngSize(buf)).toEqual({ w: 256, h: 256 });
    },
  );

  it('favicon.ico is multi-size brand ICO and not the legacy plugNmeet favicon', () => {
    const buf = readFileSync(path.join(IMAGES_DIR, 'favicon.ico'));
    const info = checkIco(buf);
    expect(info).toMatchObject({ valid: true, has256Png: true });
    expect(info.count).toBeGreaterThanOrEqual(4);
    expect(sha256(buf)).not.toBe(LEGACY_FAVICON_SHA256);
  });

  it('all HTML entry files declare the favicon.ico link', () => {
    const htmlFiles = walkFiles(SRC_DIR).filter((f) => f.endsWith('.html') && !f.includes('/'));
    expect(htmlFiles.length).toBeGreaterThanOrEqual(2);
    expect(htmlFiles).toContain('index.html');
    expect(htmlFiles).toContain('portal.html');
    for (const f of htmlFiles) {
      const html = readFileSync(path.join(SRC_DIR, f), 'utf8');
      expect(html).toMatch(/<link[^>]*rel="icon"[^>]*favicon\.ico/);
    }
  });
});

describe('brand source reference whitelist audit', () => {
  it('real src/ tree has zero unapproved logo references or hardcoded brand squares', () => {
    const files = collectSourceFiles();
    expect(auditBrandSourceReferences(files)).toEqual([]);
    expect(existsSync(path.join(IMAGES_DIR, 'main-logo-light.png'))).toBe(true);
  });

  it('detects a new page bypassing unified helper to reference brand PNG directly (mutation check)', () => {
    const synthetic = {
      ...collectSourceFiles(),
      'portal/pages/NewForgotPage.tsx':
        'export const Logo = () => <img src="./assets/imgs/main-logo-light.png" />;',
    };
    const violations = auditBrandSourceReferences(synthetic);
    expect(violations.some((v) => v.includes('portal/pages/NewForgotPage.tsx'))).toBe(true);
  });

  it('detects hardcoded character-square placeholder left in an unupdated component (mutation check)', () => {
    const synthetic = {
      ...collectSourceFiles(),
      'components/someWidget.tsx': 'export const W = () => <a>会</a>;',
    };
    const violations = auditBrandSourceReferences(synthetic);
    expect(
      violations.some((v) => v.includes('components/someWidget.tsx') && v.includes('硬编码')),
    ).toBe(true);
  });

  it('detects a new HTML entry missing favicon declaration (mutation check)', () => {
    const synthetic = {
      ...collectSourceFiles(),
      'portal-new.html': '<html><head></head><body/></html>',
    };
    const violations = auditBrandSourceReferences(synthetic);
    expect(violations.some((v) => v.includes('portal-new.html') && v.includes('favicon.ico'))).toBe(
      true,
    );
  });
});

describe('functional icon boundary (not brand logo)', () => {
  it('home quick actions including 快速会议 keep functional icons', () => {
    const home = readFileSync(path.join(SRC_DIR, 'portal', 'pages', 'HomePage.tsx'), 'utf8');
    const start = home.indexOf('const quickActions');
    const quickBlock = home.slice(start, home.indexOf('return (', start));
    expect(quickBlock).toContain("label: '快速会议', icon: Bolt");
    expect(quickBlock).toContain('icon: Plus');
    expect(quickBlock).toContain('icon: Hash');
  });

  it('PortalRail menu items keep functional Tabler icons', () => {
    const rail = readFileSync(path.join(SRC_DIR, 'portal', 'components', 'PortalRail.tsx'), 'utf8');
    const block = rail.slice(
      rail.indexOf('const RAIL_ITEMS'),
      rail.indexOf('function resolveActiveItem'),
    );
    expect(block).toContain('icon: Video');
    expect(block).toContain('icon: History');
    expect(block).toContain('icon: FileText');
  });
});
