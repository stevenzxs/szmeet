import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { allocateVersion, parseSemver } from './version-ledger.mjs';

test('parseSemver accepts strict three-part versions', () => {
  assert.deepEqual(parseSemver('0.3.0'), { major: 0, minor: 3, patch: 0 });
  for (const value of ['v0.3.0', '0.3', '01.2.3', '1.2.3-beta']) {
    assert.throws(() => parseSemver(value));
  }
});

test('allocateVersion increments patch and is idempotent for a run id', () => {
  const initial = { currentVersion: '0.3.0', allocations: [] };
  const first = allocateVersion(initial, 'run-1');
  assert.equal(first.version, '0.3.1');
  assert.equal(allocateVersion(first.ledger, 'run-1').version, '0.3.1');
  assert.equal(allocateVersion(first.ledger, 'run-2').version, '0.3.2');
  assert.equal(allocateVersion(first.ledger, 'run-1', 'abc').ledger.allocations[0].commitSha, 'abc');
});

test('allocateVersion persists the allocated commit sha when supplied', () => {
  const result = allocateVersion({ currentVersion: '1.2.3', allocations: [] }, 'run-3', 'abc123');
  assert.equal(result.ledger.allocations[0].commitSha, 'abc123');
});

test('allocateVersion rejects malformed ledger versions', () => {
  assert.throws(() => allocateVersion({ currentVersion: '0.3', allocations: [] }, 'run-4'));
});

test('workflow retry with an existing run allocation does not advance version again', () => {
  const ledger = { currentVersion: '0.3.1', allocations: [{ runId: 'run-5', version: '0.3.1', commitSha: null }] };
  const result = allocateVersion(ledger, 'run-5');
  assert.equal(result.version, '0.3.1');
  assert.equal(result.ledger.currentVersion, '0.3.1');
});

test('allocateVersion refuses exhausted numeric SemVer components', () => {
  assert.throws(() => allocateVersion({ currentVersion: '1.2.9007199254740992', allocations: [] }, 'run-overflow'));
});

test('CLI does not allocate a second version for the same run on retry', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'szmeet-ledger-'));
  try {
    const ledgerPath = path.join(dir, 'ledger.json');
    await writeFile(ledgerPath, JSON.stringify({ currentVersion: '0.3.0', allocations: [] }));
    for (let i = 0; i < 2; i += 1) {
      const run = spawnSync(process.execPath, ['deploy/version-ledger.mjs', `--ledger=${ledgerPath}`, '--run-id=retry-run'], { cwd: process.cwd(), encoding: 'utf8' });
      assert.equal(run.status, 0, run.stderr);
    }
    const ledger = JSON.parse(await readFile(ledgerPath, 'utf8'));
    assert.equal(ledger.currentVersion, '0.3.1');
    assert.equal(ledger.allocations.length, 1);
    const before = await readFile(ledgerPath, 'utf8');
    spawnSync(process.execPath, ['deploy/version-ledger.mjs', `--ledger=${ledgerPath}`, '--run-id=retry-run'], { cwd: process.cwd(), encoding: 'utf8' });
    assert.equal(await readFile(ledgerPath, 'utf8'), before);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('parallel CLI allocations serialize and produce unique versions', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'szmeet-ledger-parallel-'));
  try {
    const ledgerPath = path.join(dir, 'ledger.json');
    await writeFile(ledgerPath, JSON.stringify({ currentVersion: '2.0.0', allocations: [] }));
    const args = (runId) => [process.execPath, 'deploy/version-ledger.mjs', `--ledger=${ledgerPath}`, `--run-id=${runId}`];
    const run = (runId) => new Promise((resolve) => {
      const child = spawn(process.execPath, ['deploy/version-ledger.mjs', `--ledger=${ledgerPath}`, `--run-id=${runId}`], { cwd: process.cwd() });
      let stderr = '';
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      child.on('close', (status) => resolve({ status, stderr }));
    });
    const [runA, runB] = await Promise.all([run('parallel-a'), run('parallel-b')]);
    assert.equal(runA.status, 0, runA.stderr);
    assert.equal(runB.status, 0, runB.stderr);
    const ledger = JSON.parse(await readFile(ledgerPath, 'utf8'));
    assert.equal(ledger.currentVersion, '2.0.2');
    assert.deepEqual(ledger.allocations.map(({ version }) => version), ['2.0.1', '2.0.2']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('different run IDs never receive the same allocated version', () => {
  const first = allocateVersion({ currentVersion: '3.1.0', allocations: [{ runId: 'previous', version: '3.1.1', commitSha: null }] }, 'run-a');
  const second = allocateVersion(first.ledger, 'run-b');
  assert.notEqual(first.version, second.version);
  assert.equal(second.version, '3.1.3');
});

test('existing run allocation is bound to its original commit SHA', () => {
  const allocated = allocateVersion({ currentVersion: '4.0.0', allocations: [] }, 'bound-run', 'sha-first');
  const retry = allocateVersion(allocated.ledger, 'bound-run', 'sha-second');
  assert.equal(retry.version, allocated.version);
  assert.equal(retry.ledger.allocations[0].commitSha, 'sha-first');
});
