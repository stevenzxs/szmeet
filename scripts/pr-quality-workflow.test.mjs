import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('PR quality workflow triggers on pull_request, push main and workflow_dispatch with five stable jobs', async () => {
  const workflow = await readFile(new URL('../.github/workflows/pr-quality.yml', import.meta.url), 'utf8');
  assert.match(workflow, /^name: PR Quality$/m);
  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /types:\s*\[opened, synchronize, reopened\]/);
  assert.match(workflow, /push:\s*\n\s+branches:\s*\[main\]/);
  assert.match(workflow, /workflow_dispatch:/);
  for (const job of ['node-contracts', 'verify-scripts', 'frontend', 'backend-go', 'recorder-go']) {
    assert.match(workflow, new RegExp(`^  ${job}:\\s*$`, 'm'));
    assert.match(workflow, new RegExp(`^    name: ${job}$`, 'm'));
  }
  assert.doesNotMatch(workflow, /secrets\./);
  assert.doesNotMatch(workflow, /actions\/(checkout|setup-node)@v\d/);
  assert.match(workflow, /actions\/checkout@11d5960a326750d5838078e36cf38b85af677262/);
  assert.match(workflow, /actions\/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020/);
  assert.match(workflow, /node-version: 22/);
  assert.match(workflow, /npm test/);
  assert.match(workflow, /git diff --check/);
  assert.match(workflow, /github\.event\.pull_request\.base\.sha/);
  assert.match(workflow, /github\.event\.before/);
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
  assert.match(workflow, /golang:1\.27@sha256:3e9fdd830830e9c6005d172aefd8a14aa1fd193c9975c6cb244b7810173f6d1a/);
  assert.match(workflow, /go test \.\/\.\.\./);
});

test('workflow pins pnpm and stays consistent with client packageManager when present', async () => {
  const workflow = await readFile(new URL('../.github/workflows/pr-quality.yml', import.meta.url), 'utf8');
  const pkg = JSON.parse(await readFile(new URL('../upstream/plugnmeet-client/package.json', import.meta.url), 'utf8'));
  const match = /corepack prepare pnpm@([0-9.]+) --activate/.exec(workflow);
  assert.ok(match, 'workflow must pin pnpm via corepack prepare');
  assert.match(workflow, /packageManagerDependencies/);
  if (pkg.packageManager) assert.equal(pkg.packageManager, `pnpm@${match[1]}`);
});
