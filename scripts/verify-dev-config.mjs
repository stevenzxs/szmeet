import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function sectionValue(yaml, section, key) {
  const sec = yaml.match(new RegExp(`^${section}:\\s*\\n((?:[ \\t]+.*\\n?)*)`, 'm'));
  if (!sec) return undefined;
  const m = sec[1].match(new RegExp(`^\\s+${key}:\\s*["']?([^"'\\n#]+)["']?`, 'm'));
  return m ? m[1].trim() : undefined;
}

function insightsBlock(yaml) {
  const match = yaml.match(/^insights:\s*\n((?:[ \t]+.*\n?)*)/m);
  return match ? match[1] : '';
}

function nestedBlock(block, indent, name) {
  const match = block.match(new RegExp(`^${' '.repeat(indent)}${name}:\\s*\\n((?:[ \\t]{${indent + 1},}.*\\n?)*)`, 'm'));
  return match ? match[1] : '';
}

function composeServiceBlock(compose, service) {
  const match = compose.match(new RegExp(`^  ${service}:\\s*\\n((?:[ \\t]{4,}.*\\n?)*)`, 'm'));
  return match ? match[1] : '';
}

function sectionList(yaml, section, key) {
  const sec = yaml.match(new RegExp(`^${section}:\\s*\\n((?:[ \\t]+.*\\n?)*)`, 'm'));
  if (!sec) return [];
  const list = sec[1].match(new RegExp(`^\\s+${key}:\\s*\\n((?:\\s+-.*\\n?)*)`, 'm'));
  if (!list) return [];
  return [...list[1].matchAll(/-\s*["']?([^"'\n#]+)["']?/g)].map((m) => m[1].trim());
}

export function validateDevConfig(files) {
  const errors = [];
  const { plugnmeet, livekit, compose, nats = '', envExample = '' } = files;

  for (const placeholder of ['${PNM_API_SECRET}', '${PNM_PRODUCT_JWT_SECRET}', '${LIVEKIT_SECRET}', '${MARIADB_ROOT_PASSWORD}']) {
    if (!plugnmeet.includes(placeholder)) {
      errors.push(`plugnmeet.yaml must reference ${placeholder} instead of hardcoded secrets`);
    }
  }
  if (/secret:\s*["']?hardcoded/i.test(plugnmeet)) {
    errors.push('plugnmeet.yaml contains a hardcoded secret value');
  }
  if (/image:\s*livekit\/livekit-server:latest\b/.test(compose)) {
    errors.push('compose must pin livekit/livekit-server to an explicit version tag, not :latest');
  }
  for (const required of ['port: 8222', 'jetstream', 'auth_callout', '${NATS_USER_NKEY}', '${NATS_CALLOUT_ISSUER}', '${NATS_CALLOUT_XKEY}']) {
    if (!nats.includes(required)) {
      errors.push(`nats-server.conf missing required setting: ${required}`);
    }
  }

  if (sectionValue(plugnmeet, 'livekit_info', 'host') !== 'https://${DEV_PUBLIC_DOMAIN}') {
    errors.push('livekit_info.host must be https://${DEV_PUBLIC_DOMAIN} so browsers and LAN phones use the Caddy HTTPS domain (proxied to LiveKit)');
  }
  if (sectionValue(plugnmeet, 'redis_info', 'host') !== 'redis:6379') {
    errors.push('redis_info.host must be redis:6379');
  }
  if (sectionValue(plugnmeet, 'database_info', 'host') !== 'db') {
    errors.push('database_info.host must be db');
  }
  if (sectionValue(plugnmeet, 'client', 'bbb_join_host') !== 'https://${DEV_PUBLIC_DOMAIN}') {
    errors.push('client.bbb_join_host must be https://${DEV_PUBLIC_DOMAIN} so invitation links are reachable from LAN devices');
  }
  if (!/^\s+node_ip:\s*["']?\$\{LAN_IP\}["']?\s*$/m.test(livekit)) {
    errors.push('livekit.yaml rtc.node_ip must reference ${LAN_IP} so WebRTC advertises the host LAN IP');
  }
  if (!sectionList(plugnmeet, 'nats_info', 'nats_urls').includes('nats://nats:4222')) {
    errors.push('nats_info.nats_urls must include nats://nats:4222');
  }
  if (!sectionList(plugnmeet, 'nats_info', 'nats_ws_urls').includes('wss://${DEV_PUBLIC_DOMAIN}/ws')) {
    errors.push('nats_ws_urls must include wss://${DEV_PUBLIC_DOMAIN}/ws for browser connectivity through the Caddy WebSocket gateway');
  }
  if (sectionValue(plugnmeet, 'livekit_sip_info', 'enabled') !== 'false') {
    errors.push('livekit_sip_info.enabled must be false for the minimal MVP');
  }
  const insights = insightsBlock(plugnmeet);
  const providers = nestedBlock(insights, 2, 'providers');
  const services = nestedBlock(insights, 2, 'services');
  const bailianProvider = nestedBlock(providers, 4, 'bailian');
  const transcription = nestedBlock(services, 4, 'transcription');
  const meetingSummarizing = nestedBlock(services, 4, 'meeting_summarizing');
  const hasBailianAccount = /^\s+-\s+id:\s*["']?system-settings-bailian["']?\s*(?:#.*)?$/m.test(bailianProvider);
  const hasTranscriptionRoute = /^\s+provider:\s*["']?bailian["']?\s*(?:#.*)?$/m.test(transcription)
    && /^\s+id:\s*["']?system-settings-bailian["']?\s*(?:#.*)?$/m.test(transcription)
    && /^\s+model:\s*["']?[^"'#\s]+/m.test(transcription);
  const hasSummaryRoute = /^\s+provider:\s*["']?bailian["']?\s*(?:#.*)?$/m.test(meetingSummarizing)
    && /^\s+id:\s*["']?system-settings-bailian["']?\s*(?:#.*)?$/m.test(meetingSummarizing)
    && /^\s+summarize_model:\s*["']?[^"'\s]+/m.test(meetingSummarizing);
  if (!hasBailianAccount) {
    errors.push('insights.providers.bailian must define account id "system-settings-bailian" for system-settings credential injection');
  }
  if (!hasTranscriptionRoute) {
    errors.push('insights.services.transcription must use Bailian account "system-settings-bailian" and configure model');
  }
  if (!hasSummaryRoute) {
    errors.push('insights.services.meeting_summarizing must use Bailian account "system-settings-bailian" and configure summarize_model');
  }
  if (bailianProvider) {
    for (const match of bailianProvider.matchAll(/^\s+api_key:\s*(?:"([^"]*)"|'([^']*)'|([^#\s]+))/gm)) {
      const value = (match[1] ?? match[2] ?? match[3] ?? '').trim();
      if (value !== '') {
        errors.push('Bailian API key must not be hardcoded in plugnmeet.yaml; leave api_key empty and configure system settings');
        break;
      }
    }
  }
  const caddyService = composeServiceBlock(compose, 'caddy');
  const apiService = composeServiceBlock(compose, 'plugnmeet-api');
  const aliasBlock = caddyService.match(/^\s+aliases:\s*\n((?:\s+-\s*[^\n]+\n?)+)/m)?.[1] || '';
  const hasCaddyHostAlias = aliasBlock.includes('host.docker.internal');
  const hasCaddyDomainAlias = aliasBlock.includes('DEV_PUBLIC_DOMAIN');
  const apiOverridesHostAlias = /^\s+extra_hosts:\s*\n\s+-\s*"host\.docker\.internal:host-gateway"\s*$/m.test(apiService);
  if (!hasCaddyHostAlias || apiOverridesHostAlias) {
    errors.push('caddy must provide a host.docker.internal network alias for API-side LiveKit joins, and plugnmeet-api must not override it');
  }
  if (!hasCaddyDomainAlias) {
    errors.push('caddy must provide a network alias for ${DEV_PUBLIC_DOMAIN} so containers reach the public HTTPS domain via Caddy');
  }
  if (!caddyService.includes('"80:80/tcp"') || !caddyService.includes('"443:443/tcp"') || caddyService.includes('127.0.0.1:80:80')) {
    errors.push('caddy must publish 80:80 and 443:443 on LAN interfaces (not loopback-only 127.0.0.1:80:80) so LAN phones can connect');
  }
  if (!caddyService.includes('./.rendered/certs:/certs:ro')) {
    errors.push('caddy must mount ./.rendered/certs:/certs:ro to serve the LAN TLS certificate');
  }
  if (/^\s{2}(livekit-sip|livekit-ingress):/m.test(compose)) {
    errors.push('compose must not include sip/ingress services in the minimal MVP');
  }
  // The recorder's DEV_LAN_IP must come from the rendered env file (resolved
  // LAN_IP, identical to livekit rtc.node_ip). An environment-mapped
  // DEV_LAN_IP interpolated from the raw .env would override env_file, and an
  // empty LAN_IP there silently blanks the value inside the container.
  const recorderService = composeServiceBlock(compose, 'recorder');
  if (recorderService) {
    const recorderCodeLines = recorderService
      .split('\n')
      .filter((l) => !l.trim().startsWith('#'))
      .join('\n');
    if (!/^\s+env_file:\s*\n\s+-\s+\.rendered\/recorder\.env\s*$/m.test(recorderCodeLines)) {
      errors.push('recorder must inject DEV_LAN_IP via env_file .rendered/recorder.env rendered from the resolved LAN_IP');
    }
    if (/^\s+environment:[\s\S]*?^\s+DEV_LAN_IP:/m.test(recorderCodeLines)) {
      errors.push('recorder must not set DEV_LAN_IP under environment (raw .env interpolation overrides env_file and may be empty)');
    }
  }
  for (const [fileName, content] of [['livekit.yaml', livekit], ['.env.example', envExample]]) {
    for (const line of content.split(/\r?\n/)) {
      if (/secret|password|api_key/i.test(line) && !line.trim().startsWith('#')) {
        if (/real-looking-secret|sk-live-|AKIA[0-9A-Z]{16}/.test(line)) {
          errors.push(`${fileName}: ${line.split('=')[0].trim()} contains a hardcoded secret-like value`);
        }
      }
    }
  }
  if (envExample && !envExample.includes('PNM_API_SECRET=')) {
    errors.push('.env.example must define PNM_API_SECRET placeholder');
  }
  if (envExample && (!envExample.includes('DEV_PUBLIC_DOMAIN=') || !envExample.includes('LAN_IP='))) {
    errors.push('.env.example must define DEV_PUBLIC_DOMAIN and LAN_IP for LAN HTTPS defaults');
  }
  return errors;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const read = (p) => readFile(path.join(rootDir, p), 'utf8');
  const files = {
    plugnmeet: await read('deploy/dev/config/plugnmeet.yaml'),
    livekit: await read('deploy/dev/config/livekit.yaml'),
    compose: await read('deploy/dev/compose.yaml'),
    nats: await read('deploy/dev/config/nats-server.conf'),
    envExample: await read('deploy/dev/.env.example'),
  };
  const errors = validateDevConfig(files);
  if (errors.length > 0) {
    for (const e of errors) console.error(`ERROR: ${e}`);
    process.exit(1);
  }
  console.log('deploy/dev config valid');
}
