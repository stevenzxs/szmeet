import { open, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

export function parseSemver(value) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)) {
    throw new Error(`Invalid semantic version: ${value}`);
  }
  const parts = value.split('.');
  if (parts.some((part) => !Number.isSafeInteger(Number(part)))) throw new Error(`SemVer component exceeds safe integer range: ${value}`);
  const [major, minor, patch] = parts.map(Number);
  return { major, minor, patch };
}

function formatSemver({ major, minor, patch }) {
  return `${major}.${minor}.${patch}`;
}

export function allocateVersion(ledger, runId, commitSha = null) {
  if (!runId || typeof runId !== 'string') throw new Error('runId is required');
  const existing = ledger.allocations.find((item) => item.runId === runId);
  if (existing) {
    if (commitSha && !existing.commitSha) {
      const nextLedger = {
        ...ledger,
        allocations: ledger.allocations.map((item) => item.runId === runId ? { ...item, commitSha } : item),
      };
      return { version: existing.version, ledger: nextLedger };
    }
    return { version: existing.version, ledger };
  }

  const current = parseSemver(ledger.currentVersion);
  let nextVersion = current;
  for (const { version: allocatedVersion } of ledger.allocations) {
    const parsed = parseSemver(allocatedVersion);
    if (parsed.major > nextVersion.major || (parsed.major === nextVersion.major && parsed.minor > nextVersion.minor) ||
      (parsed.major === nextVersion.major && parsed.minor === nextVersion.minor && parsed.patch > nextVersion.patch)) {
      nextVersion = parsed;
    }
  }
  if (nextVersion.patch === Number.MAX_SAFE_INTEGER) throw new Error('Patch version exhausted');
  const version = formatSemver({ ...nextVersion, patch: nextVersion.patch + 1 });
  const nextLedger = {
    currentVersion: version,
    allocations: [...ledger.allocations, { runId, version, commitSha }],
  };
  return { version, ledger: nextLedger };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ledgerPath = process.argv.find((arg) => arg.startsWith('--ledger='))?.slice(9);
  const runId = process.argv.find((arg) => arg.startsWith('--run-id='))?.slice(9);
  const outputPath = process.argv.find((arg) => arg.startsWith('--output='))?.slice(9);
  const commitSha = process.argv.find((arg) => arg.startsWith('--commit-sha='))?.slice(13) ?? null;
  const reportPath = process.argv.find((arg) => arg.startsWith('--report='))?.slice(9);
  if (!ledgerPath || !runId) throw new Error('Usage: version-ledger.mjs --ledger=PATH --run-id=ID [--output=PATH] [--commit-sha=SHA]');
  const lockPath = `${ledgerPath}.lock`;
  let lock;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      lock = await open(lockPath, 'wx');
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      await delay(500);
    }
  }
  if (!lock) throw new Error('Timed out waiting for version ledger lock');
  const heartbeat = setInterval(() => {
    const now = new Date();
    lock.utimes(now, now).catch(() => {});
  }, 30_000);
  heartbeat.unref();
  try {
    const ledger = JSON.parse(await readFile(ledgerPath, 'utf8'));
    const result = allocateVersion(ledger, runId, commitSha);
    if (JSON.stringify(result.ledger) !== JSON.stringify(ledger)) {
      await writeFile(ledgerPath, `${JSON.stringify(result.ledger, null, 2)}\n`);
    }
    if (outputPath) await writeFile(outputPath, `${JSON.stringify(result)}\n`);
    if (reportPath) await writeFile(reportPath, `${JSON.stringify(result)}\n`);
    if (!outputPath && !reportPath) process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    clearInterval(heartbeat);
    await lock.close();
    const { unlink } = await import('node:fs/promises');
    await unlink(lockPath);
  }
}
