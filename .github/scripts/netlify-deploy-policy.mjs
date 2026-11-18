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
  'turbo.json',
]);

const SHARED_BUILD_CONFIG = /^(?:next|postcss|tailwind|babel|webpack)\.config\.[^/]+$|^\.babelrc(?:\.[^/]+)?$/;

function normalizePath(path) {
  return path.replaceAll('\\', '/').replace(/^\.\//, '');
}

function isSharedFrontendBuildConfig(path) {
  const segments = path.split('/');
  if (segments.length === 1) return SHARED_BUILD_CONFIG.test(path);
  return segments[0] === 'frontend' && segments.length === 2 && SHARED_BUILD_CONFIG.test(segments[1]);
}

export function classifyChangedPaths(changedPaths) {
  let customer = false;
  let admin = false;

  for (const rawPath of changedPaths) {
    const path = normalizePath(rawPath);

    // These files only configure or test Playwright; the Next.js build does not import them.
    if (path.startsWith('frontend/e2e/')) continue;

    if (SHARED_ROOT_FILES.has(path) || isSharedFrontendBuildConfig(path)) {
      customer = true;
      admin = true;
      continue;
    }

    if (path.startsWith('frontend/global/')) {
      customer = true;
      admin = true;
      continue;
    }

    if (path.startsWith('frontend/shared/')) {
      customer = true;
      admin = true;
      continue;
    }

    if (path.startsWith('frontend/customer/')) customer = true;
    if (path.startsWith('frontend/admin/')) admin = true;
  }

  return { customer, admin };
}

export function readChangedPaths(before, after) {
  if (!before || !after || /^0+$/.test(before)) return null;

  const result = spawnSync('git', ['diff', '--name-only', '-z', before, after], {
  });
  if (result.error || result.status !== 0 || !result.stdout) return null;

  return result.stdout
    .toString('utf8')
    .split('\0')
    .filter(Boolean);
}

function targetsFromManualChoice(choice) {
  if (choice === 'backend') return { customer: false, admin: false };
  if (choice === 'backend-admin') return { customer: false, admin: true };
  if (choice === 'all') return { customer: true, admin: true };
  if (choice === 'customer') return { customer: true, admin: false };
  if (choice === 'admin') return { customer: false, admin: true };
  if (choice === 'both') return { customer: true, admin: true };
  throw new Error('Manual deployment set is invalid.');
}

export function determineNetlifyTargets({
  eventName,
  ref,
  after,
  manualTarget,
  lastAcceptedCustomerHookSha,
  lastAcceptedAdminHookSha,
  qualityResult = 'success',
  diffPaths = readChangedPaths,
}) {
  let targets = { customer: false, admin: false };
  let reason = 'event-not-eligible';

  if (ref !== DEV_REF) {
    reason = 'not-dev-branch';
  } else if (eventName === 'workflow_dispatch') {
    targets = targetsFromManualChoice(manualTarget);
    reason = 'manual-selection';
  } else if (eventName === 'push') {
    let needsFallback = false;
    let fallbackReason = '';
    for (const [target, baseline] of [
      ['customer', lastAcceptedCustomerHookSha],
      ['admin', lastAcceptedAdminHookSha],
    ]) {
      if (!/^[0-9a-f]{40}$/i.test(baseline ?? '')) {
        targets[target] = true;
        needsFallback = true;
        fallbackReason ||= 'deployment-baseline-unavailable-fallback-targets';
        continue;
      }
      const changedPaths = diffPaths(baseline, after);
      if (changedPaths === null) {
        targets[target] = true;
        needsFallback = true;
        fallbackReason ||= 'diff-unavailable-fallback-targets';
        continue;
      }
      targets[target] = classifyChangedPaths(changedPaths)[target];
    }
    reason = needsFallback ? fallbackReason : 'changes-since-last-accepted-hook';
  }

  return {
    ...targets,
    deployCustomer: qualityResult === 'success' && targets.customer,
    deployAdmin: qualityResult === 'success' && targets.admin,
    reason,
  };
}

function runFromGitHubActions() {
  const targets = determineNetlifyTargets({
    eventName: process.env.GITHUB_EVENT_NAME ?? '',
    ref: process.env.GITHUB_REF ?? '',
    after: process.env.GITHUB_SHA ?? '',
    manualTarget: process.env.NETLIFY_MANUAL_TARGET ?? '',
    lastAcceptedCustomerHookSha: process.env.NETLIFY_CUSTOMER_LAST_ACCEPTED_HOOK_SHA ?? '',
    lastAcceptedAdminHookSha: process.env.NETLIFY_ADMIN_LAST_ACCEPTED_HOOK_SHA ?? '',
    // This step is last in the quality job and runs only after every gate succeeds.
    qualityResult: 'success',
  });

  if (targets.reason === 'deployment-baseline-unavailable-fallback-targets') {
    console.warn('No accepted Dev Build Hook baseline was available; enabling the affected Dev target as a safe fallback.');
  } else if (targets.reason === 'diff-unavailable-fallback-targets') {
    console.warn('Could not determine the target diff; enabling the affected Dev target as a safe fallback.');
  } else if (targets.reason === 'changes-since-last-accepted-hook' && !targets.customer && !targets.admin) {
    console.log('No Customer or Admin build changes exist since their last accepted Dev Build Hook.');
  } else if (targets.reason === 'changes-since-last-accepted-hook' && targets.customer && targets.admin) {
    console.log('Customer and Admin build changes exist since their last accepted Dev Build Hooks.');
  }

  const output = [
    `deploy_customer=${targets.deployCustomer}`,
    `deploy_admin=${targets.deployAdmin}`,
    `reason=${targets.reason}`,
  ].join('\n') + '\n';

  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, output);
  } else {
    console.log(JSON.stringify(targets));
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    runFromGitHubActions();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Netlify target detection failed.';
    console.error(message);
    process.exitCode = 1;
  }
}
