import { appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEV_REF = 'refs/heads/dev';
const SHARED_ROOT_FILES = new Set([
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.npmrc',
  '.nvmrc',
  '.node-version',
  'pnpmfile.cjs',
  'pnpmfile.mjs',
  'tsconfig.base.json',
]);
const RELEASE_CONTROLLER_FILES = new Set([
  '.github/workflows/ci.yml',
  '.github/scripts/dev-deployment-policy.mjs',
  '.github/scripts/dev-deployment-policy.test.mjs',
  '.github/scripts/verify-current-branch.mjs',
  '.github/scripts/verify-current-branch.test.mjs',
  '.github/scripts/deploy-render.mjs',
  '.github/scripts/deploy-render.test.mjs',
  '.github/scripts/verify-cloudflare-deployment.mjs',
  '.github/scripts/verify-cloudflare-deployment.test.mjs',
  '.github/scripts/verify-worker-artifact.mjs',
  '.github/scripts/verify-worker-artifact.test.mjs',
  '.github/scripts/smoke-cloudflare-customer.mjs',
  '.github/scripts/smoke-cloudflare-customer.test.mjs',
]);
const SHARED_FRONTEND_CONFIG = /^(?:next|postcss|tailwind|babel|webpack|vite)\.config\.[^/]+$|^\.babelrc(?:\.[^/]+)?$/;

function normalizePath(path) {
  return path.replaceAll('\\', '/').replace(/^\.\//, '');
}

function sharedFrontendConfig(path) {
  const parts = path.split('/');
  if (parts.length === 1) return SHARED_FRONTEND_CONFIG.test(path);
  return parts[0] === 'frontend' && parts.length === 2 && SHARED_FRONTEND_CONFIG.test(parts[1]);
}

export function classifyChangedPaths(changedPaths) {
  const targets = { render: false, customer: false, admin: false };

  for (const rawPath of changedPaths) {
    const path = normalizePath(rawPath);
    if (path.startsWith('frontend/e2e/')) continue;

    if (RELEASE_CONTROLLER_FILES.has(path)) {
      targets.render = true;
      targets.customer = true;
      targets.admin = true;
      continue;
    }

    if (path.startsWith('backend/') || path === 'render.yaml') targets.render = true;

    if (SHARED_ROOT_FILES.has(path) || sharedFrontendConfig(path) || path.startsWith('frontend/global/') || path.startsWith('frontend/shared/')) {
      targets.customer = true;
      targets.admin = true;
      if (SHARED_ROOT_FILES.has(path)) targets.render = true;
      continue;
    }

    if (path.startsWith('frontend/customer/')) targets.customer = true;
    if (path.startsWith('frontend/admin/')) targets.admin = true;
  }

  return targets;
}

export function readChangedPaths(before, after) {
  if (!before || !after || /^0+$/.test(before)) return null;
  const result = spawnSync('git', ['diff', '--name-only', '-z', before, after], { maxBuffer: 10 * 1024 * 1024 });
  if (result.error || result.status !== 0) return null;
  return result.stdout.toString('utf8').split('\0').filter(Boolean);
}

function manualTargets(selection) {
  switch (selection) {
    case 'backend': return { render: true, customer: false, admin: false };
    case 'backend-admin': return { render: true, customer: false, admin: true };
    case 'all': return { render: true, customer: true, admin: true };
    case 'customer': return { render: false, customer: true, admin: false };
    case 'admin': return { render: false, customer: false, admin: true };
    case 'both': return { render: false, customer: true, admin: true };
    default: throw new Error('Manual deployment set is invalid.');
  }
}

export function determineDevDeploymentTargets({
  eventName,
  ref,
  after,
  manualTarget,
  lastSuccessfulRenderSha,
  lastSuccessfulCustomerSha,
  lastSuccessfulAdminSha,
  qualityResult = 'success',
  diffPaths = readChangedPaths,
}) {
  let targets = { render: false, customer: false, admin: false };
  const reasons = { render: 'event-not-eligible', customer: 'event-not-eligible', admin: 'event-not-eligible' };

  if (eventName === 'workflow_dispatch') {
    targets = manualTargets(manualTarget);
    for (const target of Object.keys(reasons)) reasons[target] = targets[target] ? 'manual-selection' : 'manual-selection-excludes-target';
  } else if (eventName === 'push' && ref === DEV_REF) {
    const baselines = {
      render: lastSuccessfulRenderSha,
      customer: lastSuccessfulCustomerSha,
      admin: lastSuccessfulAdminSha,
    };
    for (const target of Object.keys(targets)) {
      const baseline = baselines[target];
      if (!/^[a-f0-9]{40}$/i.test(baseline ?? '')) {
        targets[target] = true;
        reasons[target] = 'watermark-unavailable-fallback';
        continue;
      }
      const paths = diffPaths(baseline, after);
      if (paths === null) {
        targets[target] = true;
        reasons[target] = 'diff-unavailable-fallback';
        continue;
      }
      targets[target] = classifyChangedPaths(paths)[target];
      reasons[target] = targets[target] ? 'changes-since-verified-deployment' : 'no-target-changes';
    }
  }

  return {
    ...targets,
    deployRender: qualityResult === 'success' && targets.render,
    deployCustomer: qualityResult === 'success' && targets.customer,
    deployAdmin: qualityResult === 'success' && targets.admin,
    reasons,
  };
}

function writeOutputs(targets) {
  const output = [
    `deploy_render=${targets.deployRender}`,
    `deploy_customer=${targets.deployCustomer}`,
    `deploy_admin=${targets.deployAdmin}`,
    `reason_render=${targets.reasons.render}`,
    `reason_customer=${targets.reasons.customer}`,
    `reason_admin=${targets.reasons.admin}`,
  ].join('\n') + '\n';
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
  else console.log(JSON.stringify(targets));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    writeOutputs(determineDevDeploymentTargets({
      eventName: process.env.GITHUB_EVENT_NAME ?? '',
      ref: process.env.GITHUB_REF ?? '',
      after: process.env.GITHUB_SHA ?? '',
      manualTarget: process.env.MANUAL_DEPLOYMENT_SET ?? '',
      lastSuccessfulRenderSha: process.env.RENDER_BACKEND_LAST_SUCCESSFUL_SHA ?? '',
      lastSuccessfulCustomerSha: process.env.CLOUDFLARE_CUSTOMER_LAST_SUCCESSFUL_SHA ?? '',
      lastSuccessfulAdminSha: process.env.CLOUDFLARE_ADMIN_LAST_SUCCESSFUL_SHA ?? '',
    }));
  } catch {
    console.error('Dev deployment target detection failed.');
    process.exitCode = 1;
  }
}
