import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDeploymentConfig } from './preflight.mjs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const composeForValidation = () => readFile(new URL('./production/compose.yaml', import.meta.url), 'utf8');

test('preflight accepts digest-pinned images and external runtime inputs', async () => {
  const compose = await composeForValidation();
  const result = validateDeploymentConfig({
    image: 'ghcr.io/example/server@sha256:' + 'a'.repeat(64),
    recorderImage: 'ghcr.io/example/recorder@sha256:' + 'b'.repeat(64),
    composeFile: new URL('./production/compose.yaml', import.meta.url).pathname,
    requiredEnv: Object.fromEntries(['PNM_CONFIG','PNM_CLIENT_CONFIG','PNM_RECORDER_CONFIG','NATS_CONFIG','LIVEKIT_CONFIG','MARIADB_ROOT_PASSWORD'].map((name) => [name, name === 'MARIADB_ROOT_PASSWORD' ? 'secret' : '/external/' + name])),
    compose,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
});

test('preflight rejects mutable tags and missing inputs', async () => {
  const result = validateDeploymentConfig({ image: 'ghcr.io/example/server:0.3.1' });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes('digest')));
  assert.ok(result.errors.some((error) => error.includes('Compose')));
  assert.ok(result.errors.some((error) => error.includes('runtime')));
});

test('preflight rejects mutable recorder image even with valid server digest', async () => {
  const compose = await composeForValidation();
  const result = validateDeploymentConfig({
    image: 'ghcr.io/example/server@sha256:' + 'a'.repeat(64),
    recorderImage: 'ghcr.io/example/recorder:latest',
    composeFile: 'deploy/production/compose.yaml',
    requiredEnv: {},
    compose,
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes('PNM_RECORDER_IMAGE')));
});

test('preflight rejects missing required runtime inputs', async () => {
  const compose = await composeForValidation();
  const result = validateDeploymentConfig({
    image: 'ghcr.io/example/server@sha256:' + 'a'.repeat(64),
    recorderImage: 'ghcr.io/example/recorder@sha256:' + 'b'.repeat(64),
    composeFile: 'deploy/production/compose.yaml',
    requiredEnv: { PNM_CONFIG: '' },
    compose,
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes('runtime')));
});

test('production Compose requires a read-only external client config.js mount', async () => {
  const compose = await composeForValidation();
  assert.match(compose, /\$\{PNM_CLIENT_CONFIG:\?Set PNM_CLIENT_CONFIG to an external client config\.js file\}:\/app\/client\/dist\/assets\/config\.js:ro/);
});

test('preflight rejects omitted or empty client config path', async () => {
  const compose = await composeForValidation();
  for (const requiredEnv of [
    { PNM_CONFIG: '/etc/server.yaml', MARIADB_ROOT_PASSWORD: 'secret' },
    { PNM_CONFIG: '/etc/server.yaml', PNM_CLIENT_CONFIG: '', MARIADB_ROOT_PASSWORD: 'secret' },
  ]) {
    const result = validateDeploymentConfig({
      image: 'ghcr.io/example/server@sha256:' + 'a'.repeat(64),
      recorderImage: 'ghcr.io/example/recorder@sha256:' + 'b'.repeat(64),
      composeFile: 'deploy/production/compose.yaml',
      requiredEnv,
      compose,
    });
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((error) => error.includes('runtime')));
  }
});

test('preflight CLI fails closed when digest and required configuration are absent', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'szmeet-preflight-'));
  const compose = path.join(dir, 'compose.yaml');
  try {
    await writeFile(compose, 'services: {}\n');
    const run = spawnSync(process.execPath, ['deploy/preflight.mjs', compose], {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /digest-pinned/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('preflight validates external Compose env file secret interpolation', async () => {
  const compose = await composeForValidation();
  const result = validateDeploymentConfig({
    image: 'ghcr.io/example/server@sha256:' + 'a'.repeat(64),
    recorderImage: 'ghcr.io/example/recorder@sha256:' + 'b'.repeat(64),
    composeFile: 'deploy/production/compose.yaml',
    requiredEnv: {
      PNM_CONFIG: '/etc/config.yaml', PNM_CLIENT_CONFIG: '/etc/client-config.js', PNM_RECORDER_CONFIG: '/etc/recorder.yaml',
      NATS_CONFIG: '/etc/nats.conf', LIVEKIT_CONFIG: '/etc/livekit.yaml', MARIADB_ROOT_PASSWORD: 'secret-from-external-env',
    },
    compose,
  });
  assert.equal(result.ok, true, result.errors.join('\n'));
});

test('preflight CLI succeeds when all required paths and secret are supplied externally', () => {
  const composePath = path.resolve('deploy/production/compose.yaml');
  const env = {
    ...process.env,
    PNM_SERVER_IMAGE: `ghcr.io/example/server@sha256:${'a'.repeat(64)}`,
    PNM_RECORDER_IMAGE: `ghcr.io/example/recorder@sha256:${'b'.repeat(64)}`,
    PNM_CONFIG: 'deploy/production/.env.example',
    PNM_CLIENT_CONFIG: 'deploy/production/.env.example',
    PNM_RECORDER_CONFIG: 'deploy/production/.env.example',
    NATS_CONFIG: 'deploy/production/.env.example',
    LIVEKIT_CONFIG: 'deploy/production/.env.example',
    MARIADB_ROOT_PASSWORD: 't'.repeat(32),
  };
  const run = spawnSync(process.execPath, ['deploy/preflight.mjs', composePath], { cwd: process.cwd(), env, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /preflight passed/);
  assert.doesNotMatch(run.stdout + run.stderr, /t{32}/);
});

test('preflight failure does not echo externally supplied database secret', () => {
  const composePath = path.resolve('deploy/production/compose.yaml');
  const secret = 'do-not-print-this-secret';
  const run = spawnSync(process.execPath, ['deploy/preflight.mjs', composePath], {
    cwd: process.cwd(), encoding: 'utf8',
    env: {
      ...process.env,
      PNM_SERVER_IMAGE: 'ghcr.io/example/server:latest',
      PNM_RECORDER_IMAGE: 'ghcr.io/example/recorder:latest',
      PNM_CONFIG: 'deploy/production/.env.example',
      PNM_CLIENT_CONFIG: 'deploy/production/.env.example',
      PNM_RECORDER_CONFIG: 'deploy/production/.env.example',
      NATS_CONFIG: 'deploy/production/.env.example',
      LIVEKIT_CONFIG: 'deploy/production/.env.example',
      MARIADB_ROOT_PASSWORD: secret,
    },
  });
  assert.equal(run.status, 1);
  assert.doesNotMatch(run.stderr, new RegExp(secret));
});

test('digest validation rejects mutable tags', async () => {
  const compose = await composeForValidation();
  const result = validateDeploymentConfig({
    image: 'ghcr.io/OWNER/REPOSITORY/server:latest',
    recorderImage: 'ghcr.io/OWNER/REPOSITORY/recorder:latest',
    composeFile: 'deploy/production/compose.yaml',
    requiredEnv: { PNM_CONFIG: '/config', PNM_CLIENT_CONFIG: '/client-config.js', MARIADB_ROOT_PASSWORD: 'secret' },
    compose,
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes('sha256')));
});

test('the deployed client config and externally advertised LiveKit host use public HTTPS origins', async () => {
  const config = await readFile(new URL('./production/plugnmeet.yaml.example', import.meta.url), 'utf8');
  assert.match(config, /auto_client_download:\s*\n\s+enabled: true\s*\n\s+server_url: "https:\/\/szmeet\.example\.com"/);
  assert.match(config, /livekit_info:[\s\S]*?host: "https:\/\/livekit\.example\.com"/);
  assert.doesNotMatch(config, /host\.docker\.internal|http:\/\/localhost:8080|http:\/\/livekit:7880/);
});

test('production LiveKit example enables external IP discovery for public UDP ICE candidates', async () => {
  const config = await readFile(new URL('./production/livekit.yaml.example', import.meta.url), 'utf8');
  const compose = await composeForValidation();
  assert.match(config, /rtc:\s*[\s\S]*?use_external_ip:\s*true/);
  assert.match(config, /udp_port:\s*7882/);
  assert.match(compose, /"7882:7882\/udp"/);
});
