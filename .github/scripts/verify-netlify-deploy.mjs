import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const NETLIFY_API_BASE_URL = 'https://api.netlify.com/api/v1';
const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;
const DEFAULT_POLL_INTERVAL_MS = 5 * 1000;
const SHA_PATTERN = /^[0-9a-f]{40}$/i;

function requiredString(value, name) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Netlify deploy verification is BLOCKED: ${name} is missing or empty.`);
  }
  return value.trim();
}

function positiveInteger(value, name, fallback) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return parsed;
}

function validateSha(value, name) {
  const sha = requiredString(value, name);
  if (!SHA_PATTERN.test(sha)) throw new Error(`${name} must be a 40-character commit SHA.`);
  return sha.toLowerCase();
}

function deploymentIsPublished(deployment) {
  return deployment?.published === true || (
    typeof deployment?.published_at === 'string' && deployment.published_at.trim() !== ''
  );
}

function deploymentMatches(deployment, expectedSha, expectedBranch) {
  return deployment &&
    typeof deployment === 'object' &&
    typeof deployment.commit_ref === 'string' &&
    deployment.commit_ref.toLowerCase() === expectedSha &&
    deployment.branch === expectedBranch;
}

async function listSiteDeploys({ token, siteId, branch, fetcher }) {
  const url = new URL(`${NETLIFY_API_BASE_URL}/sites/${encodeURIComponent(siteId)}/deploys`);
  url.searchParams.set('branch', branch);
  url.searchParams.set('per_page', '25');

  let response;
  try {
    response = await fetcher(url, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    throw new Error('Netlify deploy verification could not reach the Netlify API.');
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error(`Netlify deploy verification is BLOCKED: Netlify API authorization was rejected (HTTP ${response.status}).`);
    }
    throw new Error(`Netlify deploy verification failed while reading deploys (HTTP ${response.status}).`);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error('Netlify deploy verification received invalid JSON from the API.');
  }

  if (!Array.isArray(payload)) {
    throw new Error('Netlify deploy verification received an invalid deploy list.');
  }
  return payload;
}

export async function waitForNetlifyDeployment({
  token,
  siteId,
  expectedSha,
  expectedBranch = 'dev',
  timeoutMs = DEFAULT_TIMEOUT_MS,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  fetcher = fetch,
  sleep = (duration) => new Promise((resolveSleep) => setTimeout(resolveSleep, duration)),
  now = () => Date.now(),
}) {
  const apiToken = requiredString(token, 'NETLIFY_AUTH_TOKEN');
  const targetSiteId = requiredString(siteId, 'NETLIFY_SITE_ID');
  const commitSha = validateSha(expectedSha, 'NETLIFY_EXPECTED_COMMIT_SHA');
  const branch = requiredString(expectedBranch, 'NETLIFY_EXPECTED_BRANCH');

  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) throw new Error('Netlify deploy timeout must be positive.');
  if (!Number.isInteger(pollIntervalMs) || pollIntervalMs <= 0) throw new Error('Netlify deploy poll interval must be positive.');

  const deadline = now() + timeoutMs;
  let lastMatchingDeployment;

  while (true) {
    const deploys = await listSiteDeploys({
      token: apiToken,
      siteId: targetSiteId,
      branch,
      fetcher,
    });
    lastMatchingDeployment = deploys.find((deployment) => deploymentMatches(deployment, commitSha, branch));

    if (lastMatchingDeployment) {
      const state = typeof lastMatchingDeployment.state === 'string'
        ? lastMatchingDeployment.state.toLowerCase()
        : 'unknown';
      if (state === 'error' || state === 'failed') {
        throw new Error(`Netlify deploy for ${commitSha} failed (state=${state}).`);
      }
      if (state === 'ready' && deploymentIsPublished(lastMatchingDeployment)) {
        return {
          deploymentId: String(lastMatchingDeployment.id ?? ''),
          commitRef: lastMatchingDeployment.commit_ref,
          branch,
          state,
          published: true,
          url: typeof lastMatchingDeployment.ssl_url === 'string'
            ? lastMatchingDeployment.ssl_url
            : typeof lastMatchingDeployment.url === 'string' ? lastMatchingDeployment.url : undefined,
        };
      }
    }

    if (now() >= deadline) {
      const state = lastMatchingDeployment?.state ?? 'not-found';
      throw new Error(`Timed out waiting for Netlify deploy ${commitSha} to become ready and published (last state=${state}).`);
    }
    await sleep(Math.min(pollIntervalMs, Math.max(1, deadline - now())));
  }
}

function writeOutputs(result) {
  const output = [
    `deployment_id=${result.deploymentId}`,
    `commit_sha=${result.commitRef}`,
    `deployment_status=${result.state}`,
    `published=${result.published}`,
    ...(result.url ? [`url=${result.url}`] : []),
  ].join('\n') + '\n';
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
}

async function runFromGitHubActions() {
  try {
    const timeoutMs = positiveInteger(process.env.NETLIFY_DEPLOY_TIMEOUT_MS, 'NETLIFY_DEPLOY_TIMEOUT_MS', DEFAULT_TIMEOUT_MS);
    const pollIntervalMs = positiveInteger(process.env.NETLIFY_DEPLOY_POLL_INTERVAL_MS, 'NETLIFY_DEPLOY_POLL_INTERVAL_MS', DEFAULT_POLL_INTERVAL_MS);
    const result = await waitForNetlifyDeployment({
      token: process.env.NETLIFY_AUTH_TOKEN,
      siteId: process.env.NETLIFY_SITE_ID,
      expectedSha: process.env.NETLIFY_EXPECTED_COMMIT_SHA,
      expectedBranch: process.env.NETLIFY_EXPECTED_BRANCH ?? 'dev',
      timeoutMs,
      pollIntervalMs,
    });
    writeOutputs(result);
    console.log(`Netlify deploy verified: site=${process.env.NETLIFY_SITE_ID} commit=${result.commitRef} state=${result.state} published=${result.published}.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Netlify deploy verification failed.';
    console.error(message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  void runFromGitHubActions();
}
