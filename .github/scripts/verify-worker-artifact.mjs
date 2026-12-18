import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const EXPECTED_WORKERS = {
  admin: { name: 'web-lot-chuot-admin-dev' },
  customer: { name: 'web-lot-chuot-customer-dev' },
};
const DEFAULT_API_BASE_URL = 'https://web-lot-chuot-api-dev.onrender.com';

export class WorkerArtifactError extends Error {
  constructor(message) {
    super(message);
    this.name = 'WorkerArtifactError';
  }
}

function collectRuntimeFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) files.push(...collectRuntimeFiles(path));
    else if (['.js', '.mjs', '.json'].includes(extname(path))) files.push(path);
  }
  return files;
}

export function verifyWorkerArtifact({
  target,
  expectedSha,
  checkedOutSha,
  appDirectory,
  expectedApiBaseUrl = DEFAULT_API_BASE_URL,
  expectedSiteUrl,
}) {
  if (!Object.hasOwn(EXPECTED_WORKERS, target)) throw new WorkerArtifactError('Worker target must be admin or customer.');
  if (typeof expectedSha !== 'string' || !/^[a-f0-9]{40}$/i.test(expectedSha) || expectedSha.toLowerCase() !== String(checkedOutSha).toLowerCase()) {
    throw new WorkerArtifactError('Built Worker artifact is not from the checked-out GITHUB_SHA.');
  }
  let apiOrigin;
  try { apiOrigin = new URL(expectedApiBaseUrl).origin; } catch { throw new WorkerArtifactError('Expected API base URL is missing or invalid.'); }
  if (apiOrigin !== DEFAULT_API_BASE_URL || expectedApiBaseUrl !== apiOrigin) {
    throw new WorkerArtifactError('Expected API base URL does not match the approved Render Dev API.');
  }

  const appPath = resolve(appDirectory ?? join(REPO_ROOT, 'frontend', target));
  const configPath = join(appPath, 'dist', 'server', 'wrangler.json');
  let config;
  try { config = JSON.parse(readFileSync(configPath, 'utf8')); }
  catch { throw new WorkerArtifactError('Generated Wrangler config is missing or invalid.'); }
  const expectedWorkerName = EXPECTED_WORKERS[target].name;
  if (config.name !== expectedWorkerName || config.workers_dev !== true) {
    throw new WorkerArtifactError('Generated Wrangler Worker name or workers.dev setting is not the approved Dev target.');
  }
  if (!Array.isArray(config.compatibility_flags) || !config.compatibility_flags.includes('nodejs_compat')) {
    throw new WorkerArtifactError('Generated Worker is missing the verified nodejs_compat flag.');
  }
  if (!config.assets || config.assets.binding !== 'ASSETS' || typeof config.assets.directory !== 'string') {
    throw new WorkerArtifactError('Generated Worker static asset binding is missing.');
  }
  const serverDirectory = join(appPath, 'dist', 'server');
  const mainPath = resolve(serverDirectory, config.main ?? '');
  const assetsPath = resolve(serverDirectory, config.assets.directory);
  if (!mainPath.startsWith(serverDirectory) || !statSync(mainPath, { throwIfNoEntry: false })?.isFile()) {
    throw new WorkerArtifactError('Generated Worker entrypoint does not exist inside the build artifact.');
  }
  if (!assetsPath.startsWith(resolve(appPath, 'dist')) || !statSync(assetsPath, { throwIfNoEntry: false })?.isDirectory()) {
    throw new WorkerArtifactError('Generated Worker asset directory does not exist inside the build artifact.');
  }
  if ((config.triggers?.crons ?? []).length > 0) throw new WorkerArtifactError('Worker build unexpectedly configures a cron trigger.');

  if (target === 'admin') {
    if (config.vars?.API_BASE_URL !== expectedApiBaseUrl) throw new WorkerArtifactError('Admin Worker API_BASE_URL binding does not match Render Dev.');
  } else {
    if (typeof expectedSiteUrl !== 'string' || expectedSiteUrl !== 'https://web-lot-chuot-customer-dev.lengochao123-27102004.workers.dev') {
      throw new WorkerArtifactError('Customer NEXT_PUBLIC_SITE_URL is missing or does not match its approved workers.dev origin.');
    }
    const serverText = collectRuntimeFiles(serverDirectory).map((path) => readFileSync(path, 'utf8')).join('\n');
    if (!serverText.includes(expectedApiBaseUrl)) throw new WorkerArtifactError('Customer NEXT_PUBLIC_API_BASE_URL is absent from the server build artifact.');
    if (expectedSiteUrl && !serverText.includes(expectedSiteUrl)) throw new WorkerArtifactError('Customer NEXT_PUBLIC_SITE_URL is absent from the server build artifact.');
  }

  return { workerName: expectedWorkerName, sourceSha: expectedSha.toLowerCase(), apiBaseUrl: expectedApiBaseUrl, configPath };
}

function runFromGitHubActions() {
  const target = process.env.WORKER_TARGET ?? '';
  const expectedSha = process.env.GITHUB_SHA ?? '';
  let checkedOutSha = '';
  try { checkedOutSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim(); }
  catch { console.error('Could not verify the checked-out source commit.'); process.exitCode = 1; return; }

  try {
    const result = verifyWorkerArtifact({
      target,
      expectedSha,
      checkedOutSha,
      expectedApiBaseUrl: target === 'admin' ? process.env.API_BASE_URL ?? DEFAULT_API_BASE_URL : process.env.NEXT_PUBLIC_API_BASE_URL ?? DEFAULT_API_BASE_URL,
      expectedSiteUrl: target === 'customer' ? process.env.NEXT_PUBLIC_SITE_URL : undefined,
    });
    console.log(`Verified Worker artifact target=${target} worker=${result.workerName} source_sha=${result.sourceSha}.`);
  } catch (error) {
    console.error(error instanceof WorkerArtifactError ? error.message : 'Worker artifact verification failed.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runFromGitHubActions();
