import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PUBLIC_DOMAIN,
  buildClientConfigJs,
  buildRenderVars,
  detectLanIpv4,
  parseEnv,
  renderTemplate,
} from './render-dev-config.mjs';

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
