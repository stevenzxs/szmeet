#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const caseId = 'TC-ASR-001';
let values;
try {
  ({ values } = parseArgs({ options: { case: { type: 'string' }, 'out-dir': { type: 'string' } } }));
  if (values.case !== undefined && values.case !== caseId) throw new Error('unsupported case');
} catch {
  console.error(`用法：node docs/test/verify-bailian-asr-session.mjs [--case ${caseId}] [--out-dir 目录]`);
  process.exit(2);
}

const moduleDir = fileURLToPath(new URL('../../upstream/plugnmeet-server/', import.meta.url));
const source = fileURLToPath(new URL('./bailian-asr-session-probe_test.go', import.meta.url));
const virtualTest = path.join(moduleDir, 'pkg/insights/providers/bailian/bailian_asr_session_probe_test.go');
const outDir = path.resolve(values['out-dir'] || 'artifacts/test-reports/bailian-asr-latest');
const scratch = mkdtempSync(path.join(tmpdir(), 'bailian-asr-probe-'));

try {
  const overlay = path.join(scratch, 'overlay.json');
  writeFileSync(overlay, JSON.stringify({ Replace: { [virtualTest]: source } }));
  const result = spawnSync('go', ['test', '-count=1', '-v', '-overlay', overlay,
    './pkg/insights/providers/bailian', '-run', '^TestBailianSessionUpdateProtocolProbe$'],
  { cwd: moduleDir, encoding: 'utf8', timeout: 120000 });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}${result.error ? `${result.error.message}\n` : ''}`;
  mkdirSync(outDir, { recursive: true });
  const report = path.join(outDir, 'bailian-asr-session-probe.log');
  writeFileSync(report, output);
  process.stdout.write(output);
  const passed = result.status === 0 && /--- PASS: TestBailianSessionUpdateProtocolProbe \(/.test(output);
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${caseId}: ${report}`);
  process.exitCode = result.error ? 2 : passed ? 0 : 1;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
