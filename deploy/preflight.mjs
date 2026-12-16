import { access, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function validateDeploymentConfig({ image, recorderImage, composeFile, requiredEnv, compose = '' } = {}) {
  const errors = [];
  if (!image) errors.push('Missing image; runtime image must be digest-pinned.');
  else if (!/^.+@sha256:[a-f0-9]{64}$/.test(image)) errors.push('Image must use an immutable sha256 digest reference.');
  if (!recorderImage) errors.push('Missing PNM_RECORDER_IMAGE; recorder image must be digest-pinned.');
  else if (!/^.+@sha256:[a-f0-9]{64}$/.test(recorderImage)) errors.push('PNM_RECORDER_IMAGE must use an immutable sha256 digest reference.');
  const requiredRuntimeInputs = ['PNM_CONFIG', 'PNM_CLIENT_CONFIG', 'PNM_RECORDER_CONFIG', 'NATS_CONFIG', 'LIVEKIT_CONFIG', 'MARIADB_ROOT_PASSWORD'];
  if (!requiredEnv || requiredRuntimeInputs.some((name) => !requiredEnv[name])) {
    errors.push('Missing required runtime configuration values.');
  }
  if (!composeFile) errors.push('Missing Compose file.');
  for (const name of ['PNM_CONFIG', 'PNM_CLIENT_CONFIG', 'PNM_RECORDER_CONFIG', 'NATS_CONFIG', 'LIVEKIT_CONFIG']) {
    if (!compose.includes('${' + name + ':')) errors.push(`Compose does not declare required ${name} input.`);
  }
  if (!compose.includes('${MARIADB_ROOT_PASSWORD:')) errors.push('Compose does not require external MARIADB_ROOT_PASSWORD.');
  if (!compose.includes('image: ${PNM_SERVER_IMAGE:') || !compose.includes('image: ${PNM_RECORDER_IMAGE:')) {
    errors.push('Compose must declare both server and recorder release images.');
  }
  if (!compose.includes('/dev/snd')) errors.push('Compose does not configure the recorder audio device.');
  return { ok: errors.length === 0, errors };
}

async function main() {
  const composeFile = process.argv[2];
  if (!composeFile) throw new Error('Usage: node deploy/preflight.mjs COMPOSE_FILE');
  await access(composeFile);
  const compose = await readFile(composeFile, 'utf8');
  const image = process.env.PNM_SERVER_IMAGE;
  const recorderImage = process.env.PNM_RECORDER_IMAGE;
  const requiredEnv = Object.fromEntries(['PNM_CONFIG', 'PNM_CLIENT_CONFIG', 'PNM_RECORDER_CONFIG', 'NATS_CONFIG', 'LIVEKIT_CONFIG', 'MARIADB_ROOT_PASSWORD']
    .map((name) => [name, process.env[name]]));
  const result = validateDeploymentConfig({ image, recorderImage, composeFile, requiredEnv, compose });
  if (process.env.PNM_SERVER_IMAGE?.includes('OWNER/REPOSITORY') || process.env.PNM_RECORDER_IMAGE?.includes('OWNER/REPOSITORY')) {
    result.errors.push('Replace .env.example image placeholders with the verified release image digests.');
  }
  for (const name of ['PNM_CONFIG', 'PNM_CLIENT_CONFIG', 'PNM_RECORDER_CONFIG', 'NATS_CONFIG', 'LIVEKIT_CONFIG']) {
    const value = process.env[name];
    if (value) {
      try { await access(value); } catch { result.errors.push(`${name} path does not exist: ${value}`); }
    }
  }
  if (!process.env.MARIADB_ROOT_PASSWORD) result.errors.push('Set MARIADB_ROOT_PASSWORD in the external Compose env file (value is not printed).');
  if (result.errors.length) {
    process.stderr.write(`${result.errors.join('\n')}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write('Deployment preflight passed (local validation only; no server connection or mutation).\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
