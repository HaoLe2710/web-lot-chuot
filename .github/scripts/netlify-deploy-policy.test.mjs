import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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
  lastAcceptedCustomerHookSha: 'a'.repeat(40),
  lastAcceptedAdminHookSha: 'a'.repeat(40),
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

test('push detection compares each site with its last accepted hook through the current commit', () => {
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
  assert.equal(targets.reason, 'changes-since-last-accepted-hook');
});

test('an unavailable push diff falls back to both sites instead of silently skipping', () => {
  const targets = determineNetlifyTargets({
    ...devPush,
    diffPaths: () => null,
  });

  assert.equal(targets.deployCustomer, true);
  assert.equal(targets.deployAdmin, true);
  assert.equal(targets.reason, 'diff-unavailable-fallback-targets');
});

test('missing per-site deployment watermarks safely select the affected sites', () => {
  const targets = determineNetlifyTargets({
    ...devPush,
    lastAcceptedCustomerHookSha: '',
    lastAcceptedAdminHookSha: 'a'.repeat(40),
    diffPaths: () => [],
  });

  assert.equal(targets.deployCustomer, true);
  assert.equal(targets.deployAdmin, false);
  assert.equal(targets.reason, 'deployment-baseline-unavailable-fallback-targets');
});

test('a docs-only push recovers Admin changes after a cancelled run', () => {
  const backendFeatureSha = 'b'.repeat(40);
  const docsSha = 'c'.repeat(40);
  const lastCustomerHookSha = backendFeatureSha;
  const lastAdminHookSha = 'a'.repeat(40);
  const receivedRanges = [];
  const targets = determineNetlifyTargets({
    eventName: 'push',
    ref: 'refs/heads/dev',
    before: backendFeatureSha,
    after: docsSha,
    lastAcceptedCustomerHookSha: lastCustomerHookSha,
    lastAcceptedAdminHookSha: lastAdminHookSha,
    diffPaths: (from, to) => {
      receivedRanges.push([from, to]);
      return from === lastAdminHookSha
        ? ['frontend/admin/src/components/inventory-list.tsx', 'docs/inventory/report.md']
        : ['docs/inventory/report.md'];
    },
  });

  assert.deepEqual(receivedRanges, [[lastCustomerHookSha, docsSha], [lastAdminHookSha, docsSha]]);
  assert.equal(targets.deployCustomer, false);
  assert.equal(targets.deployAdmin, true);
  assert.equal(targets.reason, 'changes-since-last-accepted-hook');
});

test('a docs-only push after accepted hooks does not retrigger either site', () => {
  const targets = determineNetlifyTargets({
    ...devPush,
    after: 'c'.repeat(40),
    lastAcceptedCustomerHookSha: 'b'.repeat(40),
    lastAcceptedAdminHookSha: 'b'.repeat(40),
    diffPaths: () => ['docs/inventory/report.md'],
  });

  assert.equal(targets.deployCustomer, false);
  assert.equal(targets.deployAdmin, false);
  assert.equal(targets.reason, 'changes-since-last-accepted-hook');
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

test('manual redeployment supports Backend + Admin or Backend + Customer + Admin', () => {
  const backendAdmin = determineNetlifyTargets({
    eventName: 'workflow_dispatch',
    ref: 'refs/heads/dev',
    manualTarget: 'backend-admin',
  });
  const all = determineNetlifyTargets({
    eventName: 'workflow_dispatch',
    ref: 'refs/heads/dev',
    manualTarget: 'all',
  });

  assert.deepEqual([backendAdmin.deployCustomer, backendAdmin.deployAdmin], [false, true]);
  assert.deepEqual([all.deployCustomer, all.deployAdmin], [true, true]);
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

for (const site of ['admin', 'customer']) {
  test(`${site} builds PR previews and skips automatic branch builds`, () => {
    const file = new URL(`../../frontend/${site}/netlify.toml`, import.meta.url);
    const command = readFileSync(file, 'utf8').match(/^\s*ignore\s*=\s*'([^']+)'/m)?.[1];
    assert.ok(command);
    for (const context of ['deploy-preview', 'production', 'branch-deploy', '']) {
      const result = spawnSync('sh', ['-c', command], { env: { CONTEXT: context } });
      assert.equal(result.status, context === 'deploy-preview' ? 1 : 0, context);
    }
  });
}
