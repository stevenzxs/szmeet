import { readFile, writeFile, mkdir, mkdtemp, rm, rename, readdir, stat, copyFile, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveTarballUrls } from './verify-upstream-baseline.mjs';

export const CATEGORIES = ['security', 'protocol-deps', 'feature', 'refactor'];
export const CATEGORY_LABELS = {
  security: '安全修复',
  'protocol-deps': '协议依赖',
  feature: '新功能',
  refactor: '重构',
};

const CATEGORY_ALIASES = {
  security: 'security',
  '安全修复': 'security',
  'protocol-deps': 'protocol-deps',
  'protocol': 'protocol-deps',
  'deps': 'protocol-deps',
  '协议依赖': 'protocol-deps',
  feature: 'feature',
  '新功能': 'feature',
  refactor: 'refactor',
  '重构': 'refactor',
};

const SECURITY_PATH_RE = /(^|\/)(auth|authz|security|crypto|password|token|secret|permission|permissions|rbac|sanitize|csrf|xss|middleware|jwt|oauth)([^/]*)$/i;
const SECURITY_CONTENT_RE = /(cve-\d{4}-\d+|security fix|vulnerab|sanitiz|xss|csrf|authz|authn|rate.?limit|hmac|bcrypt)/i;
const DEPENDENCY_PATH_RE = /(^|\/)(go\.mod|go\.sum|go\.work|package\.json|package-lock\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|yarn\.lock)$/i;
const PROTOCOL_PATH_RE = /(\.proto$|\.graphql$|openapi|swagger|api-contract|sql_dump\/|(^|\/)migrations?\/)/i;

const MAX_TEXT_BYTES = 512 * 1024;
const DEFAULT_GITHUB_PROXY = 'https://ghproxy.stevenzxs.cn/';

export function normalizeCategory(value) {
  return CATEGORY_ALIASES[String(value || '').trim().toLowerCase()] || CATEGORY_ALIASES[String(value || '').trim()] || null;
}

export function parseSemver(value) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(String(value || '').trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

export function findComponent(lock, name) {
  if (!lock || !Array.isArray(lock.components)) throw new Error('lockfile must contain a components array');
  const normalized = String(name || '').trim().toLowerCase();
  const match = lock.components.find((c) => {
    const n = c.name.toLowerCase();
    return n === normalized || n.replace(/^plugnmeet-/, '') === normalized || c.repo.toLowerCase() === normalized;
  });
  if (!match) {
    throw new Error(`Unknown component "${name}". Available: ${lock.components.map((c) => c.name).join(', ')}`);
  }
  return match;
}

async function sha256File(file) {
  const buf = await readFile(file);
  return createHash('sha256').update(buf).digest('hex');
}

async function walkFiles(dir, prefix = '') {
  const out = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return out;
    throw err;
  }
  for (const entry of entries) {
    if (entry.name === '.git') continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...await walkFiles(full, rel));
    } else if (entry.isFile()) {
      const info = await stat(full);
      out.push({ rel, full, size: info.size });
    }
  }
  return out;
}

export async function snapshotTree(dir) {
  const files = await walkFiles(dir);
  const map = new Map();
  for (const f of files) {
    map.set(f.rel, { hash: await sha256File(f.full), size: f.size, full: f.full });
  }
  return map;
}

function similarLines(baseText, theirsText) {
  const toLines = (t) => t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const a = toLines(baseText);
  const b = toLines(theirsText);
  const total = Math.max(a.length, b.length);
  if (total === 0) return 1;
  const counts = new Map();
  for (const line of a) counts.set(line, (counts.get(line) || 0) + 1);
  let common = 0;
  for (const line of b) {
    const n = counts.get(line) || 0;
    if (n > 0) { common += 1; counts.set(line, n - 1); }
  }
  return common / total;
}

export function classifyChange({ path: rel, baseText = null, theirsText = null }) {
  const reasons = [];
  if (SECURITY_PATH_RE.test(rel)) {
    reasons.push(`path matches security pattern (${rel})`);
  }
  const changedLines = [];
  if (baseText !== null || theirsText !== null) {
    const baseLines = new Set((baseText || '').split(/\r?\n/));
    for (const line of (theirsText || '').split(/\r?\n/)) {
      if (!baseLines.has(line)) changedLines.push(line);
    }
  }
  const changedSample = changedLines.join('\n');
  if (changedSample && SECURITY_CONTENT_RE.test(changedSample)) {
    reasons.push('changed content matches security keywords');
  }
  if (reasons.length > 0) return { category: 'security', reasons };

  if (DEPENDENCY_PATH_RE.test(rel)) reasons.push('dependency manifest/lockfile changed');
  if (PROTOCOL_PATH_RE.test(rel)) reasons.push('protocol/schema/migration path changed');
  if (reasons.length > 0) return { category: 'protocol-deps', reasons };

  if (baseText !== null && theirsText !== null) {
    const similarity = similarLines(baseText, theirsText);
    if (similarity >= 0.8) {
      reasons.push(`high line similarity (${similarity.toFixed(2)}) suggests refactor/formatting`);
      return { category: 'refactor', reasons };
    }
  } else if (baseText !== null && theirsText === null) {
    reasons.push('file removed upstream (treated conservatively as refactor)');
    return { category: 'refactor', reasons };
  }
  reasons.push('default heuristic: new or substantially changed behavior');
  return { category: 'feature', reasons };
}

async function readTextSafe(full, size) {
  if (!full || size > MAX_TEXT_BYTES) return null;
  try {
    const text = await readFile(full, 'utf8');
    return text.includes('\u0000') ? null : text;
  } catch {
    return null;
  }
}

export async function diffTrees({ baseDir, localDir, theirsDir, component = '', overrides = {} } = {}) {
  const [base, local, theirs] = await Promise.all([
    snapshotTree(baseDir),
    snapshotTree(localDir),
    snapshotTree(theirsDir),
  ]);
  const paths = [...new Set([...base.keys(), ...local.keys(), ...theirs.keys()])].sort();
  const entries = [];
  for (const rel of paths) {
    const b = base.get(rel);
    const l = local.get(rel);
    const t = theirs.get(rel);
    const baseHash = b?.hash ?? null;
    const localHash = l?.hash ?? null;
    const theirsHash = t?.hash ?? null;
    const localChanged = localHash !== baseHash;
    const theirsChanged = theirsHash !== baseHash;
    let status;
    if (!localChanged && !theirsChanged) status = 'unchanged';
    else if (!localChanged) status = theirsHash === null ? 'theirs-deleted' : 'theirs-only';
    else if (!theirsChanged) status = localHash === null ? 'local-deleted' : 'local-only';
    else if (localHash === theirsHash) status = 'same-change';
    else status = 'conflict';

    const entry = { component, path: rel, status, localChanged, theirsChanged };
    if (status !== 'unchanged' && theirsChanged) {
      const baseText = await readTextSafe(b?.full, b?.size ?? 0);
      const theirsText = await readTextSafe(t?.full, t?.size ?? 0);
      const heuristic = classifyChange({ path: rel, baseText, theirsText });
      const overrideKey = `${component}:${rel}`;
      const override = overrides[overrideKey] ?? overrides[rel];
      const normalizedOverride = override ? normalizeCategory(override) : null;
      entry.category = normalizedOverride || heuristic.category;
      entry.categorySource = normalizedOverride ? 'override' : 'heuristic';
      entry.reasons = heuristic.reasons;
      if (normalizedOverride) entry.reasons = [...heuristic.reasons, `manual override -> ${normalizedOverride}`];
    }
    entries.push(entry);
  }
  const conflicts = entries.filter((e) => e.status === 'conflict').map((e) => e.path);
  const changed = entries.filter((e) => e.status !== 'unchanged');
  const summary = { totalFiles: paths.length, changed: changed.length, conflicts: conflicts.length, byCategory: {} };
  for (const cat of CATEGORIES) summary.byCategory[cat] = 0;
  for (const e of changed) {
    if (e.category) summary.byCategory[e.category] += 1;
  }
  return { component, entries, changed, conflicts, summary };
}

export async function loadLock(rootDir) {
  const lockPath = path.join(rootDir, 'contracts/upstream.lock.json');
  return JSON.parse(await readFile(lockPath, 'utf8'));
}

function githubHeaders(token) {
  const headers = {
    'User-Agent': 'szmeet-upstream-sync',
    Accept: 'application/vnd.github+json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export async function fetchLatestReleaseTag(component, { fetchImpl = fetch, token = process.env.GITHUB_TOKEN } = {}) {
  const headers = githubHeaders(token);
  const releaseUrl = `https://api.github.com/repos/${component.repo}/releases/latest`;
  let releaseError = '';
  try {
    const res = await fetchImpl(releaseUrl, { headers });
    if (res.ok) {
      const data = await res.json();
      if (data.tag_name) return { tag: data.tag_name, source: 'release' };
      releaseError = 'release payload has no tag_name';
    } else {
      releaseError = `HTTP ${res.status}`;
    }
  } catch (err) {
    releaseError = err.message;
  }
  const tagsUrl = `https://api.github.com/repos/${component.repo}/tags?per_page=50`;
  try {
    const res = await fetchImpl(tagsUrl, { headers });
    if (!res.ok) {
      throw new Error(`release lookup failed (${releaseError}); tags lookup failed (HTTP ${res.status})`);
    }
    const tags = await res.json();
    const names = Array.isArray(tags) ? tags.map((t) => t.name).filter(Boolean) : [];
    if (names.length === 0) throw new Error(`release lookup failed (${releaseError}); no tags returned`);
    const semverTags = names.filter((n) => parseSemver(n));
    if (semverTags.length > 0) {
      semverTags.sort((a, b) => compareSemver(b, a));
      return { tag: semverTags[0], source: 'tags' };
    }
    return { tag: names[0], source: 'tags' };
  } catch (err) {
    throw new Error(`无法访问 GitHub API 查询 ${component.repo} 最新版本（release: ${releaseError}; tags: ${err.message}）`);
  }
}

export async function checkUpstream({ rootDir, fetchImpl = fetch, token = process.env.GITHUB_TOKEN } = {}) {
  const lock = await loadLock(rootDir);
  const results = [];
  for (const component of lock.components) {
    const latest = await fetchLatestReleaseTag(component, { fetchImpl, token });
    const cmp = compareSemver(latest.tag, component.tag);
    results.push({
      name: component.name,
      repo: component.repo,
      lockedTag: component.tag,
      lockedCommit: component.commit,
      latestTag: latest.tag,
      source: latest.source,
      updateAvailable: cmp === null ? null : cmp > 0,
    });
  }
  return results;
}

export async function downloadTarball(urls, { fetchImpl = fetch } = {}) {
  let lastError;
  for (const url of urls) {
    try {
      const res = await fetchImpl(url, { headers: { 'User-Agent': 'szmeet-upstream-sync', Accept: 'application/vnd.github+json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`下载上游 tarball 失败: ${lastError?.message} (tried ${urls.join(', ')})`);
}

export function extractTarball(buffer, destDir) {
  return (async () => {
    const tmp = await mkdtemp(path.join(tmpdir(), 'szmeet-upstream-extract-'));
    try {
      await writeFile(path.join(tmp, 'src.tar.gz'), buffer);
      execFileSync('tar', ['-xzf', 'src.tar.gz'], { cwd: tmp, stdio: 'pipe' });
      const entries = await readdir(tmp);
      const top = entries.find((e) => e !== 'src.tar.gz');
      if (!top) throw new Error('tarball 解压后为空');
      await rm(destDir, { recursive: true, force: true });
      await mkdir(path.dirname(destDir), { recursive: true });
      await rename(path.join(tmp, top), destDir);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  })();
}

export async function stageComponent({
  rootDir,
  name,
  ref,
  outDir,
  fetchImpl = fetch,
  proxy = process.env.GITHUB_PROXY ?? DEFAULT_GITHUB_PROXY,
} = {}) {
  if (!ref) throw new Error('stage requires --ref <tag|commit>');
  const lock = await loadLock(rootDir);
  const component = findComponent(lock, name);
  const stageDir = outDir ? path.resolve(outDir) : await mkdtemp(path.join(tmpdir(), 'szmeet-upstream-stage-'));
  const manifestPath = path.join(stageDir, 'manifest.json');
  let manifest = { version: 1, createdAt: new Date().toISOString(), components: [] };
  if (existsSync(manifestPath)) {
    try { manifest = JSON.parse(await readFile(manifestPath, 'utf8')); } catch { /* overwrite corrupt manifest */ }
  }
  const relBase = `components/${component.name}/base`;
  const relTheirs = `components/${component.name}/theirs`;
  const baseDir = path.join(stageDir, relBase);
  const theirsDir = path.join(stageDir, relTheirs);
  await mkdir(path.dirname(baseDir), { recursive: true });

  const baseUrls = resolveTarballUrls(component.repo, component.commit, proxy);
  const baseBuf = await downloadTarball(baseUrls, { fetchImpl });
  await extractTarball(baseBuf, baseDir);

  const theirsUrls = resolveTarballUrls(component.repo, ref, proxy);
  const theirsBuf = await downloadTarball(theirsUrls, { fetchImpl });
  await extractTarball(theirsBuf, theirsDir);

  const entry = {
    name: component.name,
    repo: component.repo,
    lockedTag: component.tag,
    lockedCommit: component.commit,
    targetRef: ref,
    path: component.path,
    baseDir: relBase,
    theirsDir: relTheirs,
  };
  manifest.components = [...(manifest.components || []).filter((c) => c.name !== component.name), entry];
  manifest.updatedAt = new Date().toISOString();
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  manifest.stagingDir = stageDir;
  return manifest;
}

export async function loadStage(stageDir) {
  const resolved = path.resolve(stageDir);
  const manifestPath = path.join(resolved, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`stage 目录无效（缺少 manifest.json）: ${resolved}`);
  }
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  return { stageDir: resolved, manifest };
}

export async function loadOverrides(stageDir) {
  const p = path.join(stageDir, 'overrides.json');
  if (!existsSync(p)) return {};
  return JSON.parse(await readFile(p, 'utf8'));
}

export async function saveOverride(stageDir, key, category) {
  const normalized = normalizeCategory(category);
  if (!normalized) throw new Error(`Unknown category "${category}". Use one of: ${CATEGORIES.join(', ')}`);
  const overrides = await loadOverrides(stageDir);
  overrides[key] = normalized;
  await writeFile(path.join(stageDir, 'overrides.json'), `${JSON.stringify(overrides, null, 2)}\n`);
  return overrides;
}

export async function diffStage({ stageDir, rootDir, componentName = null } = {}) {
  const { stageDir: resolved, manifest } = await loadStage(stageDir);
  const overrides = await loadOverrides(resolved);
  const comps = manifest.components.filter((c) => !componentName || findComponent({ components: manifest.components }, componentName).name === c.name);
  if (comps.length === 0) throw new Error(`stage 中未找到组件 ${componentName}`);
  const results = [];
  for (const comp of comps) {
    results.push(await diffTrees({
      component: comp.name,
      baseDir: path.join(resolved, comp.baseDir),
      localDir: path.join(rootDir, comp.path),
      theirsDir: path.join(resolved, comp.theirsDir),
      overrides,
    }));
  }
  return { stageDir: resolved, manifest, results };
}

async function listTreeRelative(dir) {
  const snap = await snapshotTree(dir);
  return snap;
}

async function ensureDirFor(file) {
  await mkdir(path.dirname(file), { recursive: true });
}

export async function applyComponentTrees({ baseDir, localDir, theirsDir, component = '', dryRun = false } = {}) {
  const [base, local, theirs] = await Promise.all([
    snapshotTree(baseDir),
    snapshotTree(localDir),
    snapshotTree(theirsDir),
  ]);
  const paths = [...new Set([...base.keys(), ...local.keys(), ...theirs.keys()])].sort();
  const actions = [];
  const conflicts = [];
  for (const rel of paths) {
    const b = base.get(rel);
    const l = local.get(rel);
    const t = theirs.get(rel);
    const baseHash = b?.hash ?? null;
    const localHash = l?.hash ?? null;
    const theirsHash = t?.hash ?? null;
    const localChanged = localHash !== baseHash;
    const theirsChanged = theirsHash !== baseHash;
    if (!theirsChanged || localChanged) {
      if (localChanged && theirsChanged && localHash !== theirsHash) {
        conflicts.push({ component, path: rel, reason: '本地与上游同时修改且内容不同，未自动覆盖' });
      }
      continue;
    }
    if (theirsHash === null) {
      actions.push({ component, path: rel, action: 'delete-local' });
      if (!dryRun && existsSync(path.join(localDir, rel))) await unlink(path.join(localDir, rel));
    } else {
      actions.push({ component, path: rel, action: l ? 'overwrite' : 'add' });
      if (!dryRun) {
        const dest = path.join(localDir, rel);
        await ensureDirFor(dest);
        await copyFile(t.full, dest);
      }
    }
  }
  return { component, actions, conflicts, exitCode: conflicts.length > 0 ? 2 : 0 };
}

export async function applyStage({ stageDir, rootDir, componentName = null, dryRun = false, allowDirty = false, checkGit = true } = {}) {
  const { stageDir: resolved, manifest } = await loadStage(stageDir);
  const comps = manifest.components.filter((c) => !componentName || findComponent({ components: manifest.components }, componentName).name === c.name);
  if (comps.length === 0) throw new Error(`stage 中未找到组件 ${componentName}`);
  if (checkGit && !dryRun && existsSync(path.join(rootDir, '.git'))) {
    for (const comp of comps) {
      const status = execFileSync('git', ['status', '--porcelain', '--', comp.path], { cwd: rootDir, encoding: 'utf8' });
      if (status.trim() && !allowDirty) {
        throw new Error(`目标目录 ${comp.path} 存在未提交改动（${status.trim().split(/\r?\n/).length} 项）。请先提交或使用 --allow-dirty。`);
      }
    }
  }
  const results = [];
  for (const comp of comps) {
    results.push(await applyComponentTrees({
      component: comp.name,
      baseDir: path.join(resolved, comp.baseDir),
      localDir: path.join(rootDir, comp.path),
      theirsDir: path.join(resolved, comp.theirsDir),
      dryRun,
    }));
  }
  const conflicts = results.flatMap((r) => r.conflicts);
  const actions = results.flatMap((r) => r.actions);
  const report = {
    stageDir: resolved,
    appliedAt: new Date().toISOString(),
    dryRun,
    components: results,
    conflictCount: conflicts.length,
    actionCount: actions.length,
    conflicts,
  };
  await writeFile(path.join(resolved, 'apply-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  return { ...report, exitCode: conflicts.length > 0 ? 2 : 0 };
}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i += 1;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function printCheck(results, asJson) {
  if (asJson) {
    process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
    return;
  }
  for (const r of results) {
    const flag = r.updateAvailable === true ? 'UPDATE AVAILABLE' : r.updateAvailable === false ? 'up to date' : 'unknown (non-semver tag)';
    process.stdout.write(`${r.name}: locked ${r.lockedTag} -> latest ${r.latestTag} [${flag}] (${r.repo}, source=${r.source})\n`);
  }
}

function printDiff(diff, asJson) {
  if (asJson) {
    process.stdout.write(`${JSON.stringify(diff, null, 2)}\n`);
    return;
  }
  for (const result of diff.results) {
    process.stdout.write(`\n[${result.component}] ${result.summary.changed} changed / ${result.summary.totalFiles} files, ${result.summary.conflicts} conflicts\n`);
    process.stdout.write(`  categories: ${CATEGORIES.map((c) => `${CATEGORY_LABELS[c]}=${result.summary.byCategory[c]}`).join(', ')}\n`);
    for (const entry of result.changed) {
      const cat = entry.category ? `${CATEGORY_LABELS[entry.category]}` : '-';
      process.stdout.write(`  ${entry.status.padEnd(14)} ${cat.padEnd(8)} ${entry.path}${entry.categorySource === 'override' ? ' [override]' : ''}\n`);
      if (entry.reasons?.length) process.stdout.write(`      reason: ${entry.reasons.join('; ')}\n`);
    }
    if (result.conflicts.length > 0) {
      process.stdout.write(`  conflicts (manual merge): ${result.conflicts.join(', ')}\n`);
    }
  }
}

export async function main(argv = process.argv.slice(2)) {
  const { positional, flags } = parseArgs(argv);
  const command = positional[0];
  const rootDir = flags.root ? path.resolve(flags.root) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  if (!command || command === 'help' || flags.help) {
    process.stdout.write(`Usage:
  node scripts/upstream-sync.mjs check [--json]
  node scripts/upstream-sync.mjs stage --component <name> --ref <tag|commit> [--out <dir>]
  node scripts/upstream-sync.mjs diff --stage <dir> [--component <name>] [--json] [--classify "<component>:<path>=<category>"]
  node scripts/upstream-sync.mjs apply --stage <dir> [--component <name>] [--dry-run] [--allow-dirty] [--json]

Categories: ${CATEGORIES.join(', ')} (${Object.values(CATEGORY_LABELS).join(' / ')})
`);
    return 0;
  }
  if (command === 'check') {
    const results = await checkUpstream({ rootDir });
    printCheck(results, Boolean(flags.json));
    return 0;
  }
  if (command === 'stage') {
    const component = flags.component;
    const ref = flags.ref;
    if (!component || !ref) throw new Error('stage requires --component <name> and --ref <tag|commit>');
    const manifest = await stageComponent({ rootDir, name: component, ref, outDir: flags.out });
    if (flags.json) process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
    else process.stdout.write(`Staged ${manifest.components.map((c) => c.name).join(', ')} at: ${manifest.stagingDir}\n`);
    return 0;
  }
  if (command === 'diff') {
    const stageDir = flags.stage;
    if (!stageDir) throw new Error('diff requires --stage <dir>');
    if (flags.classify) {
      const spec = String(flags.classify);
      const eq = spec.lastIndexOf('=');
      const colon = spec.indexOf(':');
      if (eq === -1 || colon === -1 || colon > eq) throw new Error('--classify expects "<component>:<path>=<category>"');
      const key = spec.slice(0, eq);
      const category = spec.slice(eq + 1);
      await saveOverride(stageDir, key, category);
    }
    const diff = await diffStage({ stageDir, rootDir, componentName: flags.component });
    printDiff(diff, Boolean(flags.json));
    return diff.results.some((r) => r.conflicts.length > 0) ? 2 : 0;
  }
  if (command === 'apply') {
    const stageDir = flags.stage;
    if (!stageDir) throw new Error('apply requires --stage <dir>');
    if (flags['dry-run']) process.stdout.write('DRY RUN: no files will be modified.\n');
    const result = await applyStage({
      stageDir,
      rootDir,
      componentName: flags.component,
      dryRun: Boolean(flags['dry-run']),
      allowDirty: Boolean(flags['allow-dirty']),
    });
    if (flags.json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    else {
      for (const act of result.actions) process.stdout.write(`  ${result.dryRun ? 'would ' : ''}${act.action}: ${act.component}/${act.path}\n`);
      if (result.conflicts.length > 0) {
        process.stderr.write(`\nCONFLICTS (${result.conflicts.length}) were NOT overwritten; resolve manually:\n`);
        for (const c of result.conflicts) process.stderr.write(`  - ${c.component}/${c.path}: ${c.reason}\n`);
      } else {
        process.stdout.write('Apply complete: no conflicts.\n');
      }
    }
    return result.exitCode;
  }
  throw new Error(`Unknown command "${command}". Run with --help for usage.`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const code = await main();
    process.exitCode = code ?? 0;
  } catch (err) {
    process.stderr.write(`ERROR: ${err.message}\n`);
    process.exitCode = 1;
  }
}
