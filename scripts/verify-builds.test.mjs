import test from 'node:test';
import assert from 'node:assert/strict';
import { runBuildChecks, buildPlan } from './verify-builds.mjs';

test('runBuildChecks dry-run plans containerized Go checks and frozen pnpm client build', async () => {
  const results = await runBuildChecks({ dryRun: true });
  assert.equal(results.length, 3);
  const names = results.map((r) => r.name);
  assert.deepEqual(names, ['server-go-test-build', 'recorder-go-test', 'client-install-test-build']);

  const server = results.find((r) => r.name === 'server-go-test-build');
  assert.match(server.command, /mynaparrot\/plugnmeet-server:base@sha256:[0-9a-f]{64}/);
  assert.match(server.command, /SPEECHSDK_ROOT=\/opt\/speechsdk/);
  assert.match(server.command, /go test \.\/\.\.\./);
  assert.match(server.command, /go build \.\/\.\.\./);
  assert.equal(server.ok, true);

  const recorder = results.find((r) => r.name === 'recorder-go-test');
  assert.match(recorder.command, /golang:1\.27/);

  const client = results.find((r) => r.name === 'client-install-test-build');
  assert.match(client.command, /corepack pnpm install --frozen-lockfile/);
  assert.match(client.command, /corepack pnpm run test/);
  assert.match(client.command, /corepack pnpm run build/);
});

test('buildPlan invokes cmd shims through cmd.exe /c on Windows', async () => {
  const plan = await buildPlan();
  const client = plan.find((p) => p.name === 'client-install-test-build');
  for (const step of client.steps) {
    assert.equal(step.shell, undefined);
    if (process.platform === 'win32') {
      assert.match(step.file.toLowerCase(), /cmd\.exe$/);
      assert.deepEqual(step.args.slice(0, 3), ['/d', '/s', '/c']);
    }
  }
});

test('server Dockerfile copies pnpm workspace build approvals before install', async () => {
  const { readFile } = await import('node:fs/promises');
  const dockerfile = await readFile(new URL('../deploy/docker/server.Dockerfile', import.meta.url), 'utf8');
  const workspaceCopy = dockerfile.indexOf('COPY upstream/plugnmeet-client/pnpm-workspace.yaml ./');
  const install = dockerfile.indexOf('RUN pnpm install --frozen-lockfile');

  assert.notEqual(workspaceCopy, -1, 'pnpm workspace config must be included in the client build stage');
  assert.ok(workspaceCopy < install, 'workspace config must be copied before dependency installation');

  const workspaceConfig = await readFile(new URL('../upstream/plugnmeet-client/pnpm-workspace.yaml', import.meta.url), 'utf8');
  assert.match(workspaceConfig, /^\s*esbuild:\s*true\s*$/m, 'esbuild install script must be approved for the Vite build');
  assert.match(workspaceConfig, /^\s*plugnmeet-protocol-js:\s*true\s*$/m);
});

test('server runtime entrypoint selects the Speech SDK library directory for the container architecture', async () => {
  const { readFile } = await import('node:fs/promises');
  const dockerfile = await readFile(new URL('../deploy/docker/server.Dockerfile', import.meta.url), 'utf8');
  const entrypoint = await readFile(new URL('../upstream/plugnmeet-server/docker-build/docker-entrypoint.sh', import.meta.url), 'utf8');

  assert.doesNotMatch(dockerfile, /LD_LIBRARY_PATH=\/opt\/speechsdk\/lib\/\$\{TARGETARCH\}/);
  assert.match(dockerfile, /COPY upstream\/plugnmeet-server\/docker-build\/docker-entrypoint\.sh \/usr\/local\/bin\//);
  assert.match(entrypoint, /"amd64"\) SPEECHSDK_ARCH_DIR="x64"/);
  assert.match(entrypoint, /export LD_LIBRARY_PATH="\/opt\/speechsdk\/lib\/\$\{SPEECHSDK_ARCH_DIR\}:/);
  assert.match(dockerfile, /chmod \+x \/usr\/local\/bin\/docker-entrypoint\.sh/);
});
