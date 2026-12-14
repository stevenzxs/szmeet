import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDevConfig } from './verify-dev-config.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('validateDevConfig accepts the deploy/dev configuration', async () => {
  const files = {
    plugnmeet: await readFile(path.join(rootDir, 'deploy/dev/config/plugnmeet.yaml'), 'utf8'),
    livekit: await readFile(path.join(rootDir, 'deploy/dev/config/livekit.yaml'), 'utf8'),
    compose: await readFile(path.join(rootDir, 'deploy/dev/compose.yaml'), 'utf8'),
    nats: await readFile(path.join(rootDir, 'deploy/dev/config/nats-server.conf'), 'utf8'),
    envExample: await readFile(path.join(rootDir, 'deploy/dev/.env.example'), 'utf8'),
  };
  assert.deepEqual(validateDevConfig(files), []);
});

test('validateDevConfig rejects browser/container address mixups and optional SIP/ingress', () => {
  const bad = {
    plugnmeet: [
      'livekit_info:',
      '  host: "http://localhost:7880"',
      'redis_info:',
      '  host: redis:6379',
      'database_info:',
      '  host: db',
      'nats_info:',
      '  nats_urls:',
      '    - "nats://nats:4222"',
      '  nats_ws_urls:',
      '    - "http://nats:8222"',
      'livekit_sip_info:',
      '  enabled: true',
    ].join('\n'),
    livekit: 'keys:\n  key: secret',
    compose: 'services:\n  livekit-sip:\n    image: livekit/sip\n  livekit:\n    image: livekit/livekit-server:latest',
    nats: 'websocket {\n  port: 8080\n}',
    envExample: 'PNM_API_SECRET=real-looking-secret-value-123456',
  };
  const errors = validateDevConfig(bad);
  assert.ok(errors.some((e) => e.includes('livekit_info.host')));
  assert.ok(errors.some((e) => e.includes('host.docker.internal')));
  assert.ok(errors.some((e) => e.includes('nats_ws_urls')));
  assert.ok(errors.some((e) => e.includes('livekit_sip_info.enabled')));
  assert.ok(errors.some((e) => e.includes('sip/ingress')));
  assert.ok(errors.some((e) => e.includes('PNM_API_SECRET')));
  assert.ok(errors.some((e) => e.includes('livekit/livekit-server') && e.includes('latest')));
  assert.ok(errors.some((e) => e.includes('nats-server.conf')));
});

test('validateDevConfig rejects hardcoded secrets in plugnmeet.yaml', async () => {
  const valid = {
    plugnmeet: await readFile(path.join(rootDir, 'deploy/dev/config/plugnmeet.yaml'), 'utf8'),
    livekit: await readFile(path.join(rootDir, 'deploy/dev/config/livekit.yaml'), 'utf8'),
    compose: await readFile(path.join(rootDir, 'deploy/dev/compose.yaml'), 'utf8'),
    nats: await readFile(path.join(rootDir, 'deploy/dev/config/nats-server.conf'), 'utf8'),
    envExample: await readFile(path.join(rootDir, 'deploy/dev/.env.example'), 'utf8'),
  };
  const tampered = {
    ...valid,
    plugnmeet: valid.plugnmeet.replace('secret: "${PNM_API_SECRET}"', 'secret: "hardcoded-plain-secret"'),
  };
  const errors = validateDevConfig(tampered);
  assert.ok(errors.some((e) => e.includes('${PNM_API_SECRET}') || e.includes('hardcoded')));
});
