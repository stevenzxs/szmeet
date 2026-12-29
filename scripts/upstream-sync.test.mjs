import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import {
  compareSemver,
  validateRef,
  resolveSyncTarballUrls,
  normalizeCategory,
  classifyChange,
  diffTrees,
  snapshotTree,
  applyComponentTrees,
  checkUpstream,
  stageComponent,
  diffStage,
  applyStage,
  loadStage,
  saveOverride,
  saveResolution,
  extractTarball,
  moveDirectory,
  main,
} from './upstream-sync.mjs';

async function makeTree(root, files) {
  await mkdir(root, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const dest = path.join(root, rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, content);
  }
  return root;
}

function tarHeader(name, size, type = '0') {
  const header = Buffer.alloc(512, 0);
  header.write(name, 0, 100, 'utf8');
  header.write('0000644\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  header.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, '0')}\0`, 136, 12, 'ascii');
  header.write('        ', 148, 8, 'ascii');
  header.write(type, 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  let sum = 0;
  for (let i = 0; i < 512; i += 1) sum += header[i];
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return header;
}

function buildTarGz(topName, files) {
  const chunks = [];
  for (const [rel, content] of Object.entries(files)) {
    const body = Buffer.from(content, 'utf8');
    chunks.push(tarHeader(`${topName}/${rel}`, body.length));
    chunks.push(body);
    const pad = (512 - (body.length % 512)) % 512;
    if (pad) chunks.push(Buffer.alloc(pad, 0));
  }
  chunks.push(Buffer.alloc(1024, 0));
  return gzipSync(Buffer.concat(chunks));
}

function buildRawTarGz(entries) {
  const chunks = [];
  for (const entry of entries) {
    const body = Buffer.from(entry.content || '', 'utf8');
    chunks.push(tarHeader(entry.name, body.length, entry.type || '0'));
    if (body.length > 0) {
      chunks.push(body);
      const pad = (512 - (body.length % 512)) % 512;
      if (pad) chunks.push(Buffer.alloc(pad, 0));
    }
  }
  chunks.push(Buffer.alloc(1024, 0));
  return gzipSync(Buffer.concat(chunks));
}

function fakeTarFetch(tarByRef, log = []) {
  return async (url) => {
    log.push(url);
    for (const [ref, buf] of Object.entries(tarByRef)) {
      if (url.includes(`/tar.gz/${ref}`) || url.includes(`/tarball/${ref}`) || url.includes(`/${ref}.tar.gz`)) {
        return { ok: true, status: 200, arrayBuffer: async () => buf };
      }
    }
    return { ok: false, status: 404 };
  };
}

test('semver comparison (including prerelease) and category normalization are deterministic', () => {
  assert.equal(compareSemver('v2.5.8', 'v2.5.7'), 1);
  assert.equal(compareSemver('v2.5.6', 'v2.5.7'), -1);
  assert.equal(compareSemver('2.5.7', 'v2.5.7'), 0);
  assert.equal(compareSemver('v2.6.1-rc.1', 'v2.6.1'), -1);
  assert.equal(compareSemver('v2.6.1', 'v2.6.1-rc.1'), 1);
  assert.equal(compareSemver('v2.6.1-rc.2', 'v2.6.1-rc.1'), 1);
  assert.equal(compareSemver('v2.6.1-rc.10', 'v2.6.1-rc.2'), 1);
  assert.equal(compareSemver('v2.6.1-alpha', 'v2.6.1-alpha.1'), -1);
  assert.equal(compareSemver('latest', 'v2.5.7'), null);
  assert.equal(normalizeCategory('安全修复'), 'security');
  assert.equal(normalizeCategory('协议依赖'), 'protocol-deps');
  assert.equal(normalizeCategory('unknown'), null);
});

test('tarball URLs default to official GitHub endpoints and proxy is explicit opt-in', () => {
  const direct = resolveSyncTarballUrls('mynaparrot/plugNmeet-server', 'v2.6.1', '');
  assert.deepEqual(direct, [
    'https://codeload.github.com/mynaparrot/plugNmeet-server/tar.gz/v2.6.1',
    'https://api.github.com/repos/mynaparrot/plugNmeet-server/tarball/v2.6.1',
  ]);
  assert.ok(direct.every((url) => !url.includes('ghproxy')));
  const proxied = resolveSyncTarballUrls('mynaparrot/plugNmeet-server', 'v2.6.1', 'https://proxy.example/');
  assert.equal(proxied[0], 'https://proxy.example/https://github.com/mynaparrot/plugNmeet-server/archive/v2.6.1.tar.gz');
  assert.equal(proxied.length, 3);
  assert.throws(() => resolveSyncTarballUrls('mynaparrot/plugNmeet-server', 'v2.6.1', 'ftp://proxy.example'), /非法代理地址/);
});

test('validateRef accepts only vX.Y.Z[-pre] tags or 40-char commit SHAs', () => {
  assert.equal(validateRef('v2.6.1'), 'v2.6.1');
  assert.equal(validateRef('v2.6.1-rc.1'), 'v2.6.1-rc.1');
  const sha = 'a'.repeat(40);
  assert.equal(validateRef(sha), sha);
  for (const bad of ['main', 'v2.6', 'v2.6.1/', '../v2.6.1', 'V2.6.1', 'a'.repeat(39), 'A'.repeat(40), 'v2.6.1 --x']) {
    assert.throws(() => validateRef(bad), /非法 --ref/, `should reject ${bad}`);
  }
});

test('classifyChange applies explainable heuristics per category', () => {
  assert.equal(classifyChange({ path: 'pkg/controllers/auth.go', baseText: 'a', theirsText: 'b' }).category, 'security');
  assert.equal(classifyChange({ path: 'pkg/foo/bar.go', baseText: 'a', theirsText: 'b // CVE-2026-1234 fix\n' }).category, 'security');
  assert.equal(classifyChange({ path: 'go.mod', baseText: 'module x\n', theirsText: 'module x\nrequire y v1.0.0\n' }).category, 'protocol-deps');
  assert.equal(classifyChange({ path: 'proto/room.proto', baseText: 'a', theirsText: 'b' }).category, 'protocol-deps');
  // Structural dependency manifests must win over content security keywords.
  assert.equal(classifyChange({
    path: 'package.json',
    baseText: '{"version":"1.0.0"}\n',
    theirsText: '{"version":"1.0.1","description":"security update"}\n',
  }).category, 'protocol-deps');
  assert.equal(classifyChange({
    path: 'pnpm-lock.yaml',
    baseText: 'a\n',
    theirsText: 'a\nsecurity: 1\n',
  }).category, 'protocol-deps');
  const refactor = classifyChange({
    path: 'pkg/util/helper.go',
    baseText: 'line1\nline2\nline3\nline4\nline5\nline6\nline7\nline8\nline9\nline10\n',
    theirsText: 'line1\nline2\nline3\nline4\nline5\nline6\nline7\nline8\nline9\nline10-renamed\n',
  });
  assert.equal(refactor.category, 'refactor');
  assert.match(refactor.reasons.join(' '), /similarity/);
  const feature = classifyChange({ path: 'pkg/new_feature.go', baseText: null, theirsText: 'package x\nfunc New() {}\n' });
  assert.equal(feature.category, 'feature');
});

test('diffTrees reports three-way statuses, conflicts and overrides', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'upstream-sync-diff-'));
  try {
    const baseDir = await makeTree(path.join(tmp, 'base'), {
      'keep.txt': 'same\n',
      'local-only.txt': 'base\n',
      'theirs-only.txt': 'base\n',
      'conflict.txt': 'base\n',
      'same-change.txt': 'base\n',
      'theirs-deleted.txt': 'base\n',
    });
    const localDir = await makeTree(path.join(tmp, 'local'), {
      'keep.txt': 'same\n',
      'local-only.txt': 'local custom\n',
      'theirs-only.txt': 'base\n',
      'conflict.txt': 'local change\n',
      'same-change.txt': 'both same\n',
      'theirs-deleted.txt': 'base\n',
    });
    const theirsDir = await makeTree(path.join(tmp, 'theirs'), {
      'keep.txt': 'same\n',
      'local-only.txt': 'base\n',
      'theirs-only.txt': 'upstream change\n',
      'conflict.txt': 'upstream change\n',
      'same-change.txt': 'both same\n',
    });
    const result = await diffTrees({ component: 'plugnmeet-server', baseDir, localDir, theirsDir });
    const byPath = Object.fromEntries(result.entries.map((e) => [e.path, e]));
    assert.equal(byPath['keep.txt'].status, 'unchanged');
    assert.equal(byPath['local-only.txt'].status, 'local-only');
    assert.equal(byPath['theirs-only.txt'].status, 'theirs-only');
    assert.equal(byPath['theirs-only.txt'].category, 'feature');
    assert.equal(byPath['conflict.txt'].status, 'conflict');
    assert.equal(byPath['same-change.txt'].status, 'same-change');
    assert.equal(byPath['theirs-deleted.txt'].status, 'theirs-deleted');
    assert.deepEqual(result.conflicts, ['conflict.txt']);
    assert.equal(result.summary.changed, 5);
    const overridden = await diffTrees({
      component: 'plugnmeet-server', baseDir, localDir, theirsDir,
      overrides: { 'plugnmeet-server:theirs-only.txt': 'security' },
    });
    const e = overridden.entries.find((x) => x.path === 'theirs-only.txt');
    assert.equal(e.category, 'security');
    assert.equal(e.categorySource, 'override');
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('applyComponentTrees updates unmodified files, keeps local changes and leaves conflicts untouched', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'upstream-sync-apply-'));
  try {
    const baseDir = await makeTree(path.join(tmp, 'base'), {
      'local-only.txt': 'base\n',
      'theirs-only.txt': 'base\n',
      'conflict.txt': 'base\n',
      'theirs-deleted.txt': 'base\n',
    });
    const localDir = await makeTree(path.join(tmp, 'local'), {
      'local-only.txt': 'local custom\n',
      'theirs-only.txt': 'base\n',
      'conflict.txt': 'local change\n',
      'theirs-deleted.txt': 'base\n',
    });
    const theirsDir = await makeTree(path.join(tmp, 'theirs'), {
      'local-only.txt': 'base\n',
      'theirs-only.txt': 'upstream change\n',
      'conflict.txt': 'upstream change\n',
    });
    const dry = await applyComponentTrees({ component: 'c', baseDir, localDir, theirsDir, dryRun: true });
    assert.equal(await readFile(path.join(localDir, 'theirs-only.txt'), 'utf8'), 'base\n');
    assert.equal(dry.conflicts.length, 1);
    assert.equal(dry.exitCode, 2);

    const result = await applyComponentTrees({ component: 'c', baseDir, localDir, theirsDir });
    assert.equal(result.exitCode, 2);
    assert.deepEqual(result.conflicts.map((c) => c.path), ['conflict.txt']);
    assert.equal(await readFile(path.join(localDir, 'theirs-only.txt'), 'utf8'), 'upstream change\n');
    assert.equal(await readFile(path.join(localDir, 'local-only.txt'), 'utf8'), 'local custom\n');
    assert.equal(await readFile(path.join(localDir, 'conflict.txt'), 'utf8'), 'local change\n');
    assert.equal(existsSync(path.join(localDir, 'theirs-deleted.txt')), false);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('checkUpstream uses release tags, falls back to tags API and reports clear errors', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'upstream-sync-check-'));
  try {
    const lock = {
      version: 1,
      components: [
        { name: 'plugnmeet-server', repo: 'mynaparrot/plugNmeet-server', tag: 'v2.5.7', commit: 'a'.repeat(40), path: 'upstream/plugnmeet-server' },
        { name: 'plugnmeet-client', repo: 'mynaparrot/plugNmeet-client', tag: 'v2.5.6', commit: 'b'.repeat(40), path: 'upstream/plugnmeet-client' },
      ],
    };
    await mkdir(path.join(tmp, 'contracts'), { recursive: true });
    await writeFile(path.join(tmp, 'contracts/upstream.lock.json'), JSON.stringify(lock));
    const fetchImpl = async (url) => {
      if (url.includes('plugNmeet-server/releases/latest')) {
        return { ok: true, status: 200, json: async () => ({ tag_name: 'v2.6.0' }) };
      }
      if (url.includes('plugNmeet-server/tags')) {
        return { ok: true, status: 200, json: async () => [] };
      }
      if (url.includes('plugNmeet-client/releases/latest')) {
        return { ok: false, status: 404, json: async () => ({}) };
      }
      if (url.includes('plugNmeet-client/tags')) {
        return { ok: true, status: 200, json: async () => [{ name: 'v2.5.6' }, { name: 'v2.7.1' }, { name: 'v2.5.9' }] };
      }
      throw new Error(`unexpected url ${url}`);
    };
    const results = await checkUpstream({ rootDir: tmp, fetchImpl, token: '' });
    assert.equal(results[0].latestTag, 'v2.6.0');
    assert.equal(results[0].updateAvailable, true);
    assert.equal(results[0].source, 'release');
    assert.equal(results[1].latestTag, 'v2.7.1');
    assert.equal(results[1].source, 'tags');
    await assert.rejects(
      checkUpstream({ rootDir: tmp, fetchImpl: async () => { throw new Error('ENOTFOUND api.github.com'); }, token: '' }),
      /无法访问 GitHub API/,
    );
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('stageComponent, diffStage and applyStage work end to end without touching upstream during stage', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'upstream-sync-stage-'));
  try {
    const root = path.join(tmp, 'repo');
    const lock = {
      version: 1,
      components: [
        { name: 'plugnmeet-recorder', repo: 'mynaparrot/plugNmeet-recorder', tag: 'v2.3.2', commit: '1'.repeat(40), path: 'upstream/plugnmeet-recorder', markerFile: 'go.mod' },
      ],
    };
    await makeTree(root, {
      'contracts/upstream.lock.json': JSON.stringify(lock),
      'upstream/plugnmeet-recorder/unchanged.txt': 'base\n',
      'upstream/plugnmeet-recorder/local-only.txt': 'local custom\n',
      'upstream/plugnmeet-recorder/conflict.txt': 'local change\n',
    });
    const baseTar = buildTarGz('repo-base', {
      'unchanged.txt': 'base\n',
      'local-only.txt': 'base\n',
      'conflict.txt': 'base\n',
    });
    const theirsTar = buildTarGz('repo-theirs', {
      'unchanged.txt': 'upstream change\n',
      'local-only.txt': 'base\n',
      'conflict.txt': 'upstream change\n',
      'new-feature.txt': 'brand new\n',
    });
    const fetchImpl = fakeTarFetch({ ['1'.repeat(40)]: baseTar, 'v2.4.0': theirsTar });
    const stageDir = path.join(tmp, 'stage');
    const manifest = await stageComponent({ rootDir: root, name: 'recorder', ref: 'v2.4.0', outDir: stageDir, fetchImpl, proxy: '' });
    assert.equal(manifest.components[0].name, 'plugnmeet-recorder');
    assert.equal(await readFile(path.join(root, 'upstream/plugnmeet-recorder/unchanged.txt'), 'utf8'), 'base\n');
    assert.equal(existsSync(path.join(stageDir, 'components/plugnmeet-recorder/base/unchanged.txt')), true);
    assert.equal(existsSync(path.join(stageDir, 'components/plugnmeet-recorder/theirs/new-feature.txt')), true);

    const diff = await diffStage({ stageDir, rootDir: root });
    const result = diff.results[0];
    assert.deepEqual(result.conflicts, ['conflict.txt']);
    const byPath = Object.fromEntries(result.entries.map((e) => [e.path, e]));
    assert.equal(byPath['new-feature.txt'].status, 'theirs-only');
    assert.equal(byPath['local-only.txt'].status, 'local-only');
    await saveOverride(stageDir, 'plugnmeet-recorder:new-feature.txt', 'security');
    const diff2 = await diffStage({ stageDir, rootDir: root });
    assert.equal(diff2.results[0].entries.find((e) => e.path === 'new-feature.txt').category, 'security');

    const applied = await applyStage({ stageDir, rootDir: root, checkGit: false });
    assert.equal(applied.exitCode, 2);
    assert.equal(await readFile(path.join(root, 'upstream/plugnmeet-recorder/unchanged.txt'), 'utf8'), 'upstream change\n');
    assert.equal(await readFile(path.join(root, 'upstream/plugnmeet-recorder/new-feature.txt'), 'utf8'), 'brand new\n');
    assert.equal(await readFile(path.join(root, 'upstream/plugnmeet-recorder/local-only.txt'), 'utf8'), 'local custom\n');
    assert.equal(await readFile(path.join(root, 'upstream/plugnmeet-recorder/conflict.txt'), 'utf8'), 'local change\n');
    const report = JSON.parse(await readFile(path.join(stageDir, 'apply-report.json'), 'utf8'));
    assert.equal(report.conflictCount, 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('snapshotTree and diffTrees ignore node_modules, dist and .vite', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'upstream-sync-ignore-'));
  try {
    const baseDir = await makeTree(path.join(tmp, 'base'), {
      'keep.txt': 'base\n',
      'node_modules/pkg/index.js': 'base\n',
    });
    const localDir = await makeTree(path.join(tmp, 'local'), {
      'keep.txt': 'local\n',
      'node_modules/pkg/index.js': 'local\n',
      'node_modules/pkg/extra.js': 'x\n',
      'dist/bundle.js': 'x\n',
      '.vite/deps.js': 'x\n',
    });
    const theirsDir = await makeTree(path.join(tmp, 'theirs'), {
      'keep.txt': 'theirs\n',
      'node_modules/pkg/index.js': 'theirs\n',
      'dist/bundle.js': 'theirs\n',
      '.vite/deps.js': 'theirs\n',
    });
    const result = await diffTrees({ component: 'c', baseDir, localDir, theirsDir });
    assert.deepEqual(result.entries.map((e) => e.path), ['keep.txt']);
    assert.equal(result.summary.totalFiles, 1);
    assert.equal(result.entries[0].status, 'conflict');

    const repo = await makeTree(path.join(tmp, 'repo'), {
      '.gitignore': 'ignored-dir/\n',
      'tracked.txt': 'ok\n',
      'ignored-dir/secret.txt': 'nope\n',
    });
    execFileSync('git', ['init', '-q'], { cwd: repo });
    const snap = await snapshotTree(repo);
    assert.equal(snap.has('tracked.txt'), true);
    assert.equal(snap.has('ignored-dir/secret.txt'), false);
    assert.equal([...snap.keys()].some((p) => p.startsWith('.git/')), false);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('extractTarball rejects unsafe tar members and handles cross-device move fallback', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'upstream-sync-tar-'));
  try {
    const unsafe = buildRawTarGz([{ name: '../escape.txt', content: 'x' }]);
    await assert.rejects(extractTarball(unsafe, path.join(tmp, 'dest-unsafe')), /不安全|成员路径/);
    assert.equal(existsSync(path.join(tmp, 'escape.txt')), false);
    assert.equal(existsSync(path.join(tmp, 'dest-unsafe')), false);

    const src = await makeTree(path.join(tmp, 'move-src', 'top'), { 'a.txt': 'moved\n' });
    const dest = path.join(tmp, 'move-dest');
    const renameImpl = async () => {
      const err = new Error('EXDEV: cross-device link not permitted');
      err.code = 'EXDEV';
      throw err;
    };
    await moveDirectory(src, dest, { renameImpl });
    assert.equal(await readFile(path.join(dest, 'a.txt'), 'utf8'), 'moved\n');

    const safeTar = buildTarGz('repo-safe', { 'ok.txt': 'safe\n' });
    const destSafe = path.join(tmp, 'other-parent', 'extracted');
    await extractTarball(safeTar, destSafe);
    assert.equal(await readFile(path.join(destSafe, 'ok.txt'), 'utf8'), 'safe\n');
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('stage rejects invalid refs and repository-local out dirs before fetching', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'upstream-sync-guard-'));
  try {
    const root = path.join(tmp, 'repo');
    const lock = {
      version: 1,
      components: [{ name: 'plugnmeet-recorder', repo: 'mynaparrot/plugNmeet-recorder', tag: 'v2.3.2', commit: '1'.repeat(40), path: 'upstream/plugnmeet-recorder' }],
    };
    await makeTree(root, { 'contracts/upstream.lock.json': JSON.stringify(lock) });
    let fetched = 0;
    const fetchImpl = async () => { fetched += 1; return { ok: false, status: 500 }; };
    await assert.rejects(
      stageComponent({ rootDir: root, name: 'recorder', ref: 'main', outDir: path.join(tmp, 'stage'), fetchImpl }),
      /非法 --ref/,
    );
    await assert.rejects(
      stageComponent({ rootDir: root, name: 'recorder', ref: 'v2.4.0', outDir: path.join(root, 'stage'), fetchImpl }),
      /不得位于仓库内/,
    );
    assert.equal(fetched, 0);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('stage manifest path escapes and apply targets inside repository are rejected', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'upstream-sync-escape-'));
  try {
    const root = await makeTree(path.join(tmp, 'repo'), {
      'upstream/plugnmeet-recorder/a.txt': 'local\n',
    });
    const stageDir = path.join(tmp, 'stage');
    await makeTree(stageDir, {
      'components/c/base/a.txt': 'base\n',
      'components/c/theirs/a.txt': 'theirs\n',
    });
    const badManifest = {
      version: 1,
      components: [{
        name: 'c', path: 'upstream/plugnmeet-recorder', baseDir: '../outside', theirsDir: 'components/c/theirs',
      }],
    };
    await writeFile(path.join(stageDir, 'manifest.json'), JSON.stringify(badManifest));
    await assert.rejects(loadStage(stageDir), /路径逃逸/);
    await assert.rejects(diffStage({ stageDir, rootDir: root }), /路径逃逸/);
    await assert.rejects(applyStage({ stageDir, rootDir: root, checkGit: false }), /路径逃逸/);

    const badLocalManifest = {
      version: 1,
      components: [{
        name: 'c', path: '../outside', baseDir: 'components/c/base', theirsDir: 'components/c/theirs',
      }],
    };
    await writeFile(path.join(stageDir, 'manifest.json'), JSON.stringify(badLocalManifest));
    await assert.rejects(loadStage(stageDir), /upstream\//);

    const goodManifest = {
      version: 1,
      components: [{
        name: 'plugnmeet-recorder', path: 'upstream/plugnmeet-recorder', baseDir: 'components/c/base', theirsDir: 'components/c/theirs',
      }],
    };
    await writeFile(path.join(stageDir, 'manifest.json'), JSON.stringify(goodManifest));
    const insideStage = path.join(root, 'stage-inside');
    await makeTree(insideStage, {
      'manifest.json': JSON.stringify(goodManifest),
      'components/c/base/a.txt': 'base\n',
      'components/c/theirs/a.txt': 'theirs\n',
    });
    await assert.rejects(applyStage({ stageDir: insideStage, rootDir: root, checkGit: false }), /必须位于仓库之外/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('applyStage blocks dirty target directories unless --allow-dirty semantics are requested', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'upstream-sync-dirty-'));
  try {
    const root = path.join(tmp, 'repo');
    await makeTree(root, {
      'contracts/upstream.lock.json': JSON.stringify({
        version: 1,
        components: [{ name: 'plugnmeet-recorder', repo: 'mynaparrot/plugNmeet-recorder', tag: 'v2.3.2', commit: '1'.repeat(40), path: 'upstream/plugnmeet-recorder' }],
      }),
      'upstream/plugnmeet-recorder/a.txt': 'base\n',
    });
    const git = (args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
    git(['init', '-q']);
    git(['config', 'user.email', 'test@example.com']);
    git(['config', 'user.name', 'Test']);
    git(['add', '.']);
    git(['commit', '-q', '-m', 'init']);
    await writeFile(path.join(root, 'upstream/plugnmeet-recorder/a.txt'), 'local dirty\n');

    const stageDir = path.join(tmp, 'stage');
    await makeTree(stageDir, {
      'components/c/base/a.txt': 'base\n',
      'components/c/theirs/a.txt': 'theirs\n',
      'components/c/theirs/new.txt': 'new\n',
      'manifest.json': JSON.stringify({
        version: 1,
        components: [{ name: 'plugnmeet-recorder', path: 'upstream/plugnmeet-recorder', baseDir: 'components/c/base', theirsDir: 'components/c/theirs' }],
      }),
    });
    await assert.rejects(applyStage({ stageDir, rootDir: root }), /未提交改动/);
    const allowed = await applyStage({ stageDir, rootDir: root, allowDirty: true });
    assert.equal(allowed.conflictCount, 1);
    assert.equal(await readFile(path.join(root, 'upstream/plugnmeet-recorder/a.txt'), 'utf8'), 'local dirty\n');
    assert.equal(await readFile(path.join(root, 'upstream/plugnmeet-recorder/new.txt'), 'utf8'), 'new\n');
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('conflict resolutions clear subsequent diff conflicts and apply keeps resolved local files', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'upstream-sync-resolve-'));
  try {
    const root = await makeTree(path.join(tmp, 'repo'), {
      'upstream/plugnmeet-recorder/conflict.txt': 'resolved local\n',
      'upstream/plugnmeet-recorder/unchanged.txt': 'base\n',
    });
    const stageDir = path.join(tmp, 'stage');
    await makeTree(stageDir, {
      'components/c/base/conflict.txt': 'base\n',
      'components/c/base/unchanged.txt': 'base\n',
      'components/c/theirs/conflict.txt': 'theirs\n',
      'components/c/theirs/unchanged.txt': 'theirs\n',
      'manifest.json': JSON.stringify({
        version: 1,
        components: [{ name: 'plugnmeet-recorder', path: 'upstream/plugnmeet-recorder', baseDir: 'components/c/base', theirsDir: 'components/c/theirs' }],
      }),
    });
    const before = await diffStage({ stageDir, rootDir: root });
    assert.deepEqual(before.results[0].conflicts, ['conflict.txt']);
    assert.equal(before.results[0].summary.resolvedConflicts, 0);
    await saveResolution(stageDir, 'plugnmeet-recorder:conflict.txt', 'manual merge keeps local redaction');
    const after = await diffStage({ stageDir, rootDir: root });
    assert.deepEqual(after.results[0].conflicts, []);
    assert.deepEqual(after.results[0].resolvedConflicts, ['conflict.txt']);
    assert.equal(after.results[0].summary.resolvedConflicts, 1);
    const entry = after.results[0].entries.find((e) => e.path === 'conflict.txt');
    assert.equal(entry.resolved, true);
    assert.match(entry.resolution, /manual merge/);

    const applied = await applyStage({ stageDir, rootDir: root, checkGit: false });
    assert.equal(applied.exitCode, 0);
    assert.equal(applied.conflicts.length, 0);
    assert.ok(applied.actions.some((a) => a.action === 'keep-local-resolved' && a.path === 'conflict.txt'));
    assert.equal(await readFile(path.join(root, 'upstream/plugnmeet-recorder/conflict.txt'), 'utf8'), 'resolved local\n');
    assert.equal(await readFile(path.join(root, 'upstream/plugnmeet-recorder/unchanged.txt'), 'utf8'), 'theirs\n');
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('apply CLI non-JSON dry-run does not crash and --dry-run --json keeps stdout pure JSON', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'upstream-sync-cli-'));
  const originalWrite = process.stdout.write;
  const originalErr = process.stderr.write;
  try {
    const root = await makeTree(path.join(tmp, 'repo'), {
      'upstream/plugnmeet-recorder/a.txt': 'base\n',
      'upstream/plugnmeet-recorder/b.txt': 'base\n',
    });
    const stageDir = path.join(tmp, 'stage');
    await makeTree(stageDir, {
      'components/c/base/a.txt': 'base\n',
      'components/c/base/b.txt': 'base\n',
      'components/c/theirs/a.txt': 'theirs\n',
      'components/c/theirs/b.txt': 'theirs\n',
      'manifest.json': JSON.stringify({
        version: 1,
        components: [{ name: 'plugnmeet-recorder', path: 'upstream/plugnmeet-recorder', baseDir: 'components/c/base', theirsDir: 'components/c/theirs' }],
      }),
    });
    let out = '';
    process.stdout.write = (chunk) => { out += String(chunk); return true; };
    process.stderr.write = () => true;
    const dryCode = await main(['apply', '--stage', stageDir, '--root', root, '--dry-run']);
    assert.equal(dryCode, 0);
    assert.match(out, /would overwrite: plugnmeet-recorder\/a\.txt/);

    out = '';
    const jsonCode = await main(['apply', '--stage', stageDir, '--root', root, '--dry-run', '--json']);
    assert.equal(jsonCode, 0);
    const parsed = JSON.parse(out);
    assert.equal(parsed.dryRun, true);
    assert.equal(parsed.actions.length, 2);
    assert.equal(await readFile(path.join(root, 'upstream/plugnmeet-recorder/a.txt'), 'utf8'), 'base\n');

    // Repeated --classify flags must all be persisted (not just the last one).
    out = '';
    await main(['diff', '--stage', stageDir, '--root', root, '--classify', 'plugnmeet-recorder:a.txt=security', '--classify', 'plugnmeet-recorder:b.txt=refactor']);
    const overrides = JSON.parse(await readFile(path.join(stageDir, 'overrides.json'), 'utf8'));
    assert.equal(overrides['plugnmeet-recorder:a.txt'], 'security');
    assert.equal(overrides['plugnmeet-recorder:b.txt'], 'refactor');
  } finally {
    process.stdout.write = originalWrite;
    process.stderr.write = originalErr;
    await rm(tmp, { recursive: true, force: true });
  }
});

test('check --fail-on-update exits with code 3 when a newer release is available', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'upstream-sync-failupdate-'));
  const originalFetch = globalThis.fetch;
  const originalWrite = process.stdout.write;
  try {
    await makeTree(tmp, {
      'contracts/upstream.lock.json': JSON.stringify({
        version: 1,
        components: [{ name: 'plugnmeet-recorder', repo: 'mynaparrot/plugNmeet-recorder', tag: 'v2.3.2', commit: '1'.repeat(40), path: 'upstream/plugnmeet-recorder' }],
      }),
    });
    globalThis.fetch = async (url) => {
      if (String(url).includes('/releases/latest')) {
        return { ok: true, status: 200, json: async () => ({ tag_name: 'v2.4.0' }) };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };
    process.stdout.write = () => true;
    assert.equal(await main(['check', '--fail-on-update', '--root', tmp]), 3);
    assert.equal(await main(['check', '--root', tmp]), 0);
  } finally {
    globalThis.fetch = originalFetch;
    process.stdout.write = originalWrite;
    await rm(tmp, { recursive: true, force: true });
  }
});
