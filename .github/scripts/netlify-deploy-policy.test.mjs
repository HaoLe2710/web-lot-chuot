import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyChangedPaths,
  determineNetlifyTargets,
} from './netlify-deploy-policy.mjs';

const devPush = {
  eventName: 'push',
  ref: 'refs/heads/dev',
  before: 'a'.repeat(40),
  after: 'b'.repeat(40),
};

test('backend, worker, database, and documentation changes do not deploy Netlify sites', () => {
  const targets = classifyChangedPaths([
    'backend/src/main.ts',
    'backend/src/worker.ts',
    'backend/core/database/schema/tables.ts',
    'docs/backend/Bootstrap_Setup.md',
  ]);

  assert.deepEqual(targets, { customer: false, admin: false });
});

test('customer-only and admin-only paths select only their matching site', () => {
  assert.deepEqual(classifyChangedPaths(['frontend/customer/src/app/page.tsx']), {
    customer: true,
    admin: false,
  });
  assert.deepEqual(classifyChangedPaths(['frontend/admin/src/app/page.tsx']), {
    customer: false,
    admin: true,
  });
});

test('the shared frontend package and shared dependencies select both sites', () => {
  for (const path of [
    'frontend/global/src/api/schema.d.ts',
    'frontend/shared/components/button.tsx',
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    '.npmrc',
    'frontend/postcss.config.mjs',
  ]) {
    assert.deepEqual(classifyChangedPaths([path]), { customer: true, admin: true }, path);
  }
});

test('generated app-local API client changes select only the corresponding site', () => {
  assert.deepEqual(classifyChangedPaths(['frontend/customer/src/api/generated.ts']), {
    customer: true,
    admin: false,
  });
  assert.deepEqual(classifyChangedPaths(['frontend/admin/src/api/generated.ts']), {
    customer: false,
    admin: true,
  });
});

test('Playwright-only changes do not trigger site builds', () => {
  assert.deepEqual(
    classifyChangedPaths([
      'frontend/e2e/playwright.config.ts',
      'frontend/e2e/catalog.spec.ts',
    ]),
    { customer: false, admin: false },
  );
});

test('push detection compares the before and after commits across the full push range', () => {
  let receivedRange;
  const targets = determineNetlifyTargets({
    ...devPush,
    diffPaths: (before, after) => {
      receivedRange = [before, after];
      return ['frontend/customer/src/app/page.tsx', 'frontend/admin/src/app/page.tsx'];
    },
  });

  assert.deepEqual(receivedRange, [devPush.before, devPush.after]);
  assert.equal(targets.deployCustomer, true);
  assert.equal(targets.deployAdmin, true);
  assert.equal(targets.reason, 'push-diff');
});

test('an unavailable push diff falls back to both sites instead of silently skipping', () => {
  const targets = determineNetlifyTargets({
    ...devPush,
    diffPaths: () => null,
  });

  assert.equal(targets.deployCustomer, true);
  assert.equal(targets.deployAdmin, true);
  assert.equal(targets.reason, 'diff-unavailable-fallback-both');
});

test('main, pull requests, and dispatches on other branches never select Netlify deploys', () => {
  const mainPush = determineNetlifyTargets({
    ...devPush,
    ref: 'refs/heads/main',
    diffPaths: () => ['frontend/global/src/api/schema.d.ts'],
  });
  const pullRequest = determineNetlifyTargets({
    ...devPush,
    eventName: 'pull_request',
    diffPaths: () => ['frontend/customer/src/app/page.tsx'],
  });
  const manualMain = determineNetlifyTargets({
    eventName: 'workflow_dispatch',
    ref: 'refs/heads/main',
    manualTarget: 'both',
  });

  for (const targets of [mainPush, pullRequest, manualMain]) {
    assert.equal(targets.deployCustomer, false);
    assert.equal(targets.deployAdmin, false);
  }
});

test('manual dispatch can select Customer, Admin, or both without a diff', () => {
  const customer = determineNetlifyTargets({
    eventName: 'workflow_dispatch',
    ref: 'refs/heads/dev',
    manualTarget: 'customer',
  });
  const admin = determineNetlifyTargets({
    eventName: 'workflow_dispatch',
    ref: 'refs/heads/dev',
    manualTarget: 'admin',
  });
  const both = determineNetlifyTargets({
    eventName: 'workflow_dispatch',
    ref: 'refs/heads/dev',
    manualTarget: 'both',
  });

  assert.deepEqual([customer.deployCustomer, customer.deployAdmin], [true, false]);
  assert.deepEqual([admin.deployCustomer, admin.deployAdmin], [false, true]);
  assert.deepEqual([both.deployCustomer, both.deployAdmin], [true, true]);
});

test('a failed quality job cannot produce deploy targets', () => {
  const targets = determineNetlifyTargets({
    ...devPush,
    qualityResult: 'failure',
    diffPaths: () => ['frontend/global/src/api/schema.d.ts'],
  });

  assert.equal(targets.customer, true);
  assert.equal(targets.admin, true);
  assert.equal(targets.deployCustomer, false);
  assert.equal(targets.deployAdmin, false);
});
