import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const toDockerPath = (p) => p.replace(/\\/g, '/');

export async function buildPlan() {
  const serverDir = toDockerPath(path.join(rootDir, 'upstream/plugnmeet-server'));
  const recorderDir = toDockerPath(path.join(rootDir, 'upstream/plugnmeet-recorder'));
  const clientDir = path.join(rootDir, 'upstream/plugnmeet-client');
  const clientPkg = JSON.parse(await readFile(path.join(clientDir, 'package.json'), 'utf8'));
  const clientSteps = ['corepack pnpm install --frozen-lockfile'];
  if (clientPkg.scripts?.test) clientSteps.push('corepack pnpm run test');
  if (clientPkg.scripts?.build) clientSteps.push('corepack pnpm run build');

  return [
    {
      name: 'server-go-test-build',
      command: `docker run --rm -e SPEECHSDK_ROOT=/opt/speechsdk -e LD_LIBRARY_PATH=/opt/speechsdk/lib/x64 -e CGO_CFLAGS="-I/opt/speechsdk/include/c_api" -e CGO_LDFLAGS="-L/opt/speechsdk/lib/x64 -lMicrosoft.CognitiveServices.Speech.core" -v plugnmeet-go-mod-cache:/go/pkg/mod -v plugnmeet-go-build-cache:/root/.cache/go-build -v ${serverDir}:/src -w /src mynaparrot/plugnmeet-server:base@sha256:0ba248499ebf4c1a8eb2a531d9529af2ff2346b09bc6cab643d16ead9d3fb3cf sh -c "go test ./... && go build ./..."`,
      file: 'docker',
      args: [
        'run', '--rm',
        '-e', 'SPEECHSDK_ROOT=/opt/speechsdk',
        '-e', 'LD_LIBRARY_PATH=/opt/speechsdk/lib/x64',
        '-e', 'CGO_CFLAGS=-I/opt/speechsdk/include/c_api',
        '-e', 'CGO_LDFLAGS=-L/opt/speechsdk/lib/x64 -lMicrosoft.CognitiveServices.Speech.core',
        '-v', 'plugnmeet-go-mod-cache:/go/pkg/mod',
        '-v', 'plugnmeet-go-build-cache:/root/.cache/go-build',
        '-v', `${serverDir}:/src`, '-w', '/src',
        'mynaparrot/plugnmeet-server:base@sha256:0ba248499ebf4c1a8eb2a531d9529af2ff2346b09bc6cab643d16ead9d3fb3cf',
        'sh', '-c', 'go test ./... && go build ./...',
      ],
      cwd: rootDir,
    },
    {
      name: 'recorder-go-test',
      command: `docker run --rm -v plugnmeet-go-mod-cache:/go/pkg/mod -v plugnmeet-go-build-cache:/root/.cache/go-build -v ${recorderDir}:/src -w /src golang:1.27 go test ./...`,
      file: 'docker',
      args: ['run', '--rm', '-v', 'plugnmeet-go-mod-cache:/go/pkg/mod', '-v', 'plugnmeet-go-build-cache:/root/.cache/go-build', '-v', `${recorderDir}:/src`, '-w', '/src', 'golang:1.27', 'go', 'test', './...'],
      cwd: rootDir,
    },
    {
      name: 'client-install-test-build',
      command: clientSteps.join(' && '),
      steps: clientSteps.map((s) => process.platform === 'win32'
        ? { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', s], cwd: clientDir }
        : { file: 'sh', args: ['-c', s], cwd: clientDir }),
    },
  ];
}

export async function runBuildChecks({ dryRun = false, writeReport = false } = {}) {
  const plan = await buildPlan();
  const results = [];
  for (const item of plan) {
    const started = Date.now();
    if (dryRun) {
      results.push({ name: item.name, command: item.command, ok: true, logTail: 'dry-run', durationMs: 0 });
      continue;
    }
    console.log(`Running ${item.name}...`);
    const logs = [];
    let ok = true;
    const steps = item.steps || [{ file: item.file, args: item.args, cwd: item.cwd }];
    for (const step of steps) {
      try {
        const { stdout, stderr } = await execFileAsync(step.file, step.args, {
          cwd: step.cwd,
          shell: step.shell || false,
          env: { ...process.env, HUSKY: '0', CI: 'true' },
          maxBuffer: 32 * 1024 * 1024,
        });
        logs.push(`$ ${step.file} ${step.args.join(' ')}\n${stdout}\n${stderr}`.trim());
      } catch (err) {
        ok = false;
        logs.push(`$ ${step.file} ${step.args.join(' ')}\n${err.stdout || ''}\n${err.stderr || err.message}`.trim());
        break;
      }
    }
    const combined = logs.join('\n');
    const logTail = combined.split(/\r?\n/).filter(Boolean).slice(-12).join('\n');
    results.push({ name: item.name, command: item.command, ok, logTail, durationMs: Date.now() - started });
    console.log(`${item.name}: ${ok ? 'PASS' : 'FAIL'} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  }

  if (writeReport && !dryRun) {
    const lines = [
      '# P0 上游构建与测试核验报告',
      '',
      `日期：${new Date().toISOString().slice(0, 10)}`,
      '',
      '| 检查项 | 结果 | 耗时 | 命令 |',
      '| --- | --- | --- | --- |',
      ...results.map((r) => `| ${r.name} | ${r.ok ? 'PASS' : 'FAIL'} | ${(r.durationMs / 1000).toFixed(1)}s | \`${r.command}\` |`),
      '',
      '## 输出尾部',
      '',
      ...results.flatMap((r) => [`### ${r.name}`, '', '```text', r.logTail, '```', '']),
    ];
    const reportPath = path.join(rootDir, 'docs/operations/p0-build-report.md');
    await mkdir(path.dirname(reportPath), { recursive: true });
    await writeFile(reportPath, lines.join('\n'));
  }
  return results;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const dryRun = process.argv.includes('--dry-run');
  const writeReport = process.argv.includes('--write-report');
  if (dryRun) {
    const results = await runBuildChecks({ dryRun });
    for (const r of results) console.log(`${r.name}: ${r.command}`);
  } else {
    const results = await runBuildChecks({ writeReport });
    if (results.some((r) => !r.ok)) process.exit(1);
  }
}
