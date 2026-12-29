import { readFile, writeFile, mkdtemp, mkdir, rm, rename, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateLockfile, verifyUpstreamTrees, resolveTarballUrls } from './verify-upstream-baseline.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
console.warn('WARNING: import-upstream.mjs 会先删除并整目录替换 upstream/<component>，会抹掉上游目录内的产品定制。升级上游请使用非破坏式工具 `node scripts/upstream-sync.mjs`（见 docs/operations/upstream-sync.md）。');
const lock = JSON.parse(await readFile(path.join(rootDir, 'contracts/upstream.lock.json'), 'utf8'));
const lockErrors = validateLockfile(lock);
if (lockErrors.length > 0) {
  for (const e of lockErrors) console.error(`ERROR: ${e}`);
  process.exit(1);
}

const proxy = process.env.GITHUB_PROXY ?? 'https://ghproxy.stevenzxs.cn/';

for (const c of lock.components) {
  const urls = resolveTarballUrls(c.repo, c.commit, proxy);
  console.log(`Downloading ${c.name}@${c.tag} (${c.commit.slice(0, 7)})...`);
  let buf;
  let lastError;
  for (const url of urls) {
    try {
      console.log(`  trying ${url}`);
      const res = await fetch(url, { headers: { 'User-Agent': 'plugNmeet-product-bootstrap', Accept: 'application/vnd.github+json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      buf = Buffer.from(await res.arrayBuffer());
      break;
    } catch (err) {
      lastError = err;
      console.warn(`  failed: ${err.message}`);
    }
  }
  if (!buf) throw new Error(`Failed to download ${c.name}: ${lastError?.message}`);
  const tmp = await mkdtemp(path.join(rootDir, '.upstream-import-'));
  try {
    const tgz = path.join(tmp, 'src.tar.gz');
    await writeFile(tgz, buf);
    execFileSync('tar', ['-xzf', 'src.tar.gz'], { cwd: tmp, stdio: 'inherit' });
    const entries = await readdir(tmp);
    const top = entries.find((e) => e !== 'src.tar.gz');
    if (!top) throw new Error(`Empty tarball for ${c.name}`);
    const dest = path.join(rootDir, c.path);
    await mkdir(path.dirname(dest), { recursive: true });
    await rm(dest, { recursive: true, force: true });
    await rename(path.join(tmp, top), dest);
    console.log(`Imported ${c.name} -> ${c.path}`);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

if (!existsSync(path.join(rootDir, 'upstream'))) throw new Error('upstream directory missing after import');
const errors = verifyUpstreamTrees(rootDir, lock);
if (errors.length > 0) {
  for (const e of errors) console.error(`ERROR: ${e}`);
  process.exit(1);
}
console.log('All upstream snapshots imported and verified.');
