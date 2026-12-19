import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { classifyChangedPaths, determineDevDeploymentTargets } from './dev-deployment-policy.mjs';

const shaA = 'a'.repeat(40);
const shaB = 'b'.repeat(40);

test('changed-path detection independently selects Backend, Customer, and Admin', () => {
  assert.deepEqual(classifyChangedPaths(['backend/src/app.ts']), { render: true, customer: false, admin: false });
  assert.deepEqual(classifyChangedPaths(['frontend/customer/src/app/page.tsx']), { render: false, customer: true, admin: false });
  assert.deepEqual(classifyChangedPaths(['frontend/admin/src/app/page.tsx']), { render: false, customer: false, admin: true });
});

test('shared frontend and workspace changes select both Workers, and root package install changes also select Render', () => {
  assert.deepEqual(classifyChangedPaths(['frontend/global/src/api/schema.d.ts']), { render: false, customer: true, admin: true });
  assert.deepEqual(classifyChangedPaths(['pnpm-lock.yaml']), { render: true, customer: true, admin: true });
});

test('workflow and provider client changes select all release targets while docs and E2E files do not', () => {
  assert.deepEqual(classifyChangedPaths(['.github/workflows/ci.yml']), { render: true, customer: true, admin: true });
  assert.deepEqual(classifyChangedPaths(['.github/scripts/deploy-render.mjs']), { render: true, customer: true, admin: true });
  assert.deepEqual(classifyChangedPaths(['.github/scripts/smoke-cloudflare-customer.test.mjs']), { render: true, customer: true, admin: true });
  assert.deepEqual(classifyChangedPaths(['docs/PROJECT_STATUS.md', 'frontend/e2e/catalog.spec.ts']), { render: false, customer: false, admin: false });
});

test('each target compares its own verified watermark against the current dev commit', () => {
  const calls = [];
  const targets = determineDevDeploymentTargets({
    eventName: 'push', ref: 'refs/heads/dev', after: shaB,
    lastSuccessfulRenderSha: shaA, lastSuccessfulCustomerSha: shaA, lastSuccessfulAdminSha: shaA,
    diffPaths: (from, to) => { calls.push([from, to]); return ['frontend/customer/src/app/page.tsx']; },
  });
  assert.deepEqual(calls, [[shaA, shaB], [shaA, shaB], [shaA, shaB]]);
  assert.deepEqual([targets.deployRender, targets.deployCustomer, targets.deployAdmin], [false, true, false]);
});

test('new provider namespaces fall back to deploying their affected targets once', () => {
  const targets = determineDevDeploymentTargets({
    eventName: 'push', ref: 'refs/heads/dev', after: shaB,
    diffPaths: () => null,
  });
  assert.deepEqual([targets.deployRender, targets.deployCustomer, targets.deployAdmin], [true, true, true]);
  assert.equal(targets.reasons.render, 'watermark-unavailable-fallback');
});

test('manual deployment choices preserve backend-admin, all, backend, customer, admin, and both', () => {
  const expected = {
    'backend-admin': [true, false, true],
    all: [true, true, true],
    backend: [true, false, false],
    customer: [false, true, false],
    admin: [false, false, true],
    both: [false, true, true],
  };
  for (const [choice, tuple] of Object.entries(expected)) {
    const result = determineDevDeploymentTargets({ eventName: 'workflow_dispatch', ref: 'refs/heads/feature/test', manualTarget: choice });
    assert.deepEqual([result.deployRender, result.deployCustomer, result.deployAdmin], tuple, choice);
  }
  assert.throws(() => determineDevDeploymentTargets({ eventName: 'workflow_dispatch', manualTarget: '' }), /Manual deployment set is invalid/);
});

test('pushes outside dev and pull requests never deploy, and failed quality disables all targets', () => {
  const args = { eventName: 'push', ref: 'refs/heads/main', after: shaB, diffPaths: () => ['backend/src/app.ts'] };
  const main = determineDevDeploymentTargets(args);
  const pr = determineDevDeploymentTargets({ ...args, eventName: 'pull_request', ref: 'refs/pull/1/merge' });
  const qualityFailure = determineDevDeploymentTargets({ ...args, ref: 'refs/heads/dev', qualityResult: 'failure' });
  for (const target of [main, pr]) assert.deepEqual([target.deployRender, target.deployCustomer, target.deployAdmin], [false, false, false]);
  assert.deepEqual([qualityFailure.deployRender, qualityFailure.deployCustomer, qualityFailure.deployAdmin], [false, false, false]);
});

test('the workflow uses fresh Render and Cloudflare watermark keys and never restores legacy provider keys', () => {
  const workflow = readFileSync(new URL('../workflows/ci.yml', import.meta.url), 'utf8');
  assert.match(workflow, /dev-render-backend-/);
  assert.match(workflow, /dev-cloudflare-customer-/);
  assert.match(workflow, /dev-cloudflare-admin-/);
  assert.doesNotMatch(workflow, /hostless-backend-readiness-|netlify-(?:customer|admin)-published-/);
});

test('frontend deployments depend on Render readiness only when Render was selected', () => {
  const workflow = readFileSync(new URL('../workflows/ci.yml', import.meta.url), 'utf8');
  assert.match(workflow, /deploy-customer-dev:\s+needs: \[quality, deploy-render-dev\]/);
  assert.match(workflow, /needs\.deploy-render-dev\.outputs\.readiness == 'passed'/);
  assert.match(workflow, /needs\.deploy-render-dev\.outputs\.commit_sha == github\.sha/);
});

test('Customer automatic deployment remains disabled until its verified Cloudflare gate is enabled', () => {
  const workflow = readFileSync(new URL('../workflows/ci.yml', import.meta.url), 'utf8');
  assert.match(workflow, /vars\.CUSTOMER_CLOUDFLARE_AUTODEPLOY_ENABLED == 'true'/);
  assert.match(workflow, /github\.event_name == 'workflow_dispatch'\) \|\|/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/dev' && steps\.verify\.outputs\.source_sha == github\.sha/);
});
