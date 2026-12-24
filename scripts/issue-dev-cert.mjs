#!/usr/bin/env node
/**
 * 签发 / 续期本地局域网 dev 默认入口的 Let's Encrypt 证书（DNSPod DNS-01，通过 Docker 内 acme.sh 执行）。
 * 输出到 gitignored 的 deploy/dev/.rendered/certs/dev.crt 与 dev.key。
 *
 * 前置：在 deploy/dev/.env（已 gitignore）配置 DEV_PUBLIC_DOMAIN、DP_Id、DP_Key。
 * 用法：
 *   node scripts/issue-dev-cert.mjs          # 未签发则申请；acme.sh 卷内已有未到期证书则复用/按到期自动续期
 *   node scripts/issue-dev-cert.mjs --renew  # 仅检查并续期已有证书
 *   node scripts/issue-dev-cert.mjs --force  # 强制重新申请（注意 CA 每周重复签发限额）
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PUBLIC_DOMAIN, parseEnv } from './render-dev-config.mjs';

export function resolveCertRequestConfig(env) {
  const lower = Object.fromEntries(Object.entries(env).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    domain: env.DEV_PUBLIC_DOMAIN || DEFAULT_PUBLIC_DOMAIN,
    dpId: env.DP_Id || lower.dp_id || '',
    dpKey: env.DP_Key || lower.dp_key || '',
  };
}

const winPath = (p) => path.resolve(p).replace(/\\/g, '/');

export function certValidDaysRemaining(crtPath, minDays = 30) {
  try {
    execFileSync('openssl', ['x509', '-in', crtPath, '-noout', '-checkend', String(Math.floor(minDays * 86400))], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return true;
  } catch {
    return false;
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const devDir = path.join(rootDir, 'deploy/dev');
  const envPath = path.join(devDir, '.env');
  const env = {
    ...parseEnv(await readFile(path.join(devDir, '.env.example'), 'utf8')),
    ...(existsSync(envPath) ? parseEnv(await readFile(envPath, 'utf8')) : {}),
    ...Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v !== '')),
  };
  const { domain, dpId, dpKey } = resolveCertRequestConfig(env);

  const certsDir = path.join(devDir, '.rendered/certs');
  await mkdir(certsDir, { recursive: true });
  const crtPath = path.join(certsDir, 'dev.crt');
  const keyPath = path.join(certsDir, 'dev.key');

  const force = process.argv.includes('--force');
  const renewOnly = process.argv.includes('--renew');
  const volume = 'pnm-dev-acme';

  // Reuse already-provisioned legacy-named certificates in the same cert dir before requesting a new CA cert.
  if (!existsSync(crtPath) || !existsSync(keyPath)) {
    for (const stem of [domain, 'lan-meet']) {
      const legacyCrt = path.join(certsDir, `${stem}.crt`);
      const legacyKey = path.join(certsDir, `${stem}.key`);
      if (existsSync(legacyCrt) && existsSync(legacyKey) && certValidDaysRemaining(legacyCrt)) {
        await writeFile(crtPath, await readFile(legacyCrt));
        await writeFile(keyPath, await readFile(legacyKey));
        console.log(`Reused existing valid certificate from ${legacyCrt}`);
        break;
      }
    }
  }

  if (!force && existsSync(crtPath) && existsSync(keyPath) && certValidDaysRemaining(crtPath) && !renewOnly) {
    console.log(`Certificate already valid (>30 days): ${crtPath} (use --renew to check renewal or --force to reissue)`);
  } else {
    if (!dpId || !dpKey) {
      console.error('Missing DP_Id / DP_Key in deploy/dev/.env (required for DNSPod DNS-01 certificate issuance).');
      process.exit(2);
    }
    const childEnv = { ...process.env, DP_Id: dpId, DP_Key: dpKey };
    execFileSync('docker', ['volume', 'create', volume], { stdio: 'pipe', env: childEnv });

    const issueArgs = renewOnly
      ? ['run', '--rm', '-v', `${volume}:/acme.sh`, '-e', 'DP_Id', '-e', 'DP_Key', 'neilpang/acme.sh:latest', '--renew', '-d', domain, '--ecc']
      : ['run', '--rm', '-v', `${volume}:/acme.sh`, '-e', 'DP_Id', '-e', 'DP_Key', 'neilpang/acme.sh:latest', '--issue', '--dns', 'dns_dp', '-d', domain, '--server', 'letsencrypt', '--ecc', ...(force ? ['--force'] : [])];
    console.log(`Running acme.sh ${renewOnly ? '--renew' : '--issue'} for ${domain} via dns_dp...`);
    execFileSync('docker', issueArgs, { stdio: 'inherit', env: childEnv });

    execFileSync(
      'docker',
      [
        'run', '--rm', '-v', `${volume}:/acme.sh`, '-v', `${winPath(certsDir)}:/out`,
        'neilpang/acme.sh:latest', '--install-cert', '-d', domain, '--ecc',
        '--fullchain-file', '/out/dev.crt', '--key-file', '/out/dev.key',
      ],
      { stdio: 'inherit', env: childEnv },
    );
  }

  // Validate Caddy config with the real certificates and domain placeholder.
  execFileSync(
    'docker',
    [
      'run', '--rm', '-e', `DEV_PUBLIC_DOMAIN=${domain}`,
      '-v', `${winPath(path.join(devDir, 'Caddyfile'))}:/etc/caddy/Caddyfile:ro`,
      '-v', `${winPath(certsDir)}:/certs:ro`,
      'caddy:2-alpine', 'caddy', 'validate', '--config', '/etc/caddy/Caddyfile', '--adapter', 'caddyfile',
    ],
    { stdio: 'inherit' },
  );
  console.log('Caddyfile and certificates validated.');

  // Hot-reload running Caddy container so renewed certs apply without dropping active conferences.
  try {
    const running = execFileSync('docker', ['ps', '--filter', 'name=^/plugnmeet-dev-caddy-1$', '--format', '{{.Names}}'], {
      encoding: 'utf8',
    }).trim();
    if (running) {
      execFileSync('docker', ['exec', 'plugnmeet-dev-caddy-1', 'caddy', 'reload', '--config', '/etc/caddy/Caddyfile'], {
        stdio: 'inherit',
      });
      console.log('Reloaded running plugnmeet-dev-caddy-1 with updated certificates.');
    }
  } catch (err) {
    console.warn(`Caddy reload skipped (${err.message.split('\n')[0]}); run npm run dev:up to apply.`);
  }
}
