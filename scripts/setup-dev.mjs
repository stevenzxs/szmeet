import { existsSync, readdirSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REQUIRED_VOLUMES = ['plugnmeet-go-mod-cache', 'plugnmeet-go-build-cache'];

export function planDevSetup({ hasEnv, hasClientDist, hasPlaywrightPkg, hasChromium, existingVolumes }) {
  const steps = [];
  if (!REQUIRED_VOLUMES.every((v) => existingVolumes.includes(v))) {
    steps.push({ name: 'create-go-volumes' });
  }
  if (!hasEnv) steps.push({ name: 'create-env-file' });
  steps.push({ name: 'render-dev-config' });
  if (!hasClientDist) steps.push({ name: 'build-client-dist' });
  if (!hasPlaywrightPkg || !hasChromium) steps.push({ name: 'install-e2e-playwright' });
  return steps;
}

function run(cmd, args, opts = {}) {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { stdio: 'inherit', ...opts });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const devDir = path.join(rootDir, 'deploy/dev');
  const clientDir = path.join(rootDir, 'upstream/plugnmeet-client');
  const e2eDir = path.join(rootDir, 'tools/e2e');
  const existingVolumes = execFileSync('docker', ['volume', 'ls', '--format', '{{.Name}}'], { encoding: 'utf8' })
    .split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const browsersDir = path.join(e2eDir, 'node_modules/playwright-core/.local-browsers');
  const steps = planDevSetup({
    hasEnv: existsSync(path.join(devDir, '.env')),
    hasClientDist: existsSync(path.join(clientDir, 'dist/index.html')),
    hasPlaywrightPkg: existsSync(path.join(e2eDir, 'node_modules/playwright')),
    hasChromium: existsSync(browsersDir) && readdirSync(browsersDir).some((d) => d.startsWith('chromium')),
    existingVolumes,
  });

  for (const step of steps) {
    console.log(`==> ${step.name}`);
    switch (step.name) {
      case 'create-go-volumes':
        for (const v of REQUIRED_VOLUMES) {
          if (!existingVolumes.includes(v)) run('docker', ['volume', 'create', v]);
        }
        break;
      case 'create-env-file':
        await copyFile(path.join(devDir, '.env.example'), path.join(devDir, '.env'));
        break;
      case 'render-dev-config':
        run(process.execPath, [path.join(rootDir, 'scripts/render-dev-config.mjs')]);
        break;
      case 'build-client-dist':
        if (process.platform === 'win32') {
          run(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'corepack pnpm install --frozen-lockfile && corepack pnpm run build'], { cwd: clientDir, env: { ...process.env, HUSKY: '0' } });
        } else {
          run('sh', ['-c', 'corepack pnpm install --frozen-lockfile && corepack pnpm run build'], { cwd: clientDir, env: { ...process.env, HUSKY: '0' } });
        }
        break;
      case 'install-e2e-playwright':
        run('npm', ['install', '--no-audit', '--no-fund'], { cwd: e2eDir, env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: '0' }, shell: process.platform === 'win32' });
        run('npx', ['playwright', 'install', 'chromium'], { cwd: e2eDir, env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: '0' }, shell: process.platform === 'win32' });
        break;
    }
  }
  console.log('Dev environment setup complete. Next: npm run dev:up && npm run smoke:meeting');
}
