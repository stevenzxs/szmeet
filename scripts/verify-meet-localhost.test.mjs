import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('dev compose manages a persistent loopback-only Caddy portal proxy', async () => {
  const compose = await read('deploy/dev/compose.yaml');

  assert.match(compose, /127\.0\.0\.1:80:80/);
  assert.match(compose, /image:\s*caddy:2-alpine/);
  assert.match(compose, /\.\/Caddyfile:\/etc\/caddy\/Caddyfile:ro/);
  assert.match(compose, /restart:\s+unless-stopped/);
});

test('Caddy serves the root and Portal assets from the mounted client build', async () => {
  const caddy = await read('deploy/dev/Caddyfile');
  const compose = await read('deploy/dev/compose.yaml');

  assert.match(caddy, /meet\.localhost/);
  assert.match(caddy, /@root\s+path\s+\/\s*\n\s*rewrite\s+@root\s+\/portal\.html/s);
  assert.match(compose, /\.\.\/\.\.\/upstream\/plugnmeet-client\/dist:\/srv\/client:ro/);
  assert.match(caddy, /root\s+\*\s+\/srv\/client[\s\S]*?file_server/);
});

test('production deployment files do not reference the local Caddy setup', async () => {
  const files = [
    'deploy/production/compose.yaml',
    '.github/workflows/release-szmeet.yml',
  ];

  for (const path of files) {
    assert.doesNotMatch(await read(path), /deploy\/dev\/Caddyfile/);
  }
});
