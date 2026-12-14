import test from 'node:test';
import assert from 'node:assert/strict';
import { planDevSetup } from './setup-dev.mjs';

test('planDevSetup schedules all bootstrap steps on a clean checkout', () => {
  const steps = planDevSetup({
    hasEnv: false,
    hasClientDist: false,
    hasPlaywrightPkg: false,
    hasChromium: false,
    existingVolumes: [],
  });
  const names = steps.map((s) => s.name);
  assert.deepEqual(names, [
    'create-go-volumes',
    'create-env-file',
    'render-dev-config',
    'build-client-dist',
    'install-e2e-playwright',
  ]);
});

test('planDevSetup skips steps already satisfied', () => {
  const steps = planDevSetup({
    hasEnv: true,
    hasClientDist: true,
    hasPlaywrightPkg: true,
    hasChromium: true,
    existingVolumes: ['plugnmeet-go-mod-cache', 'plugnmeet-go-build-cache'],
  });
  assert.deepEqual(steps.map((s) => s.name), ['render-dev-config']);
});
