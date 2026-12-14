import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyExtensionMap } from './verify-extension-map.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('upstream-extension-points.md maps at least 10 domains to existing upstream paths', () => {
  const result = verifyExtensionMap(rootDir);
  assert.deepEqual(result.errors, []);
  assert.ok(result.domainCount >= 10, `expected >= 10 domains, got ${result.domainCount}`);
  assert.ok(result.checkedPaths >= 10, `expected >= 10 paths, got ${result.checkedPaths}`);
});
