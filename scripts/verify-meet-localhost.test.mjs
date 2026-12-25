import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { validatePortalRootRouting } from './verify-caddy-portal-routing.mjs';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('dev compose exposes LAN-reachable Caddy HTTPS and HTTP ports with mounted certificates', async () => {
  const compose = await read('deploy/dev/compose.yaml');

  assert.match(compose, /"80:80\/tcp"/);
  assert.match(compose, /"443:443\/tcp"/);
  assert.doesNotMatch(compose, /127\.0\.0\.1:80:80/);
  assert.match(compose, /image:\s*caddy:2-alpine/);
  assert.match(compose, /\.\/Caddyfile:\/etc\/caddy\/Caddyfile:ro/);
  assert.match(compose, /\.\/\.rendered\/certs:\/certs:ro/);
  assert.match(compose, /restart:\s+unless-stopped/);
});

test('Caddy serves the root and Portal assets from the mounted client build', async () => {
  const caddy = await read('deploy/dev/Caddyfile');
  const compose = await read('deploy/dev/compose.yaml');

  assert.deepEqual(validatePortalRootRouting(caddy, { site: 'lan-meet.whclaw.top', staticRoot: '/srv/client' }), []);
  assert.match(compose, /\.\.\/\.\.\/upstream\/plugnmeet-client\/dist:\/srv\/client:ro/);
});

test('dev compose builds the recorder from upstream sources with the shared recording volume', async () => {
  const compose = await read('deploy/dev/compose.yaml');

  assert.match(compose, /^ {2}recorder:/m);
  assert.match(compose, /context:\s*\.\.\/\.\.\s*\n\s*dockerfile:\s*deploy\/dev\/recorder\.Dockerfile/);
  assert.match(compose, /\.rendered\/recorder\.yaml:\/app\/config\.yaml:ro/);
  assert.match(compose, /recording-files:\/app\/recording_files/);
  assert.match(compose, /shm_size:\s*2gb/);
  assert.match(compose, /NET_ADMIN/);
  assert.match(compose, /--config", "\/app\/config\.yaml/);
});

test('dev compose injects recorder DEV_LAN_IP via the rendered env file and never via empty environment interpolation', async () => {
  const compose = await read('deploy/dev/compose.yaml');
  const block = compose.match(/^  recorder:\s*\n((?:[ \t]{4,}.*\n?)*)/m)?.[1] || '';

  assert.ok(block, 'recorder service block must exist');
  assert.match(block, /env_file:\s*\n(?:\s*#.*\n)*\s*-\s*\.rendered\/recorder\.env/);
  // environment entries override env_file in Docker Compose, so an
  // environment-provided DEV_LAN_IP (e.g. interpolated from an empty .env
  // LAN_IP) must never reappear in the recorder service.
  assert.doesNotMatch(block, /DEV_LAN_IP:\s*\$\{LAN_IP:-\}/);
  assert.doesNotMatch(block, /environment:[\s\S]*?DEV_LAN_IP/);
});

test('dev recorder entrypoint rewrites the advertised LiveKit candidate inside the container only', async () => {
  const [entry, dockerfile] = await Promise.all([
    read('deploy/dev/recorder-entrypoint.sh'),
    read('deploy/dev/recorder.Dockerfile'),
  ]);

  assert.match(entry, /iptables -t nat -A OUTPUT -p tcp -d "\$\{DEV_LAN_IP\}" --dport 7881 -j DNAT --to-destination "\$\{LIVEKIT_IP\}:7881"/);
  assert.match(entry, /exec \/entrypoint\.sh "\$@"/);
  assert.match(dockerfile, /apt-get install -y --no-install-recommends iptables/);
  assert.match(dockerfile, /ENTRYPOINT \["\/usr\/local\/bin\/dev-recorder-entrypoint\.sh"\]/);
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
