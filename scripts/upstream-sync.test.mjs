import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  compareSemver,
  normalizeCategory,
  classifyChange,
  diffTrees,
  applyComponentTrees,
  checkUpstream,
  stageComponent,
  diffStage,
  applyStage,
  saveOverride,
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

function tarHeader(name, size) {
  const header = Buffer.alloc(512, 0);
  header.write(name, 0, 100, 'utf8');
  header.write('0000644\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  header.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, '0')}\0`, 136, 12, 'ascii');
  header.write('        ', 148, 8, 'ascii');
  header.write('0', 156, 1, 'ascii');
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

function fakeTarFetch(tarByRef, log = []) {
  return async (url) => {
    log.push(url);
    for (const [ref, buf] of Object.entries(tarByRef)) {
      if (url.includes(`/${ref}.tar.gz`) || url.includes(`/tarball/${ref}`)) {
        return { ok: true, status: 200, arrayBuffer: async () => buf };
      }
    }
    return { ok: false, status: 404 };
  };
}

test('semver comparison and category normalization are deterministic', () => {
  assert.equal(compareSemver('v2.5.8', 'v2.5.7'), 1);
  assert.equal(compareSemver('v2.5.6', 'v2.5.7'), -1);
  assert.equal(compareSemver('2.5.7', 'v2.5.7'), 0);
  assert.equal(compareSemver('latest', 'v2.5.7'), null);
  assert.equal(normalizeCategory('安全修复'), 'security');
  assert.equal(normalizeCategory('协议依赖'), 'protocol-deps');
  assert.equal(normalizeCategory('unknown'), null);
});

test('classifyChange applies explainable heuristics per category', () => {
  assert.equal(classifyChange({ path: 'pkg/controllers/auth.go', baseText: 'a', theirsText: 'b' }).category, 'security');
  assert.equal(classifyChange({ path: 'pkg/foo/bar.go', baseText: 'a', theirsText: 'b // CVE-2026-1234 fix\n' }).category, 'security');
  assert.equal(classifyChange({ path: 'go.mod', baseText: 'module x\n', theirsText: 'module x\nrequire y v1.0.0\n' }).category, 'protocol-deps');
  assert.equal(classifyChange({ path: 'proto/room.proto', baseText: 'a', theirsText: 'b' }).category, 'protocol-deps');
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
