import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const devDir = path.join(rootDir, 'deploy/dev');

export const DEFAULT_PUBLIC_DOMAIN = 'lan-meet.whclaw.top';

export function parseEnv(text) {
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    env[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
  return env;
}

export function renderTemplate(template, vars) {
  return template.replace(/\$\{([A-Z0-9_]+)\}/g, (match, key) => {
    if (!(key in vars) || vars[key] === '') throw new Error(`Missing required env var: ${key}`);
    return vars[key];
  });
}

const NON_PHYSICAL_IFACE_RE =
  /vmware|vmnet|virtualbox|vethernet|default switch|docker|zerotier|wintun|tap-windows|\btap\b|\btun\b|wsl|hyper-v|loopback|sv-connection|tailscale|vpn/i;
const PREFERRED_IFACE_RE = /^(wlan|wi-?fi|ethernet|以太网|无线|有线)/i;

/**
 * Picks the LAN IPv4 of a physical network adapter for LiveKit node_ip advertisement.
 * Excludes loopback, link-local, virtual machine switches, Docker, ZeroTier and VPN adapters.
 */
export function detectLanIpv4(interfaces = os.networkInterfaces()) {
  const candidates = [];
  for (const [name, addrs] of Object.entries(interfaces || {})) {
    for (const addr of addrs || []) {
      const familyV4 = addr.family === 'IPv4' || addr.family === 4;
      if (!familyV4 || addr.internal) continue;
      if (addr.address.startsWith('127.') || addr.address.startsWith('169.254.')) continue;
      if (NON_PHYSICAL_IFACE_RE.test(name)) continue;
      candidates.push({ name, address: addr.address, preferred: PREFERRED_IFACE_RE.test(name) });
    }
  }
  candidates.sort((a, b) => Number(b.preferred) - Number(a.preferred));
  return candidates[0]?.address || '';
}

export function buildRenderVars(env, interfaces = os.networkInterfaces()) {
  return {
    ...env,
    DEV_PUBLIC_DOMAIN: env.DEV_PUBLIC_DOMAIN || DEFAULT_PUBLIC_DOMAIN,
    LAN_IP: env.LAN_IP || detectLanIpv4(interfaces) || '127.0.0.1',
  };
}

/**
 * Recorder containers need the resolved LAN IP even when deploy/dev/.env leaves
 * LAN_IP empty: docker compose interpolates ${LAN_IP:-} straight from the raw
 * .env file, so an empty value would inject DEV_LAN_IP="" and override any
 * env_file entry. Rendering an explicit env file from the already-resolved
 * vars guarantees the container always agrees with livekit rtc.node_ip.
 */
export function buildRecorderEnv(vars) {
  if (!vars.LAN_IP) throw new Error('Missing required render var: LAN_IP');
  return `DEV_LAN_IP=${vars.LAN_IP}\n`;
}

/**
 * Production vite builds do not overwrite dist/assets/config.js, so render-dev-config keeps
 * the browser runtime serverUrl aligned with DEV_PUBLIC_DOMAIN on every dev:render / dev:up.
 */
export function buildClientConfigJs(sampleJs, domain) {
  if (!/serverUrl:\s*["'][^"']*["']/.test(sampleJs)) {
    throw new Error('config_sample.js does not contain a serverUrl field');
  }
  const expr =
    `(location.protocol === 'https:' || ['localhost', '127.0.0.1', '::1'].includes(location.hostname) ? location.origin : 'https://${domain}')`;
  return sampleJs.replace(/serverUrl:\s*["'][^"']*["']/, `serverUrl: ${expr}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const envPath = path.join(devDir, '.env');
  const examplePath = path.join(devDir, '.env.example');
  const rawEnv = {
    ...parseEnv(await readFile(examplePath, 'utf8')),
    ...(existsSync(envPath) ? parseEnv(await readFile(envPath, 'utf8')) : {}),
    ...Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v !== '')),
  };
  // Remove empty strings so buildRenderVars can apply LAN_IP auto-detection cleanly.
  for (const k of Object.keys(rawEnv)) if (rawEnv[k] === '') delete rawEnv[k];
  const vars = buildRenderVars(rawEnv);

  const outDir = path.join(devDir, '.rendered');
  await mkdir(outDir, { recursive: true });
  for (const name of ['plugnmeet.yaml', 'livekit.yaml', 'nats-server.conf', 'recorder.yaml']) {
    const tpl = await readFile(path.join(devDir, 'config', name), 'utf8');
    await writeFile(path.join(outDir, name), renderTemplate(tpl, vars));
  }
  await writeFile(path.join(outDir, 'recorder.env'), buildRecorderEnv(vars));

  const clientConfigDir = path.join(rootDir, 'upstream/plugnmeet-client/dist/assets');
  const clientSamplePath = path.join(rootDir, 'upstream/plugnmeet-client/src/assets/config_sample.js');
  await mkdir(clientConfigDir, { recursive: true });
  const sampleJs = await readFile(clientSamplePath, 'utf8');
  await writeFile(path.join(clientConfigDir, 'config.js'), buildClientConfigJs(sampleJs, vars.DEV_PUBLIC_DOMAIN));

  console.log(
    `Rendered deploy/dev/.rendered/{plugnmeet.yaml,livekit.yaml,nats-server.conf,recorder.yaml,recorder.env} and client config.js (domain=${vars.DEV_PUBLIC_DOMAIN}, LAN_IP=${vars.LAN_IP})`,
  );
}
