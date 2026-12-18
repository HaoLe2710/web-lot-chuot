import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyCloudflareDeployment, CloudflareVerifyError } from './verify-cloudflare-deployment.mjs';

const accountId = 'a'.repeat(32);
const apiToken = 'fake-cloudflare-token-for-unit-tests';
const expectedSha = 'b'.repeat(40);
const otherSha = 'c'.repeat(40);
const deploymentId = '11111111-1111-4111-8111-111111111111';
const versionId = '22222222-2222-4222-8222-222222222222';
const workerName = 'web-lot-chuot-customer-dev';
const logger = { log() {} };

function response(result, status = 200, success = true) {
  return { ok: status >= 200 && status < 300, status, json: async () => ({ success, result }) };
}

function deployment({
  message = `source-sha:${expectedSha}`,
  createdOn = '2026-12-18T00:00:01.000Z',
  versions = [{ version_id: versionId, percentage: 100 }],
  annotations = { 'workers/message': message, 'workers/triggered_by': 'upload' },
} = {}) {
  return { id: deploymentId, created_on: createdOn, annotations, versions };
}

function versionMetadata({
  id = versionId,
  message = `source-sha:${expectedSha}`,
  sourceSha = expectedSha,
  annotations = { 'workers/message': message, 'workers/triggered_by': 'upload' },
} = {}) {
  return {
    id,
    annotations,
    bindings: [{ name: 'SOURCE_COMMIT_SHA', type: 'plain_text', text: sourceSha }],
    env: { SOURCE_COMMIT_SHA: { type: 'plain_text', text: sourceSha } },
  };
}

function deploymentResponse(deployments) {
  return response({ deployments });
}

function versionResponse(version) {
  return response(version);
}

function tinyClock() {
  let now = 0;
  return {
    now: () => now,
    sleep: async (duration) => { now += duration; },
  };
}

test('requires a Cloudflare API token, account ID, Worker name, and full source SHA', async () => {
  await assert.rejects(verifyCloudflareDeployment({ accountId, apiToken: '', workerName, expectedSha }), /CLOUDFLARE_API_TOKEN is missing/);
  await assert.rejects(verifyCloudflareDeployment({ accountId: '', apiToken, workerName, expectedSha }), /CLOUDFLARE_ACCOUNT_ID is missing/);
  await assert.rejects(verifyCloudflareDeployment({ accountId, apiToken, workerName, expectedSha: 'abc' }), /full 40-character/);
});

test('verifies the active REST deployment, exact version metadata, binding SHA, and 100% traffic', async () => {
  let deploymentCalls = 0;
  let versionCalls = 0;
  const result = await verifyCloudflareDeployment({
    accountId, apiToken, workerName, expectedSha,
    deploymentStartedAt: '2026-12-18T00:00:00.000Z',
    fetcher: async (url, options) => {
      assert.equal(options.headers.Authorization, `Bearer ${apiToken}`);
      if (url.endsWith(`/workers/scripts/${workerName}/deployments`)) {
        deploymentCalls += 1;
        return deploymentResponse([deployment()]);
      }
      assert.ok(url.endsWith(`/workers/workers/${workerName}/versions/${versionId}`));
      versionCalls += 1;
      return versionResponse(versionMetadata());
    },
    logger,
  });
  assert.deepEqual(result, {
    workerName,
    deploymentId,
    versionId,
    commit: expectedSha,
    status: 'deployed',
    sourceCommitBindingVerified: true,
  });
  assert.equal(deploymentCalls, 1);
  assert.equal(versionCalls, 1);
});

test('waits for provider propagation before validating the active version metadata', async () => {
  const clock = tinyClock();
  let deploymentCalls = 0;
  let versionCalls = 0;
  const result = await verifyCloudflareDeployment({
    accountId, apiToken, workerName, expectedSha,
    deploymentStartedAt: '2026-12-18T00:00:00.000Z', timeoutMs: 30, pollIntervalMs: 10,
    now: clock.now, sleep: clock.sleep,
    fetcher: async (url) => {
      if (url.endsWith(`/workers/scripts/${workerName}/deployments`)) {
        deploymentCalls += 1;
        return deploymentResponse(deploymentCalls === 1 ? [] : [deployment()]);
      }
      versionCalls += 1;
      return versionResponse(versionMetadata());
    },
    logger,
  });
  assert.equal(result.commit, expectedSha);
  assert.equal(result.sourceCommitBindingVerified, true);
  assert.equal(deploymentCalls, 2);
  assert.equal(versionCalls, 1);
});

test('rejects a wrong active SHA and never falls back to a historical matching deployment', async () => {
  const clock = tinyClock();
  let calls = 0;
  let versionCalls = 0;
  await assert.rejects(verifyCloudflareDeployment({
    accountId, apiToken, workerName, expectedSha, timeoutMs: 10, pollIntervalMs: 10,
    now: clock.now, sleep: clock.sleep,
    fetcher: async (url) => {
      if (url.endsWith(`/workers/scripts/${workerName}/deployments`)) {
        calls += 1;
        return deploymentResponse([
          deployment({ message: `source-sha:${otherSha}`, createdOn: '2026-12-18T00:00:02.000Z' }),
          deployment({ message: `source-sha:${expectedSha}`, createdOn: '2026-12-18T00:00:01.000Z' }),
        ]);
      }
      versionCalls += 1;
      return versionResponse(versionMetadata());
    },
    logger,
  }), /Timed out waiting for a 100% deployment matching source SHA/);
  assert.equal(calls, 2);
  assert.equal(versionCalls, 0);
});

test('rejects an active deployment created before the current deployment window', async () => {
  const clock = tinyClock();
  let versionCalls = 0;
  await assert.rejects(verifyCloudflareDeployment({
    accountId, apiToken, workerName, expectedSha,
    deploymentStartedAt: '2026-12-18T00:00:02.000Z', timeoutMs: 10, pollIntervalMs: 10,
    now: clock.now, sleep: clock.sleep,
    fetcher: async (url) => {
      if (url.endsWith(`/workers/scripts/${workerName}/deployments`)) return deploymentResponse([deployment()]);
      versionCalls += 1;
      return versionResponse(versionMetadata());
    },
    logger,
  }), /Timed out waiting/);
  assert.equal(versionCalls, 0);
});

test('rejects missing REST annotations and the obsolete workers_message fixture key', async () => {
  for (const annotations of [
    null,
    { 'workers/triggered_by': 'upload' },
    { workers_message: `source-sha:${expectedSha}`, 'workers/triggered_by': 'upload' },
  ]) {
    const clock = tinyClock();
    let versionCalls = 0;
    await assert.rejects(verifyCloudflareDeployment({
      accountId, apiToken, workerName, expectedSha, timeoutMs: 10, pollIntervalMs: 10,
      now: clock.now, sleep: clock.sleep,
      fetcher: async (url) => {
        if (url.endsWith(`/workers/scripts/${workerName}/deployments`)) {
          return deploymentResponse([deployment({ annotations })]);
        }
        versionCalls += 1;
        return versionResponse(versionMetadata());
      },
      logger,
    }), /Timed out waiting/);
    assert.equal(versionCalls, 0);
  }
});

test('rejects a deployment that does not route 100% of traffic to exactly one version', async () => {
  const clock = tinyClock();
  let versionCalls = 0;
  await assert.rejects(verifyCloudflareDeployment({
    accountId, apiToken, workerName, expectedSha, timeoutMs: 10, pollIntervalMs: 10,
    now: clock.now, sleep: clock.sleep,
    fetcher: async (url) => {
      if (url.endsWith(`/workers/scripts/${workerName}/deployments`)) {
        return deploymentResponse([deployment({ versions: [
          { version_id: versionId, percentage: 50 },
          { version_id: '33333333-3333-4333-8333-333333333333', percentage: 50 },
        ] })]);
      }
      versionCalls += 1;
      return versionResponse(versionMetadata());
    },
    logger,
  }), /Timed out waiting/);
  assert.equal(versionCalls, 0);
});

test('rejects version metadata with a wrong annotation, version ID, or source SHA binding', async (t) => {
  const invalidVersions = [
    ['wrong version annotation', versionMetadata({ message: `source-sha:${otherSha}` })],
    ['wrong version ID', versionMetadata({ id: '44444444-4444-4444-8444-444444444444' })],
    ['wrong source binding SHA', versionMetadata({ sourceSha: otherSha })],
    ['missing source binding', { id: versionId, annotations: { 'workers/message': `source-sha:${expectedSha}` }, bindings: [] }],
  ];
  for (const [name, invalidVersion] of invalidVersions) {
    await t.test(name, async () => {
      const clock = tinyClock();
      await assert.rejects(verifyCloudflareDeployment({
        accountId, apiToken, workerName, expectedSha, timeoutMs: 10, pollIntervalMs: 10,
        now: clock.now, sleep: clock.sleep,
        fetcher: async (url) => url.endsWith(`/workers/scripts/${workerName}/deployments`)
          ? deploymentResponse([deployment()])
          : versionResponse(invalidVersion),
        logger,
      }), /Timed out waiting/);
    });
  }
});

test('fails safely on provider errors and timeout without exposing the token or response body', async () => {
  const privateBody = `secret=${apiToken}`;
  await assert.rejects(verifyCloudflareDeployment({
    accountId, apiToken, workerName, expectedSha,
    fetcher: async () => response({ message: privateBody }, 403, false), logger,
  }), (error) => {
    assert.equal(error instanceof CloudflareVerifyError, true);
    assert.match(error.message, /HTTP 403/);
    assert.equal(error.message.includes(apiToken), false);
    assert.equal(error.message.includes(privateBody), false);
    return true;
  });

  await assert.rejects(verifyCloudflareDeployment({
    accountId, apiToken, workerName, expectedSha,
    fetcher: async (url) => url.endsWith(`/workers/scripts/${workerName}/deployments`)
      ? deploymentResponse([deployment()])
      : response({ message: privateBody }, 403, false),
    logger,
  }), (error) => {
    assert.equal(error.message.includes(apiToken), false);
    assert.equal(error.message.includes(privateBody), false);
    return true;
  });

  const clock = tinyClock();
  await assert.rejects(verifyCloudflareDeployment({
    accountId, apiToken, workerName, expectedSha, timeoutMs: 10, pollIntervalMs: 10,
    now: clock.now, sleep: clock.sleep,
    fetcher: async () => deploymentResponse([]), logger,
  }), /Timed out waiting/);
});
