import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PUBLIC_DOMAIN,
  buildClientConfigJs,
  buildRecorderEnv,
  buildRenderVars,
  detectLanIpv4,
  parseEnv,
  renderTemplate,
} from './render-dev-config.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const mockInterfaces = {
  Loopback: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
  'ZeroTier One': [{ address: '10.208.10.225', family: 'IPv4', internal: false }],
  'VMware Network Adapter VMnet8': [{ address: '192.168.157.1', family: 'IPv4', internal: false }],
  'vEthernet (Default Switch)': [{ address: '172.22.112.1', family: 'IPv4', internal: false }],
  'SV-Connection': [{ address: '10.1.198.207', family: 'IPv4', internal: false }],
  WLAN: [{ address: '192.168.100.21', family: 'IPv4', internal: false }],
};

test('detectLanIpv4 picks the physical WLAN IP and skips virtual/VPN adapters', () => {
  assert.equal(detectLanIpv4(mockInterfaces), '192.168.100.21');
});

test('detectLanIpv4 returns empty string when no physical LAN IPv4 exists', () => {
  assert.equal(detectLanIpv4({ Loopback: [{ address: '127.0.0.1', family: 'IPv4', internal: true }] }), '');
});

test('buildRenderVars applies default domain and auto-detects LAN_IP when omitted or empty', () => {
  const vars = buildRenderVars({ LAN_IP: '' }, mockInterfaces);
  assert.equal(vars.DEV_PUBLIC_DOMAIN, DEFAULT_PUBLIC_DOMAIN);
  assert.equal(vars.LAN_IP, '192.168.100.21');
});

test('buildRenderVars respects explicit LAN_IP and DEV_PUBLIC_DOMAIN overrides', () => {
  const vars = buildRenderVars({ DEV_PUBLIC_DOMAIN: 'meet.example.internal', LAN_IP: '10.20.30.40' }, mockInterfaces);
  assert.equal(vars.DEV_PUBLIC_DOMAIN, 'meet.example.internal');
  assert.equal(vars.LAN_IP, '10.20.30.40');
});

test('buildRecorderEnv emits the resolved DEV_LAN_IP and agrees with livekit rtc.node_ip even when .env LAN_IP is empty', async () => {
  // docker compose interpolates ${LAN_IP:-} from the raw .env file, so an empty
  // LAN_IP there must never reach the recorder container; the env file rendered
  // here carries the auto-detected value that livekit.yaml advertises as node_ip.
  const vars = buildRenderVars({ LAN_IP: '', LIVEKIT_API_KEY: 'k', LIVEKIT_SECRET: 's' }, mockInterfaces);
  const livekitTemplate = await readFile(path.join(repoRoot, 'deploy/dev/config/livekit.yaml'), 'utf8');
  const renderedLivekit = renderTemplate(livekitTemplate, vars);
  const nodeIp = renderedLivekit.match(/^\s+node_ip:\s*["']?([^"'\n#]+)["']?\s*$/m)?.[1]?.trim();

  assert.ok(nodeIp, 'rendered livekit.yaml must expose rtc.node_ip');
  assert.equal(buildRecorderEnv(vars), `DEV_LAN_IP=${nodeIp}\n`);
  assert.match(buildRecorderEnv(vars), /^DEV_LAN_IP=192\.168\.100\.21\n$/);
});

test('buildRecorderEnv honors an explicit LAN_IP override and rejects missing values', () => {
  const vars = buildRenderVars({ LAN_IP: '10.20.30.40' }, mockInterfaces);
  assert.equal(buildRecorderEnv(vars), 'DEV_LAN_IP=10.20.30.40\n');
  assert.throws(() => buildRecorderEnv({ ...vars, LAN_IP: '' }), /Missing required render var: LAN_IP/);
});

test('renderTemplate substitutes new LAN placeholders and rejects missing vars', () => {
  const out = renderTemplate('wss://${DEV_PUBLIC_DOMAIN}/ws|${LAN_IP}', buildRenderVars({}, mockInterfaces));
  assert.equal(out, `wss://${DEFAULT_PUBLIC_DOMAIN}/ws|192.168.100.21`);
  assert.throws(() => renderTemplate('${LAN_IP}', { LAN_IP: '' }), /Missing required env var: LAN_IP/);
});

test('parseEnv parses key-value pairs and ignores comments and blank lines', () => {
  const env = parseEnv('# comment\nDEV_PUBLIC_DOMAIN=lan-meet.whclaw.top\n\nDP_Id=123\n');
  assert.equal(env.DEV_PUBLIC_DOMAIN, 'lan-meet.whclaw.top');
  assert.equal(env.DP_Id, '123');
});

test('buildClientConfigJs rewrites serverUrl to origin-aware HTTPS fallback without touching other settings', () => {
  const sample = "// config\nwindow.plugNmeetConfig = {\n  serverUrl: 'http://localhost:8080',\n  enableSimulcast: true,\n};\n";
  const out = buildClientConfigJs(sample, 'lan-meet.whclaw.top');
  assert.match(out, /location\.origin : 'https:\/\/lan-meet\.whclaw\.top'/);
  assert.match(out, /enableSimulcast: true/);
  assert.throws(() => buildClientConfigJs('window.x = 1;', 'x'), /serverUrl/);
});

test('recorder.yaml template uses placeholders and renders a working local dev recorder config', async () => {
  const template = await readFile(path.join(repoRoot, 'deploy/dev/config/recorder.yaml'), 'utf8');

  for (const placeholder of ['${PNM_API_KEY}', '${PNM_API_SECRET}', '${DEV_PUBLIC_DOMAIN}']) {
    assert.ok(template.includes(placeholder), `recorder.yaml template must reference ${placeholder}`);
  }
  assert.doesNotMatch(template, /local-dev-plugnmeet-secret-change-me/, 'recorder.yaml must not hardcode the dev secret');

  const vars = buildRenderVars(
    {
      PNM_API_KEY: 'plugnmeet',
      PNM_API_SECRET: 's3cret-for-test',
      DEV_PUBLIC_DOMAIN: 'lan-meet.whclaw.top',
      LAN_IP: '192.168.100.21',
    },
    mockInterfaces,
  );
  const rendered = renderTemplate(template, vars);

  assert.doesNotMatch(rendered, /\$\{/, 'rendered recorder.yaml must not contain leftover placeholders');
  assert.match(rendered, /id:\s*dev_recorder_01/);
  assert.match(rendered, /post_mp4_convert:\s*false/);
  assert.match(rendered, /main_path:\s*"\/app\/recording_files"/);
  assert.match(rendered, /sub_path:\s*"dev_recorder_01"/);
  assert.match(rendered, /nats:\/\/nats:4222/);
  assert.match(rendered, /recorder_channel:\s*"recorderChannel"/);
  assert.match(rendered, /recorder_info_kv:\s*"pnm-recorderInfo"/);
  assert.match(rendered, /host:\s*"https:\/\/lan-meet\.whclaw\.top"/);
  assert.match(rendered, /api_key:\s*"plugnmeet"/);
  assert.match(rendered, /api_secret:\s*"s3cret-for-test"/);
  // Chrome must resolve the public domain to the caddy compose service (valid LAN TLS cert,
  // container-to-container) instead of the host LAN IP where the TLS handshake fails.
  assert.match(rendered, /name:\s*"host-resolver-rules"/);
  assert.match(rendered, /value:\s*"MAP lan-meet\.whclaw\.top caddy"/);
  // the bundled ffmpeg (n9.x) rejects -thread_queue_size on the x11grab input
  assert.match(rendered, /pre_input:\s*"-loglevel error -framerate 30 -draw_mouse 0 -threads 1"/);
});
