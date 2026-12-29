import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('PR quality workflow triggers on pull_request and defines the five stable required jobs', async () => {
  const workflow = await readFile(new URL('../.github/workflows/pr-quality.yml', import.meta.url), 'utf8');
  assert.match(workflow, /^name: PR Quality$/m);
  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /types:\s*\[opened, synchronize, reopened\]/);
  assert.match(workflow, /workflow_dispatch:/);
  for (const job of ['node-contracts', 'verify-scripts', 'frontend', 'backend-go', 'recorder-go']) {
    assert.match(workflow, new RegExp(`^  ${job}:\\s*$`, 'm'));
    assert.match(workflow, new RegExp(`^    name: ${job}$`, 'm'));
  }
  assert.doesNotMatch(workflow, /secrets\./);
  assert.match(workflow, /node-version: 22/);
  assert.match(workflow, /npm test/);
  assert.match(workflow, /git diff --check/);
  assert.match(workflow, /verify-upstream-baseline\.mjs/);
  assert.match(workflow, /verify-extension-map\.mjs/);
  assert.match(workflow, /verify-caddy-portal-routing\.mjs/);
  assert.match(workflow, /verify-dev-config\.mjs/);
  assert.match(workflow, /corepack pnpm install --frozen-lockfile/);
  assert.match(workflow, /corepack pnpm test/);
  assert.match(workflow, /corepack pnpm lint/);
  assert.match(workflow, /corepack pnpm run build/);
  assert.match(workflow, /mynaparrot\/plugnmeet-server:base@sha256:0ba248499ebf4c1a8eb2a531d9529af2ff2346b09bc6cab643d16ead9d3fb3cf/);
  assert.match(workflow, /go test -race \.\/pkg\/models\/ \.\/pkg\/controllers\/ \.\/pkg\/config\//);
  assert.match(workflow, /golang:1\.27/);
  assert.match(workflow, /go test \.\/\.\.\./);
});
