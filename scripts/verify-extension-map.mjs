import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function verifyExtensionMap(rootDir) {
  const docPath = path.join(rootDir, 'docs/architecture/upstream-extension-points.md');
  if (!existsSync(docPath)) return { errors: ['missing upstream-extension-points.md'], domainCount: 0, checkedPaths: 0 };
  const lines = readFileSync(docPath, 'utf8').split(/\r?\n/);
  const errors = [];
  let domainCount = 0;
  let checkedPaths = 0;
  for (const line of lines) {
    if (!line.startsWith('|') || /^\|\s*-+/.test(line) || line.includes('能力域')) continue;
    const cells = line.split('|').map((c) => c.trim()).filter(Boolean);
    if (cells.length < 4) continue;
    const matches = [...line.matchAll(/`(upstream\/[^`]+)`/g)].map((m) => m[1]);
    if (matches.length === 0) {
      errors.push(`row "${cells[0]}" has no upstream/ path`);
      continue;
    }
    domainCount += 1;
    for (const rel of matches) {
      checkedPaths += 1;
      if (!existsSync(path.join(rootDir, rel))) errors.push(`row "${cells[0]}": missing path ${rel}`);
    }
  }
  if (domainCount < 10) errors.push(`expected >= 10 domains, got ${domainCount}`);
  return { errors, domainCount, checkedPaths };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const result = verifyExtensionMap(rootDir);
  if (result.errors.length > 0) {
    for (const e of result.errors) console.error(`ERROR: ${e}`);
    process.exit(1);
  }
  console.log(`extension map valid: ${result.domainCount} domains, ${result.checkedPaths} upstream paths verified`);
}
