import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyCloudflareDeployment, CloudflareVerifyError } from './verify-cloudflare-deployment.mjs';

const accountId = 'a'.repeat(32);
const apiToken = 'fake-cloudflare-token-for-unit-tests';
const expectedSha = 'b'.repeat(40);
const deploymentId = '11111111-1111-4111-8111-111111111111';
const versionId = '22222222-2222-4222-8222-222222222222';
const workerName = 'web-lot-chuot-customer-dev';
const logger = { log() {} };

function response(deployments, status = 200, success = true) {
  return { ok: status >= 200 && status < 300, status, json: async () => ({ success, result: { deployments } }) };
}

function deployment(message = `source-sha:${expectedSha}`, createdOn = '2026-12-18T00:00:01.000Z') {
  return {
    id: deploymentId,
    created_on: createdOn,
    annotations: { workers_message: message },
    versions: [{ version_id: versionId, percentage: 100 }],
  };
}

test('requires a Cloudflare API token, account ID, Worker name, and full source SHA', async () => {
  await assert.rejects(verifyCloudflareDeployment({ accountId, apiToken: '', workerName, expectedSha }), /CLOUDFLARE_API_TOKEN is missing/);
  await assert.rejects(verifyCloudflareDeployment({ accountId: '', apiToken, workerName, expectedSha }), /CLOUDFLARE_ACCOUNT_ID is missing/);
  await assert.rejects(verifyCloudflareDeployment({ accountId, apiToken, workerName, expectedSha: 'abc' }), /full 40-character/);
});

test('returns the verified deployment and version only for the exact SHA and 100% traffic', async () => {
  let calls = 0;
  const result = await verifyCloudflareDeployment({
    accountId, apiToken, workerName, expectedSha,
    deploymentStartedAt: '2026-12-18T00:00:00.000Z',
    fetcher: async (url, options) => {
      calls += 1;
      assert.match(url, new RegExp(`/workers/scripts/${workerName}/deployments$`));
      assert.equal(options.headers.Authorization, `Bearer ${apiToken}`);
      return response([deployment()]);
    },
    logger,
  });
  assert.deepEqual(result, { workerName, deploymentId, versionId, commit: expectedSha, status: 'deployed' });
  assert.equal(calls, 1);
});

test('waits for provider propagation, but rejects a stale deployment, wrong SHA, partial traffic, and old deployment', async () => {
  let now = Date.parse('2026-12-18T00:00:00.000Z');
  let calls = 0;
  const deploymentDate = '2026-12-18T00:00:01.000Z';
  const result = await verifyCloudflareDeployment({
    accountId, apiToken, workerName, expectedSha,
    deploymentStartedAt: '2026-12-18T00:00:00.000Z', timeoutMs: 30, pollIntervalMs: 10,
    now: () => now,
    sleep: async (duration) => { now += duration; },
    fetcher: async () => {
      calls += 1;
      if (calls < 2) return response([
        deployment(`source-sha:${'c'.repeat(40)}`, deploymentDate),
        { ...deployment(undefined, deploymentDate), versions: [{ version_id: versionId, percentage: 50 }, { version_id: '33333333-3333-4333-8333-333333333333', percentage: 50 }] },
        deployment(`source-sha:${expectedSha}`, '2026-12-17T23:59:59.000Z'),
      ]);
      return response([deployment(`source-sha:${expectedSha}`, deploymentDate)]);
    },
    logger,
  });
  assert.equal(result.commit, expectedSha);
  assert.equal(calls, 2);
});

test('fails safely on provider errors and timeout without exposing the token or response body', async () => {
  const privateBody = `secret=${apiToken}`;
  await assert.rejects(verifyCloudflareDeployment({
    accountId, apiToken, workerName, expectedSha,
    fetcher: async () => ({ ok: false, status: 403, json: async () => ({ message: privateBody }) }), logger,
  }), (error) => {
    assert.equal(error instanceof CloudflareVerifyError, true);
    assert.match(error.message, /HTTP 403/);
    assert.equal(error.message.includes(apiToken), false);
    assert.equal(error.message.includes(privateBody), false);
    return true;
  });

  let now = 0;
  await assert.rejects(verifyCloudflareDeployment({
    accountId, apiToken, workerName, expectedSha, timeoutMs: 10, pollIntervalMs: 10,
    now: () => now, sleep: async (ms) => { now += ms; },
    fetcher: async () => response([]), logger,
  }), /Timed out waiting/);
});
