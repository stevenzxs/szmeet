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

test('validateDevConfig rejects API-side LiveKit joins that bypass the internal host.docker.internal alias', async () => {
  const files = {
    plugnmeet: await readFile(path.join(rootDir, 'deploy/dev/config/plugnmeet.yaml'), 'utf8'),
    livekit: await readFile(path.join(rootDir, 'deploy/dev/config/livekit.yaml'), 'utf8'),
    compose: [
      'services:',
      '  livekit:',
      '    image: livekit/livekit-server:v1.14.0',
      '  plugnmeet-api:',
      '    image: mynaparrot/plugnmeet-server:base',
      '    extra_hosts:',
      '      - "host.docker.internal:host-gateway"',
    ].join('\n'),
    nats: await readFile(path.join(rootDir, 'deploy/dev/config/nats-server.conf'), 'utf8'),
    envExample: await readFile(path.join(rootDir, 'deploy/dev/.env.example'), 'utf8'),
  };
  const errors = validateDevConfig(files);
  assert.ok(errors.some((e) => e.includes('host.docker.internal') && e.includes('caddy')), errors.join('\n'));
});

test('validateDevConfig rejects deploy/dev configs that cannot start the Bailian meeting-summary service', () => {
  const bad = {
    plugnmeet: [
      'client:',
      '  api_key: plugnmeet',
      '  secret: "${PNM_API_SECRET}"',
      'product_auth:',
      '  jwt_secret: "${PNM_PRODUCT_JWT_SECRET}"',
      'livekit_info:',
      '  host: "http://host.docker.internal:80"',
      '  api_key: "${LIVEKIT_API_KEY}"',
      '  secret: "${LIVEKIT_SECRET}"',
      'redis_info:',
      '  host: redis:6379',
      'database_info:',
      '  host: db',
      '  password: "${MARIADB_ROOT_PASSWORD}"',
      'insights:',
      '  enabled: true',
      'nats_info:',
      '  nats_urls:',
      '    - "nats://nats:4222"',
      '  nats_ws_urls:',
      '    - "http://localhost/ws"',
      'livekit_sip_info:',
      '  enabled: false',
    ].join('\n'),
    livekit: 'keys:\n  key: secret',
    compose: 'services:\n  livekit:\n    image: livekit/livekit-server:v1.14.0',
    nats: 'port: 8222\njetstream\nauth_callout\n${NATS_USER_NKEY}\n${NATS_CALLOUT_ISSUER}\n${NATS_CALLOUT_XKEY}',
    envExample: 'PNM_API_SECRET=${PNM_API_SECRET}',
  };
  const errors = validateDevConfig(bad);
  assert.ok(errors.some((e) => e.includes('meeting_summarizing') && e.includes('bailian')), errors.join('\n'));
});

test('validateDevConfig rejects deploy/dev configs that cannot start Bailian real-time transcription', () => {
  const bad = {
    plugnmeet: [
      'client:',
      '  api_key: plugnmeet',
      '  secret: "${PNM_API_SECRET}"',
      'product_auth:',
      '  jwt_secret: "${PNM_PRODUCT_JWT_SECRET}"',
      'livekit_info:',
      '  host: "http://host.docker.internal:80"',
      '  api_key: "${LIVEKIT_API_KEY}"',
      '  secret: "${LIVEKIT_SECRET}"',
      'redis_info:',
      '  host: redis:6379',
      'database_info:',
      '  host: db',
      '  password: "${MARIADB_ROOT_PASSWORD}"',
      'insights:',
      '  enabled: true',
      '  providers:',
      '    bailian:',
      '      - id: "system-settings-bailian"',
      '        credentials:',
      '          api_key: ""',
      '  services:',
      '    meeting_summarizing:',
      '      provider: "bailian"',
      '      id: "system-settings-bailian"',
      '      options:',
      '        summarize_model: "qwen3.7-flash"',
      'nats_info:',
      '  nats_urls:',
      '    - "nats://nats:4222"',
      '  nats_ws_urls:',
      '    - "http://localhost/ws"',
      'livekit_sip_info:',
      '  enabled: false',
    ].join('\n'),
    livekit: 'keys:\n  key: secret',
    compose: 'services:\n  livekit:\n    image: livekit/livekit-server:v1.14.0',
    nats: 'port: 8222\njetstream\nauth_callout\n${NATS_USER_NKEY}\n${NATS_CALLOUT_ISSUER}\n${NATS_CALLOUT_XKEY}',
    envExample: 'PNM_API_SECRET=${PNM_API_SECRET}',
  };
  const errors = validateDevConfig(bad);
  assert.ok(errors.some((e) => e.includes('transcription') && e.includes('bailian')), errors.join('\n'));
});

test('validateDevConfig rejects hardcoded Bailian API keys in deploy/dev config', () => {
  const bad = {
    plugnmeet: [
      'insights:',
      '  enabled: true',
      '  providers:',
      '    bailian:',
      '      - id: "system-settings-bailian"',
      '        credentials:',
      '          api_key: "hardcoded-bailian-key"',
      '  services:',
      '    meeting_summarizing:',
      '      provider: "bailian"',
      '      id: "system-settings-bailian"',
      '      options:',
      '        summarize_model: "qwen3.7-flash"',
      'redis_info:',
      '  host: redis:6379',
      'database_info:',
      '  host: db',
      'nats_info:',
      '  nats_urls:',
      '    - "nats://nats:4222"',
      '  nats_ws_urls:',
      '    - "http://localhost/ws"',
      'livekit_sip_info:',
      '  enabled: false',
    ].join('\n'),
    livekit: 'keys:\n  key: secret',
    compose: 'services:\n  livekit:\n    image: livekit/livekit-server:v1.14.0',
    nats: 'websocket {\n  port: 8222\n}',
    envExample: 'PNM_API_SECRET=${PNM_API_SECRET}',
  };
  const errors = validateDevConfig(bad);
  assert.ok(errors.some((e) => e.includes('Bailian API key')), errors.join('\n'));
});

test('validateDevConfig rejects loopback-only or unconfigured LAN HTTPS defaults', async () => {
  const valid = {
    plugnmeet: await readFile(path.join(rootDir, 'deploy/dev/config/plugnmeet.yaml'), 'utf8'),
    livekit: await readFile(path.join(rootDir, 'deploy/dev/config/livekit.yaml'), 'utf8'),
    compose: await readFile(path.join(rootDir, 'deploy/dev/compose.yaml'), 'utf8'),
    nats: await readFile(path.join(rootDir, 'deploy/dev/config/nats-server.conf'), 'utf8'),
    envExample: await readFile(path.join(rootDir, 'deploy/dev/.env.example'), 'utf8'),
  };
  const loopback = {
    ...valid,
    compose: valid.compose.replace('"80:80/tcp"', '"127.0.0.1:80:80/tcp"').replace('"443:443/tcp"\n', ''),
    plugnmeet: valid.plugnmeet.replace('wss://${DEV_PUBLIC_DOMAIN}/ws', 'http://localhost/ws'),
  };
  const errors = validateDevConfig(loopback);
  assert.ok(errors.some((e) => e.includes('80:80') && e.includes('443:443')), errors.join('\n'));
  assert.ok(errors.some((e) => e.includes('nats_ws_urls')), errors.join('\n'));

  const noNodeIp = validateDevConfig({ ...valid, livekit: valid.livekit.replace('node_ip: "${LAN_IP}"', '') });
  assert.ok(noNodeIp.some((e) => e.includes('node_ip') && e.includes('LAN_IP')), noNodeIp.join('\n'));

  const badInvite = validateDevConfig({
    ...valid,
    plugnmeet: valid.plugnmeet.replace('bbb_join_host: "https://${DEV_PUBLIC_DOMAIN}"', 'bbb_join_host: "http://localhost:18080"'),
  });
  assert.ok(badInvite.some((e) => e.includes('bbb_join_host')), badInvite.join('\n'));
});

test('validateDevConfig rejects recorder DEV_LAN_IP injected via environment instead of the rendered env file', async () => {
  const valid = {
    plugnmeet: await readFile(path.join(rootDir, 'deploy/dev/config/plugnmeet.yaml'), 'utf8'),
    livekit: await readFile(path.join(rootDir, 'deploy/dev/config/livekit.yaml'), 'utf8'),
    compose: await readFile(path.join(rootDir, 'deploy/dev/compose.yaml'), 'utf8'),
    nats: await readFile(path.join(rootDir, 'deploy/dev/config/nats-server.conf'), 'utf8'),
    envExample: await readFile(path.join(rootDir, 'deploy/dev/.env.example'), 'utf8'),
  };

  const viaEnvironment = validateDevConfig({
    ...valid,
    compose: valid.compose.replace(
      /    env_file:\n(?:      #.*\n)*      - \.rendered\/recorder\.env\n/,
      '    environment:\n      DEV_LAN_IP: ${LAN_IP:-}\n',
    ),
  });
  assert.ok(viaEnvironment.some((e) => e.includes('recorder') && e.includes('env_file')), viaEnvironment.join('\n'));
  assert.ok(viaEnvironment.some((e) => e.includes('DEV_LAN_IP') && e.includes('environment')), viaEnvironment.join('\n'));

  const noEnvFile = validateDevConfig({
    ...valid,
    compose: valid.compose.replace(/    env_file:\n(?:      #.*\n)*      - \.rendered\/recorder\.env\n/, ''),
  });
  assert.ok(noEnvFile.some((e) => e.includes('recorder') && e.includes('env_file')), noEnvFile.join('\n'));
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
