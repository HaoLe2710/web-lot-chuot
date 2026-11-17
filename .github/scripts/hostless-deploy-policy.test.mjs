import assert from 'node:assert/strict';
import test from 'node:test';
import {
  determineHostlessBackendTarget,
  hasBackendChanges,
} from './hostless-deploy-policy.mjs';

const devPush = {
  eventName: 'push',
  ref: 'refs/heads/dev',
  before: 'a'.repeat(40),
  after: 'b'.repeat(40),
};

test('backend source, migrations, Dockerfile, and backend configuration select Hostless', () => {
  for (const path of [
    'backend/src/main.ts',
    'backend/core/database/migrations/0000.sql',
    'backend/Dockerfile',
    'backend/tsconfig.json',
  ]) {
    assert.equal(hasBackendChanges([path]), true, path);
  }
});

test('shared install and Docker-context files select Hostless', () => {
  for (const path of [
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    '.npmrc',
    '.nvmrc',
    '.node-version',
    '.dockerignore',
    'pnpmfile.cjs',
  ]) {
    assert.equal(hasBackendChanges([path]), true, path);
  }
});

test('Hostless release workflow and its deployment client select a release check', () => {
  assert.equal(hasBackendChanges(['.github/workflows/ci.yml']), true);
  assert.equal(hasBackendChanges(['.github/scripts/deploy-hostless-app.mjs']), true);
  assert.equal(hasBackendChanges(['.github/scripts/hostless-deploy-policy.test.mjs']), true);
});

test('frontend-only, docs-only, and unrelated workflow paths do not select Hostless', () => {
  assert.equal(
    hasBackendChanges([
      'frontend/customer/src/app/page.tsx',
      'frontend/global/src/api/schema.d.ts',
      'docs/deployment/Netlify_Dev_CICD_Report.md',
      '.github/scripts/post-netlify-build-hook.mjs',
    ]),
    false,
  );
});

test('push detection uses the full before-to-after range for multi-commit pushes', () => {
  let range;
  const target = determineHostlessBackendTarget({
    ...devPush,
    diffPaths: (before, after) => {
      range = [before, after];
      return ['backend/src/app.ts'];
    },
  });

  assert.deepEqual(range, [devPush.before, devPush.after]);
  assert.equal(target.deployBackend, true);
  assert.equal(target.reason, 'push-diff');
});

test('an unavailable or incomplete diff safely selects the backend', () => {
  const unavailable = determineHostlessBackendTarget({ ...devPush, diffPaths: () => null });
  const missingBefore = determineHostlessBackendTarget({ ...devPush, before: '', diffPaths: () => null });

  assert.equal(unavailable.deployBackend, true);
  assert.equal(unavailable.reason, 'diff-unavailable-fallback-backend');
  assert.equal(missingBefore.deployBackend, true);
});

test('main pushes, pull requests, and dispatches never automatically select Hostless', () => {
  const mainPush = determineHostlessBackendTarget({
    ...devPush,
    ref: 'refs/heads/main',
    diffPaths: () => ['backend/src/main.ts'],
  });
  const pullRequest = determineHostlessBackendTarget({
    ...devPush,
    eventName: 'pull_request',
    diffPaths: () => ['backend/src/main.ts'],
  });
  const dispatch = determineHostlessBackendTarget({
    eventName: 'workflow_dispatch',
    ref: 'refs/heads/dev',
    diffPaths: () => ['backend/src/main.ts'],
  });

  for (const target of [mainPush, pullRequest, dispatch]) {
    assert.equal(target.deployBackend, false);
  }
});

test('failed quality cannot produce a backend deploy target', () => {
  const target = determineHostlessBackendTarget({
    ...devPush,
    qualityResult: 'failure',
    diffPaths: () => ['backend/src/main.ts'],
  });

  assert.equal(target.backend, true);
  assert.equal(target.deployBackend, false);
});
