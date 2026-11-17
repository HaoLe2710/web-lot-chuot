import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deployHostlessApp,
  HostlessDeployError,
} from './deploy-hostless-app.mjs';

const token = 'unit-test-token-not-secret';
const commit = 'a'.repeat(40);
const quietLogger = { log() {} };

function response(payload, status = 200, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: async () => payload,
  };
}

test('POSTs the exact GITHUB_SHA and waits until Hostless health-check readiness passes', async () => {
  const requests = [];
  let time = 0;
  let pollCount = 0;
  const fetcher = async (url, options) => {
    requests.push({ url, options });
    if (options.method === 'POST') {
      return response({
        started: true,
        outcome: 'started',
        deployment: {
          id: 'deployment-123',
          status: 'DEPLOYMENT_QUEUED',
          gitCommitHash: commit,
        },
      }, 202);
    }

    pollCount += 1;
    return response({
      id: 'deployment-123',
      status: pollCount === 1 ? 'DEPLOYMENT_BUILDING' : 'DEPLOYMENT_SUCCESSFUL',
      gitCommitHash: commit,
    });
  };

  const result = await deployHostlessApp({
    token,
    commit,
    fetcher,
    timeoutMs: 100,
    pollIntervalMs: 10,
    now: () => time,
    sleep: async (durationMs) => { time += durationMs; },
    logger: quietLogger,
  });

  assert.deepEqual(result, {
    deploymentId: 'deployment-123',
    commit,
    status: 'DEPLOYMENT_SUCCESSFUL',
    readiness: 'passed',
  });
  assert.equal(requests.length, 3);
  assert.equal(requests[0].url, 'https://api.hostless.cloud/v1/apps/web-lot-chuot-api-dev/deployments');
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[0].options.headers.Authorization, token);
  assert.deepEqual(JSON.parse(requests[0].options.body), { commit });
  assert.equal(
    requests[1].url,
    'https://api.hostless.cloud/v1/apps/web-lot-chuot-api-dev/deployments/deployment-123',
  );
  assert.equal(requests[1].options.method, 'GET');
  assert.equal(requests[1].options.headers.Authorization, token);
});

test('accepts an already-in-progress deployment of the requested commit', async () => {
  const result = await deployHostlessApp({
    token,
    commit,
    fetcher: async (_url, options) => response({
      outcome: 'already_in_progress',
      deployment: {
        id: 'deployment-existing',
        status: 'DEPLOYMENT_SUCCESSFUL',
        gitCommitHash: commit,
      },
    }, options.method === 'POST' ? 200 : 200),
    logger: quietLogger,
  });

  assert.equal(result.deploymentId, 'deployment-existing');
  assert.equal(result.readiness, 'passed');
});

test('rejects a deployment response for a different commit', async () => {
  await assert.rejects(
    deployHostlessApp({
      token,
      commit,
      fetcher: async () => response({
        outcome: 'started',
        deployment: {
          id: 'deployment-wrong-commit',
          status: 'DEPLOYMENT_QUEUED',
          gitCommitHash: 'b'.repeat(40),
        },
      }, 202),
      logger: quietLogger,
    }),
    (error) => error instanceof HostlessDeployError && /does not match GITHUB_SHA/.test(error.message),
  );
});

test('reports terminal Hostless deployment failures instead of passing on request acceptance', async () => {
  let time = 0;
  await assert.rejects(
    deployHostlessApp({
      token,
      commit,
      fetcher: async (_url, options) => options.method === 'POST'
        ? response({
            outcome: 'started',
            deployment: {
              id: 'deployment-failed',
              status: 'DEPLOYMENT_QUEUED',
              gitCommitHash: commit,
            },
          }, 202)
        : response({ id: 'deployment-failed', status: 'DEPLOYMENT_FAILED', gitCommitHash: commit }),
      timeoutMs: 100,
      pollIntervalMs: 10,
      now: () => time,
      sleep: async (durationMs) => { time += durationMs; },
      logger: quietLogger,
    }),
    (error) => error instanceof HostlessDeployError
      && error.stage === 'deployment-status'
      && /status=DEPLOYMENT_FAILED/.test(error.message),
  );
});

test('times out while a deployment is still queued/building', async () => {
  let time = 0;
  await assert.rejects(
    deployHostlessApp({
      token,
      commit,
      fetcher: async (_url, options) => options.method === 'POST'
        ? response({
            outcome: 'started',
            deployment: { id: 'deployment-slow', status: 'DEPLOYMENT_QUEUED', gitCommitHash: commit },
          }, 202)
        : response({ id: 'deployment-slow', status: 'DEPLOYMENT_BUILDING', gitCommitHash: commit }),
      timeoutMs: 15,
      pollIntervalMs: 10,
      now: () => time,
      sleep: async (durationMs) => { time += durationMs; },
      logger: quietLogger,
    }),
    (error) => error instanceof HostlessDeployError && /Timed out/.test(error.message),
  );
});

test('does not include the token or API error body in failure logs', async () => {
  const privateResponseBody = `authorization=${token}`;
  await assert.rejects(
    deployHostlessApp({
      token,
      commit,
      fetcher: async () => response({ message: privateResponseBody }, 403, {
        'x-request-id': 'hostless-request-123',
      }),
      logger: quietLogger,
    }),
    (error) => {
      assert.equal(error instanceof HostlessDeployError, true);
      assert.match(error.message, /HTTP 403/);
      assert.match(error.message, /hostless-request-123/);
      assert.equal(error.message.includes(token), false);
      assert.equal(error.message.includes(privateResponseBody), false);
      return true;
    },
  );
});

test('suppresses raw network error text and rejects a missing token', async () => {
  await assert.rejects(
    deployHostlessApp({
      token,
      commit,
      fetcher: async () => { throw new Error(`network failure ${token}`); },
      logger: quietLogger,
    }),
    (error) => {
      assert.equal(error.message.includes(token), false);
      assert.match(error.message, /network error or request timeout/);
      return true;
    },
  );

  await assert.rejects(
    deployHostlessApp({ token: '', commit, logger: quietLogger }),
    /HOSTLESS_API_TOKEN is missing or empty\./,
  );
});
