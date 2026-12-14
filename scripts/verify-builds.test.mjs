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
