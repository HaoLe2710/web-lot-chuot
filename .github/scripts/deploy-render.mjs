import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const RENDER_API_ORIGIN = 'https://api.render.com/v1';
const DEFAULT_API_BASE_URL = 'https://web-lot-chuot-api-dev.onrender.com';
const PENDING_STATUSES = new Set(['created', 'queued', 'build_in_progress', 'update_in_progress', 'pre_deploy_in_progress']);
const FAILED_STATUSES = new Set(['deactivated', 'build_failed', 'update_failed', 'canceled', 'pre_deploy_failed']);
const REQUEST_TIMEOUT_MS = 15_000;

export class RenderDeployError extends Error {
  constructor(stage, message) {
    super(message);
    this.name = 'RenderDeployError';
    this.stage = stage;
  }
}

function validateConfig({ apiKey, serviceId, commit, apiBaseUrl }) {
  if (typeof apiKey !== 'string' || apiKey.trim() === '') throw new RenderDeployError('configuration', 'RENDER_API_KEY is missing or empty.');
  if (typeof serviceId !== 'string' || !/^srv-[A-Za-z0-9_-]{4,100}$/.test(serviceId)) throw new RenderDeployError('configuration', 'RENDER_SERVICE_ID is missing or invalid.');
  if (typeof commit !== 'string' || !/^[a-f0-9]{40}$/i.test(commit)) throw new RenderDeployError('configuration', 'GITHUB_SHA must be a full 40-character commit hash.');
  let parsed;
  try { parsed = new URL(apiBaseUrl); } catch { throw new RenderDeployError('configuration', 'RENDER_API_BASE_URL is invalid.'); }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'web-lot-chuot-api-dev.onrender.com' || parsed.username || parsed.password) {
    throw new RenderDeployError('configuration', 'RENDER_API_BASE_URL does not match the approved Dev API origin.');
  }
  return { apiKey: apiKey.trim(), serviceId, commit: commit.toLowerCase(), apiBaseUrl: parsed.origin };
}

async function jsonRequest({ fetcher, url, method = 'GET', apiKey, body, stage, timeoutMs = REQUEST_TIMEOUT_MS }) {
  let response;
  try {
    response = await fetcher(url, {
      method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
    });
  } catch {
    throw new RenderDeployError(stage, 'Render API request failed before an HTTP response or timed out.');
  }
  if (!response.ok) throw new RenderDeployError(stage, `Render API returned HTTP ${response.status}.`);
  try {
    const payload = await response.json();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('invalid response');
    return payload;
  } catch {
    throw new RenderDeployError(stage, 'Render API returned an invalid JSON response.');
  }
}

function assertAutoDeployDisabled(service) {
  const trigger = service?.autoDeployTrigger;
  const legacyValue = service?.autoDeploy;
  if (trigger !== 'off' && !(trigger === undefined && legacyValue === 'no')) {
    throw new RenderDeployError('service-configuration', 'Render auto-deploy must be off before the API deployment can proceed.');
  }
}

function exactCommit(deploy, expectedSha, stage) {
  const actual = deploy?.commit?.id;
  if (typeof actual !== 'string' || !/^[a-f0-9]{40}$/i.test(actual) || actual.toLowerCase() !== expectedSha) {
    throw new RenderDeployError(stage, 'Render deployment commit does not match GITHUB_SHA.');
  }
}

async function checkEndpoint({ fetcher, url, statusValue, timeoutMs }) {
  let response;
  try { response = await fetcher(url, { method: 'GET', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) }); }
  catch { return false; }
  if (!response.ok) return false;
  try {
    const body = await response.json();
    return body?.data?.status === statusValue;
  } catch { return false; }
}

async function verifyHealth({ fetcher, apiBaseUrl, readinessTimeoutMs, readinessPollIntervalMs, now, sleep, logger }) {
  const checks = [
    { path: '/api/v1/health', status: 'ok', label: 'health' },
    { path: '/api/v1/health/ready', status: 'ready', label: 'readiness' },
  ];
  const deadline = now() + readinessTimeoutMs;
  for (const check of checks) {
    while (true) {
      const remaining = deadline - now();
      if (remaining <= 0) throw new RenderDeployError(check.label, `Timed out waiting for Render ${check.label}.`);
      const ok = await checkEndpoint({
        fetcher,
        url: `${apiBaseUrl}${check.path}`,
        statusValue: check.status,
        timeoutMs: Math.min(REQUEST_TIMEOUT_MS, remaining),
      });
      if (ok) {
        logger.log(`Render ${check.label} verified.`);
        break;
      }
      await sleep(Math.min(readinessPollIntervalMs, remaining));
    }
  }
}

export async function deployRender({
  apiKey,
  serviceId,
  commit,
  apiBaseUrl = DEFAULT_API_BASE_URL,
  fetcher = fetch,
  timeoutMs = 30 * 60 * 1000,
  pollIntervalMs = 10_000,
  readinessTimeoutMs = 90_000,
  readinessPollIntervalMs = 5_000,
  now = Date.now,
  sleep = (durationMs) => new Promise((resolveSleep) => setTimeout(resolveSleep, durationMs)),
  logger = console,
}) {
  const config = validateConfig({ apiKey, serviceId, commit, apiBaseUrl });
  for (const [value, label] of [[timeoutMs, 'deployment'], [pollIntervalMs, 'deployment poll'], [readinessTimeoutMs, 'readiness'], [readinessPollIntervalMs, 'readiness poll']]) {
    if (!Number.isFinite(value) || value <= 0) throw new RenderDeployError('configuration', `Render ${label} timeout must be positive.`);
  }

  const serviceUrl = `${RENDER_API_ORIGIN}/services/${encodeURIComponent(config.serviceId)}`;
  const service = await jsonRequest({ fetcher, url: serviceUrl, apiKey: config.apiKey, stage: 'service-configuration' });
  assertAutoDeployDisabled(service);

  const created = await jsonRequest({
    fetcher,
    url: `${serviceUrl}/deploys`,
    method: 'POST',
    apiKey: config.apiKey,
    body: { commitId: config.commit },
    stage: 'create-deployment',
  });
  if (typeof created.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(created.id)) {
    throw new RenderDeployError('create-deployment', 'Render did not return a valid deployment ID.');
  }
  exactCommit(created, config.commit, 'create-deployment');
  let status = created.status;
  const deadline = now() + timeoutMs;
  logger.log(`Render deployment accepted: id=${created.id} status=${status}.`);

  while (status !== 'live') {
    if (FAILED_STATUSES.has(status)) throw new RenderDeployError('deployment-status', `Render deployment ended with status=${status}.`);
    if (!PENDING_STATUSES.has(status)) throw new RenderDeployError('deployment-status', 'Render returned an unknown deployment status.');
    const remaining = deadline - now();
    if (remaining <= 0) throw new RenderDeployError('deployment-status', `Timed out waiting for Render deployment; last status=${status}.`);
    await sleep(Math.min(pollIntervalMs, remaining));
    const current = await jsonRequest({
      fetcher,
      url: `${serviceUrl}/deploys/${encodeURIComponent(created.id)}`,
      apiKey: config.apiKey,
      stage: 'deployment-status',
      timeoutMs: Math.min(REQUEST_TIMEOUT_MS, Math.max(1, deadline - now())),
    });
    if (current.id !== created.id) throw new RenderDeployError('deployment-status', 'Render returned a different deployment ID.');
    exactCommit(current, config.commit, 'deployment-status');
    status = current.status;
  }

  await verifyHealth({ fetcher, apiBaseUrl: config.apiBaseUrl, readinessTimeoutMs, readinessPollIntervalMs, now, sleep, logger });
  return { deploymentId: created.id, commit: config.commit, status: 'live', health: 'passed', readiness: 'passed' };
}

function writeOutputs(result) {
  if (!process.env.GITHUB_OUTPUT) return;
  appendFileSync(process.env.GITHUB_OUTPUT, [
    `deployment_id=${result.deploymentId}`,
    `commit_sha=${result.commit}`,
    `deployment_status=${result.status}`,
    `health=${result.health}`,
    `readiness=${result.readiness}`,
  ].join('\n') + '\n');
}

async function runFromGitHubActions() {
  try {
    const result = await deployRender({
      apiKey: process.env.RENDER_API_KEY,
      serviceId: process.env.RENDER_SERVICE_ID,
      commit: process.env.GITHUB_SHA,
      apiBaseUrl: process.env.RENDER_API_BASE_URL ?? DEFAULT_API_BASE_URL,
      timeoutMs: Number(process.env.RENDER_DEPLOY_TIMEOUT_MS ?? 30 * 60 * 1000),
      readinessTimeoutMs: Number(process.env.RENDER_READINESS_TIMEOUT_MS ?? 90_000),
    });
    writeOutputs(result);
  } catch (error) {
    const stage = error instanceof RenderDeployError ? error.stage : 'workflow-output';
    const message = error instanceof RenderDeployError ? error.message : 'Unexpected Render deployment error; response and credential details were suppressed.';
    console.error(`Render Backend deployment failed at stage=${stage}: ${message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) void runFromGitHubActions();
