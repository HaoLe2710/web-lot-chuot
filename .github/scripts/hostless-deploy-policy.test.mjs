import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  lastSuccessfulSha: 'a'.repeat(40),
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

test('push detection compares the last successful deploy with the full current commit', () => {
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
  assert.equal(target.reason, 'changes-since-last-successful-deploy');
});

test('a docs-only push recovers backend changes left by a cancelled earlier workflow', () => {
  const baseline = '1'.repeat(40);
  const featureSha = '2'.repeat(40);
  const docsSha = '3'.repeat(40);
  let range;
  const target = determineHostlessBackendTarget({
    eventName: 'push',
    ref: 'refs/heads/dev',
    before: featureSha,
    after: docsSha,
    lastSuccessfulSha: baseline,
    diffPaths: (from, to) => {
      range = [from, to];
      return ['backend/ecommerce/inventory/inventory-service.ts', 'docs/inventory/report.md'];
    },
  });

  assert.deepEqual(range, [baseline, docsSha]);
  assert.equal(target.deployBackend, true);
  assert.equal(target.reason, 'changes-since-last-successful-deploy');
});

test('a docs-only push after a successful backend deploy does not redeploy Hostless', () => {
  const target = determineHostlessBackendTarget({
    ...devPush,
    after: 'c'.repeat(40),
    lastSuccessfulSha: 'b'.repeat(40),
    diffPaths: () => ['docs/inventory/report.md'],
  });

  assert.equal(target.deployBackend, false);
  assert.equal(target.reason, 'no-backend-changes-since-last-successful-deploy');
});

test('an unavailable or missing deployment baseline safely selects the backend', () => {
  const unavailable = determineHostlessBackendTarget({ ...devPush, diffPaths: () => null });
  const missingBaseline = determineHostlessBackendTarget({ ...devPush, lastSuccessfulSha: '', diffPaths: () => null });

  assert.equal(unavailable.deployBackend, true);
  assert.equal(unavailable.reason, 'diff-unavailable-fallback-backend');
  assert.equal(missingBaseline.deployBackend, true);
  assert.equal(missingBaseline.reason, 'deployment-baseline-unavailable-fallback-backend');
});

test('main pushes and pull requests never select Hostless; manual selection is Dev-only', () => {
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
    manualTarget: 'backend-admin',
    diffPaths: () => ['backend/src/main.ts'],
  });
  const manualMain = determineHostlessBackendTarget({
    eventName: 'workflow_dispatch',
    ref: 'refs/heads/main',
    manualTarget: 'all',
  });

  for (const target of [mainPush, pullRequest, manualMain]) {
    assert.equal(target.deployBackend, false);
  }
  assert.equal(dispatch.deployBackend, true);
});

test('manual redeployment supports Backend + Admin and all three Dev targets', () => {
  const backendAdmin = determineHostlessBackendTarget({
    eventName: 'workflow_dispatch',
    ref: 'refs/heads/dev',
    manualTarget: 'backend-admin',
  });
  const all = determineHostlessBackendTarget({
    eventName: 'workflow_dispatch',
    ref: 'refs/heads/dev',
    manualTarget: 'all',
  });

  assert.equal(backendAdmin.deployBackend, true);
  assert.equal(all.deployBackend, true);
});

test('Admin Dev waits for exact-SHA Hostless readiness whenever Backend is selected', () => {
  const workflow = readFileSync(new URL('../workflows/ci.yml', import.meta.url), 'utf8');

  assert.match(workflow, /deploy-admin-dev:\s+needs: \[quality, deploy-backend-dev\]/);
  assert.match(workflow, /needs\.deploy-backend-dev\.outputs\.readiness == 'passed'/);
  assert.match(workflow, /needs\.deploy-backend-dev\.outputs\.commit_sha == github\.sha/);
});

test('the CI workflow cannot cancel an in-flight feature deployment on a docs-only push', () => {
  const workflow = readFileSync(new URL('../workflows/ci.yml', import.meta.url), 'utf8');

  assert.doesNotMatch(workflow, /cancel-in-progress:\s*true/);
  assert.match(workflow, /Restore last accepted Backend Dev deployment SHA/);
  assert.match(workflow, /deployment_set:/);
  assert.match(workflow, /- backend-admin\s+- all/s);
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
