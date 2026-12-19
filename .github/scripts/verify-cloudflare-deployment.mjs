import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const CLOUDFLARE_API_ORIGIN = 'https://api.cloudflare.com/client/v4';
const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_POLL_INTERVAL_MS = 5_000;

export class CloudflareVerifyError extends Error {
  constructor(stage, message) {
    super(message);
    this.name = 'CloudflareVerifyError';
    this.stage = stage;
  }
}

function validateConfig({ accountId, apiToken, workerName, expectedSha, deploymentStartedAt }) {
  if (typeof accountId !== 'string' || !/^[a-f0-9]{32}$/i.test(accountId)) throw new CloudflareVerifyError('configuration', 'CLOUDFLARE_ACCOUNT_ID is missing or invalid.');
  if (typeof apiToken !== 'string' || apiToken.trim() === '') throw new CloudflareVerifyError('configuration', 'CLOUDFLARE_API_TOKEN is missing or empty.');
  if (typeof workerName !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(workerName)) throw new CloudflareVerifyError('configuration', 'Cloudflare Worker name is invalid.');
  if (typeof expectedSha !== 'string' || !/^[a-f0-9]{40}$/i.test(expectedSha)) throw new CloudflareVerifyError('configuration', 'GITHUB_SHA must be a full 40-character commit hash.');
  const startedAt = deploymentStartedAt === undefined || deploymentStartedAt === '' ? null : Date.parse(deploymentStartedAt);
  if (startedAt !== null && !Number.isFinite(startedAt)) throw new CloudflareVerifyError('configuration', 'Cloudflare deployment start time is invalid.');
  return { accountId, apiToken: apiToken.trim(), workerName, expectedSha: expectedSha.toLowerCase(), startedAt };
}

async function readDeployments({ fetcher, accountId, apiToken, workerName }) {
  const url = `${CLOUDFLARE_API_ORIGIN}/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(workerName)}/deployments`;
  let response;
  try {
    response = await fetcher(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new CloudflareVerifyError('provider-api', 'Cloudflare deployment verification request failed before an HTTP response or timed out.');
  }
  if (!response.ok) throw new CloudflareVerifyError('provider-api', `Cloudflare API returned HTTP ${response.status}.`);
  let payload;
  try { payload = await response.json(); } catch { throw new CloudflareVerifyError('provider-api', 'Cloudflare API returned invalid JSON.'); }
  if (!payload?.success || !Array.isArray(payload?.result?.deployments)) throw new CloudflareVerifyError('provider-api', 'Cloudflare API did not return a deployment list.');
  return payload.result.deployments;
}

async function readVersion({ fetcher, accountId, apiToken, workerName, versionId }) {
  const url = `${CLOUDFLARE_API_ORIGIN}/accounts/${encodeURIComponent(accountId)}/workers/workers/${encodeURIComponent(workerName)}/versions/${encodeURIComponent(versionId)}`;
  let response;
  try {
    response = await fetcher(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new CloudflareVerifyError('provider-api', 'Cloudflare version verification request failed before an HTTP response or timed out.');
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new CloudflareVerifyError('provider-api', `Cloudflare API returned HTTP ${response.status} while reading Worker version metadata.`);
  let payload;
  try { payload = await response.json(); } catch { throw new CloudflareVerifyError('provider-api', 'Cloudflare API returned invalid version JSON.'); }
  if (!payload?.success || !payload?.result || typeof payload.result !== 'object') throw new CloudflareVerifyError('provider-api', 'Cloudflare API did not return Worker version metadata.');
  return payload.result;
}

function selectActiveDeployment(deployments, config) {
  // The REST API places the deployment actively serving traffic first. Do not
  // search older entries because a historical matching SHA is not active state.
  const deployment = deployments[0];
  const expectedMessage = `source-sha:${config.expectedSha}`;
  if (deployment?.annotations?.['workers/message'] !== expectedMessage) return null;
  if (!/^[0-9a-f-]{36}$/i.test(deployment.id ?? '')) return null;
  if (!Array.isArray(deployment.versions) || deployment.versions.length !== 1) return null;
  if (deployment.versions[0]?.percentage !== 100 || !/^[0-9a-f-]{36}$/i.test(deployment.versions[0]?.version_id ?? '')) return null;
  if (config.startedAt !== null) {
    const createdAt = Date.parse(deployment.created_on ?? '');
    if (!Number.isFinite(createdAt) || createdAt < config.startedAt) return null;
  }
  return {
    deploymentId: deployment.id,
    versionId: deployment.versions[0].version_id,
  };
}

function hasExpectedSourceCommitBinding(version, expectedSha) {
  const bindings = Array.isArray(version?.bindings)
    ? version.bindings.filter((binding) => binding?.name === 'SOURCE_COMMIT_SHA')
    : [];
  const envBinding = version?.env?.SOURCE_COMMIT_SHA;
  const availableBindings = [...bindings];
  if (envBinding && !bindings.some((binding) => binding.type === envBinding.type && binding.text === envBinding.text)) {
    availableBindings.push({ name: 'SOURCE_COMMIT_SHA', ...envBinding });
  }
  if (availableBindings.length === 0) return false;
  return availableBindings.every((binding) => binding.type === 'plain_text' && binding.text === expectedSha);
}

function selectVerifiedVersion(version, deployment, config) {
  const expectedMessage = `source-sha:${config.expectedSha}`;
  if (version?.id !== deployment.versionId) return null;
  if (version?.annotations?.['workers/message'] !== expectedMessage) return null;
  if (!hasExpectedSourceCommitBinding(version, config.expectedSha)) return null;
  return { commit: config.expectedSha, status: 'deployed', sourceCommitBindingVerified: true };
}

export async function verifyCloudflareDeployment({
  accountId,
  apiToken,
  workerName,
  expectedSha,
  deploymentStartedAt,
  fetcher = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  now = Date.now,
  sleep = (durationMs) => new Promise((resolveSleep) => setTimeout(resolveSleep, durationMs)),
  logger = console,
}) {
  const config = validateConfig({ accountId, apiToken, workerName, expectedSha, deploymentStartedAt });
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || !Number.isFinite(pollIntervalMs) || pollIntervalMs <= 0) {
    throw new CloudflareVerifyError('configuration', 'Cloudflare deployment verification timeout and polling interval must be positive.');
  }
  const deadline = now() + timeoutMs;
  while (true) {
    const deployments = await readDeployments({ fetcher, ...config });
    const activeDeployment = selectActiveDeployment(deployments, config);
    if (activeDeployment) {
      const version = await readVersion({ fetcher, ...config, versionId: activeDeployment.versionId });
      const verifiedVersion = selectVerifiedVersion(version, activeDeployment, config);
      if (verifiedVersion) {
        const result = { workerName, ...activeDeployment, ...verifiedVersion };
        logger.log(`Cloudflare deployment verified: worker=${workerName} deployment_id=${result.deploymentId} version_id=${result.versionId} source_sha=${result.commit} source_binding=verified.`);
        return result;
      }
    }
    const remaining = deadline - now();
    if (remaining <= 0) throw new CloudflareVerifyError('deployment-verification', `Timed out waiting for a 100% deployment matching source SHA ${config.expectedSha}.`);
    await sleep(Math.min(pollIntervalMs, remaining));
  }
}

function writeOutputs(result) {
  if (!process.env.GITHUB_OUTPUT) return;
  appendFileSync(process.env.GITHUB_OUTPUT, [
    `worker_name=${result.workerName}`,
    `deployment_id=${result.deploymentId}`,
    `version_id=${result.versionId}`,
    `source_sha=${result.commit}`,
    `deployment_status=${result.status}`,
    `source_binding_verified=${result.sourceCommitBindingVerified}`,
  ].join('\n') + '\n');
}

async function runFromGitHubActions() {
  try {
    const result = await verifyCloudflareDeployment({
      accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
      apiToken: process.env.CLOUDFLARE_API_TOKEN,
      workerName: process.env.CLOUDFLARE_WORKER_NAME,
      expectedSha: process.env.GITHUB_SHA,
      deploymentStartedAt: process.env.CLOUDFLARE_DEPLOYMENT_STARTED_AT,
      timeoutMs: Number(process.env.CLOUDFLARE_VERIFY_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS),
      pollIntervalMs: Number(process.env.CLOUDFLARE_VERIFY_POLL_INTERVAL_MS ?? DEFAULT_POLL_INTERVAL_MS),
    });
    writeOutputs(result);
  } catch (error) {
    const stage = error instanceof CloudflareVerifyError ? error.stage : 'workflow-output';
    const message = error instanceof CloudflareVerifyError ? error.message : 'Unexpected Cloudflare verification error; response and credential details were suppressed.';
    console.error(`Cloudflare Worker verification failed at stage=${stage}: ${message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) void runFromGitHubActions();
