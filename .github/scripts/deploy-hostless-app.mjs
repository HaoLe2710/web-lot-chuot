import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const API_BASE_URL = 'https://api.hostless.cloud/v1';
const SUCCESS_STATUS = 'DEPLOYMENT_SUCCESSFUL';
const FAILURE_STATUS_PARTS = ['FAIL', 'ERROR', 'CANCEL', 'SUPERSEDE', 'ABORT'];
const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000;
const DEFAULT_POLL_INTERVAL_MS = 10 * 1000;
const REQUEST_TIMEOUT_MS = 30 * 1000;

export class HostlessDeployError extends Error {
  constructor(stage, message) {
    super(message);
    this.name = 'HostlessDeployError';
    this.stage = stage;
  }
}

function safeStatus(value) {
  return typeof value === 'string' && /^[A-Z0-9_]{1,64}$/.test(value)
    ? value
    : 'UNKNOWN';
}

function safeDeploymentId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)
    ? value
    : null;
}

function getRequestId(response) {
  try {
    const requestId = response.headers?.get?.('x-request-id');
    return typeof requestId === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(requestId)
      ? requestId
      : null;
  } catch {
    return null;
  }
}

function deploymentFrom(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const deployment = payload.deployment ?? payload;
  if (!deployment || typeof deployment !== 'object' || Array.isArray(deployment)) return null;
  return deployment;
}

function assertCommitMatches(expectedSha, actualSha, stage) {
  if (typeof actualSha !== 'string' || !/^[a-f0-9]{7,40}$/i.test(actualSha)) {
    throw new HostlessDeployError(stage, 'Hostless did not return a valid deployment commit hash.');
  }

  if (!expectedSha.toLowerCase().startsWith(actualSha.toLowerCase())) {
    throw new HostlessDeployError(stage, 'Hostless deployment commit does not match GITHUB_SHA.');
  }
}

function isFailureStatus(status) {
  return FAILURE_STATUS_PARTS.some((part) => status.includes(part));
}

async function requestJson({ fetcher, token, method, url, body, stage, timeoutMs }) {
  const headers = {
    Authorization: token,
    Accept: 'application/json',
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const options = {
    method,
    headers,
    signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
  };
  if (body !== undefined) options.body = JSON.stringify(body);

  let response;
  try {
    response = await fetcher(url, options);
  } catch {
    throw new HostlessDeployError(
      stage,
      'Hostless API request failed before an HTTP response (network error or request timeout).',
    );
  }

  if (!response.ok) {
    const requestId = getRequestId(response);
    const suffix = requestId ? `; request_id=${requestId}` : '';
    throw new HostlessDeployError(stage, `Hostless API returned HTTP ${response.status}${suffix}.`);
  }

  try {
    const payload = await response.json();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new Error('invalid JSON object');
    }
    return payload;
  } catch {
    throw new HostlessDeployError(stage, 'Hostless API returned an invalid JSON response.');
  }
}

export async function deployHostlessApp({
  token,
  commit,
  appName = 'web-lot-chuot-api-dev',
  fetcher = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  now = Date.now,
  sleep = (durationMs) => new Promise((resolveSleep) => setTimeout(resolveSleep, durationMs)),
  logger = console,
}) {
  if (typeof token !== 'string' || token.trim() === '') {
    throw new HostlessDeployError('configuration', 'HOSTLESS_API_TOKEN is missing or empty.');
  }
  if (typeof commit !== 'string' || !/^[a-f0-9]{40}$/i.test(commit)) {
    throw new HostlessDeployError('configuration', 'GITHUB_SHA must be a full 40-character commit hash.');
  }
  if (typeof appName !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9-]{0,62}$/.test(appName)) {
    throw new HostlessDeployError('configuration', 'HOSTLESS_APP_NAME is invalid.');
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new HostlessDeployError('configuration', 'Hostless deployment timeout must be positive.');
  }
  if (!Number.isFinite(pollIntervalMs) || pollIntervalMs <= 0) {
    throw new HostlessDeployError('configuration', 'Hostless status poll interval must be positive.');
  }

  const expectedSha = commit.toLowerCase();
  const appDeploymentsUrl = `${API_BASE_URL}/apps/${encodeURIComponent(appName)}/deployments`;
  const createResponse = await requestJson({
    fetcher,
    token,
    method: 'POST',
    url: appDeploymentsUrl,
    body: { commit },
    stage: 'create-deployment',
    timeoutMs: REQUEST_TIMEOUT_MS,
  });

  const createdDeployment = deploymentFrom(createResponse);
  const deploymentId = safeDeploymentId(createdDeployment?.id ?? createdDeployment?._id);
  if (!deploymentId) {
    throw new HostlessDeployError('create-deployment', 'Hostless response did not include a valid deployment ID.');
  }
  assertCommitMatches(expectedSha, createdDeployment.gitCommitHash, 'create-deployment');

  const outcome = createResponse.outcome;
  if (outcome !== 'started' && outcome !== 'already_in_progress') {
    throw new HostlessDeployError(
      'create-deployment',
      `Hostless did not accept the deployment request (outcome=${outcome === undefined ? 'unknown' : 'unrecognized'}).`,
    );
  }

  const deploymentUrl = `${appDeploymentsUrl}/${encodeURIComponent(deploymentId)}`;
  let status = safeStatus(createdDeployment.status);
  if (status === 'UNKNOWN') {
    throw new HostlessDeployError('create-deployment', 'Hostless response did not include a valid deployment status.');
  }
  let lastReportedStatus;
  const deadline = now() + timeoutMs;

  logger.log(`Hostless deployment accepted: id=${deploymentId} commit=${commit} status=${status}.`);

  while (true) {
    if (status === SUCCESS_STATUS) {
      logger.log(`Hostless deployment ${deploymentId} succeeded; Hostless health-check readiness passed.`);
      return {
        deploymentId,
        commit,
        status,
        readiness: 'passed',
      };
    }

    if (isFailureStatus(status)) {
      throw new HostlessDeployError(
        'deployment-status',
        `Hostless deployment ${deploymentId} ended unsuccessfully (status=${status}).`,
      );
    }

    if (status !== lastReportedStatus) {
      logger.log(`Hostless deployment ${deploymentId} status=${status}.`);
      lastReportedStatus = status;
    }

    const remainingMs = deadline - now();
    if (remainingMs <= 0) {
      throw new HostlessDeployError(
        'deployment-status',
        `Timed out waiting for Hostless deployment ${deploymentId}; last status=${status}.`,
      );
    }

    await sleep(Math.min(pollIntervalMs, remainingMs));
    const requestRemainingMs = deadline - now();
    if (requestRemainingMs <= 0) {
      throw new HostlessDeployError(
        'deployment-status',
        `Timed out waiting for Hostless deployment ${deploymentId}; last status=${status}.`,
      );
    }

    const statusResponse = await requestJson({
      fetcher,
      token,
      method: 'GET',
      url: deploymentUrl,
      stage: 'deployment-status',
      timeoutMs: Math.min(REQUEST_TIMEOUT_MS, requestRemainingMs),
    });
    const currentDeployment = deploymentFrom(statusResponse);
    if (!currentDeployment) {
      throw new HostlessDeployError('deployment-status', 'Hostless returned an invalid deployment status response.');
    }

    const returnedId = currentDeployment.id ?? currentDeployment._id;
    if (returnedId !== undefined && returnedId !== deploymentId) {
      throw new HostlessDeployError('deployment-status', 'Hostless status response returned a different deployment ID.');
    }
    if (currentDeployment.gitCommitHash !== undefined) {
      assertCommitMatches(expectedSha, currentDeployment.gitCommitHash, 'deployment-status');
    }

    status = safeStatus(currentDeployment.status);
    if (status === 'UNKNOWN') {
      throw new HostlessDeployError('deployment-status', 'Hostless response did not include a valid deployment status.');
    }
  }
}

function writeGitHubOutputs(result) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) return;

  appendFileSync(outputPath, [
    `deployment_id=${result.deploymentId}`,
    `commit_sha=${result.commit}`,
    `deployment_status=${result.status}`,
    `readiness=${result.readiness}`,
  ].join('\n') + '\n');
}

async function runFromGitHubActions() {
  try {
    const timeoutRaw = process.env.HOSTLESS_DEPLOY_TIMEOUT_MS ?? String(DEFAULT_TIMEOUT_MS);
    const timeoutMs = Number(timeoutRaw);
    const result = await deployHostlessApp({
      token: process.env.HOSTLESS_API_TOKEN,
      commit: process.env.HOSTLESS_COMMIT_SHA,
      appName: process.env.HOSTLESS_APP_NAME ?? 'web-lot-chuot-api-dev',
      timeoutMs,
    });
    writeGitHubOutputs(result);
  } catch (error) {
    const stage = error instanceof HostlessDeployError ? error.stage : 'workflow-output';
    const message = error instanceof HostlessDeployError
      ? error.message
      : 'Unexpected Hostless deployment error; response and credential details were suppressed.';
    console.error(`Hostless backend deployment failed at stage=${stage}: ${message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  void runFromGitHubActions();
}
