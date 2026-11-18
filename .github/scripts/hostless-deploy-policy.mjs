import { appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEV_REF = 'refs/heads/dev';

// These root files participate in the backend Docker install/runtime build.
const SHARED_BACKEND_BUILD_FILES = new Set([
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.npmrc',
  '.nvmrc',
  '.node-version',
  '.dockerignore',
  'pnpmfile.cjs',
  'pnpmfile.mjs',
]);

// Changes to this workflow/client alter the backend release process and should
// exercise that process against the exact commit being merged to dev.
const HOSTLESS_RELEASE_CONFIG_FILES = new Set([
  '.github/workflows/ci.yml',
  '.github/scripts/hostless-deploy-policy.mjs',
  '.github/scripts/hostless-deploy-policy.test.mjs',
  '.github/scripts/deploy-hostless-app.mjs',
  '.github/scripts/deploy-hostless-app.test.mjs',
]);

function normalizePath(path) {
  return path.replaceAll('\\', '/').replace(/^\.\//, '');
}

export function hasBackendChanges(changedPaths) {
  return changedPaths.some((rawPath) => {
    const path = normalizePath(rawPath);
    return (
      path.startsWith('backend/') ||
      SHARED_BACKEND_BUILD_FILES.has(path) ||
      HOSTLESS_RELEASE_CONFIG_FILES.has(path)
    );
  });
}

function manualBackendSelection(selection) {
  if (selection === 'backend' || selection === 'backend-admin' || selection === 'all') return true;
  if (selection === 'customer' || selection === 'admin' || selection === 'both') return false;
  throw new Error('Manual deployment set is invalid.');
}

export function readChangedPaths(before, after) {
  if (!before || !after || /^0+$/.test(before)) return null;

  const result = spawnSync('git', ['diff', '--name-only', '-z', before, after], {
    maxBuffer: 10 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) return null;

  return result.stdout
    .toString('utf8')
    .split('\0')
    .filter(Boolean);
}

export function determineHostlessBackendTarget({
  eventName,
  ref,
  after,
  lastSuccessfulSha,
  manualTarget,
  qualityResult = 'success',
  diffPaths = readChangedPaths,
}) {
  let backend = false;
  let reason = 'event-not-eligible';

  if (ref !== DEV_REF) {
    reason = 'not-dev-branch';
  } else if (eventName === 'workflow_dispatch') {
    backend = manualBackendSelection(manualTarget);
    reason = backend ? 'manual-selection' : 'manual-selection-excludes-backend';
  } else if (eventName === 'push') {
    if (!/^[0-9a-f]{40}$/i.test(lastSuccessfulSha ?? '')) {
      backend = true;
      reason = 'deployment-baseline-unavailable-fallback-backend';
    } else {
      const changedPaths = diffPaths(lastSuccessfulSha, after);
      if (changedPaths === null) {
        backend = true;
        reason = 'diff-unavailable-fallback-backend';
      } else {
        backend = hasBackendChanges(changedPaths);
        reason = backend ? 'changes-since-last-successful-deploy' : 'no-backend-changes-since-last-successful-deploy';
      }
    }
  }

  return {
    backend,
    deployBackend: qualityResult === 'success' && backend,
    reason,
  };
}

function runFromGitHubActions() {
  const target = determineHostlessBackendTarget({
    eventName: process.env.GITHUB_EVENT_NAME ?? '',
    ref: process.env.GITHUB_REF ?? '',
    after: process.env.GITHUB_SHA ?? '',
    lastSuccessfulSha: process.env.HOSTLESS_LAST_SUCCESSFUL_SHA ?? '',
    manualTarget: process.env.MANUAL_DEPLOYMENT_SET ?? '',
    // This step runs last in the quality job, after every quality gate passes.
    qualityResult: 'success',
  });

  if (target.reason.endsWith('fallback-backend')) {
    console.warn('No usable backend deployment baseline was available; enabling the Hostless Dev backend deploy as a safe fallback.');
  }

  const output = [
    `deploy_backend=${target.deployBackend}`,
    `reason=${target.reason}`,
  ].join('\n') + '\n';

  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, output);
  } else {
    console.log(JSON.stringify(target));
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    runFromGitHubActions();
  } catch {
    console.error('Hostless backend target detection failed.');
    process.exitCode = 1;
  }
}
