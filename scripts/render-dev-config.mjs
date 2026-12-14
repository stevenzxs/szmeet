import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const devDir = path.join(rootDir, 'deploy/dev');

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

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const envPath = path.join(devDir, '.env');
  const examplePath = path.join(devDir, '.env.example');
  const env = {
    ...parseEnv(await readFile(examplePath, 'utf8')),
    ...(existsSync(envPath) ? parseEnv(await readFile(envPath, 'utf8')) : {}),
    ...Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v !== '')),
  };
  const outDir = path.join(devDir, '.rendered');
  await mkdir(outDir, { recursive: true });
  for (const name of ['plugnmeet.yaml', 'livekit.yaml', 'nats-server.conf']) {
    const tpl = await readFile(path.join(devDir, 'config', name), 'utf8');
    await writeFile(path.join(outDir, name), renderTemplate(tpl, env));
  }
  console.log('Rendered deploy/dev/.rendered/{plugnmeet.yaml,livekit.yaml,nats-server.conf}');
}
