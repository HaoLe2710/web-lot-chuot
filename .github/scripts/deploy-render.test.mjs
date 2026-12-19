import assert from 'node:assert/strict';
import test from 'node:test';
import { deployRender, RenderDeployError } from './deploy-render.mjs';

const apiKey = 'fake-render-key-for-unit-tests';
const serviceId = 'srv-test12345';
const commit = 'a'.repeat(40);
const logger = { log() {} };

function response(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function harness({ service = { autoDeployTrigger: 'off' }, created = {}, current = [], health = [] } = {}) {
  const calls = [];
  let currentIndex = 0;
  let healthIndex = 0;
  return {
    calls,
    fetcher: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith(`/services/${serviceId}`) && options.method === 'GET') return response(service);
      if (url.endsWith(`/services/${serviceId}/deploys`) && options.method === 'POST') return response(created, 201);
      if (url.includes(`/services/${serviceId}/deploys/`)) return response(current[currentIndex++] ?? current.at(-1));
      if (url.endsWith('/api/v1/health')) return response(health[healthIndex++] ?? health.at(-1) ?? { data: { status: 'ok' } });
      if (url.endsWith('/api/v1/health/ready')) return response(health[healthIndex++] ?? health.at(-1) ?? { data: { status: 'ready' } });
      return response({ error: 'unexpected route' }, 404);
    },
  };
}

function validCreated(status = 'queued', actualCommit = commit) {
  return { id: 'dep-test12345', status, commit: { id: actualCommit } };
}

test('requires Render token, service ID, and full exact commit before contacting the API', async () => {
  await assert.rejects(deployRender({ apiKey: '', serviceId, commit, fetcher: async () => { throw new Error('should not run'); } }), /RENDER_API_KEY is missing/);
  await assert.rejects(deployRender({ apiKey, serviceId: '', commit }), /RENDER_SERVICE_ID is missing or invalid/);
  await assert.rejects(deployRender({ apiKey, serviceId, commit: 'abc' }), /full 40-character/);
});

test('deploys the exact commit only with Render auto-deploy off, polls to live, and verifies health/readiness', async () => {
  const fake = harness({
    created: validCreated(),
    current: [validCreated('build_in_progress'), validCreated('live')],
  });
  let now = 0;
  const result = await deployRender({
    apiKey, serviceId, commit, fetcher: fake.fetcher, timeoutMs: 100, pollIntervalMs: 10,
    readinessTimeoutMs: 100, readinessPollIntervalMs: 10, now: () => now,
    sleep: async (ms) => { now += ms; }, logger,
  });
  assert.deepEqual(result, { deploymentId: 'dep-test12345', commit, status: 'live', health: 'passed', readiness: 'passed' });
  const create = fake.calls.find(({ options }) => options.method === 'POST');
  assert.deepEqual(JSON.parse(create.options.body), { commitId: commit });
  assert.equal(create.options.headers.Authorization, `Bearer ${apiKey}`);
});

test('refuses to create deployments while Render auto-deploy is enabled', async () => {
  const fake = harness({ service: { autoDeployTrigger: 'commit', autoDeploy: 'yes' } });
  await assert.rejects(deployRender({ apiKey, serviceId, commit, fetcher: fake.fetcher, logger }),
    (error) => error instanceof RenderDeployError && error.stage === 'service-configuration');
  assert.equal(fake.calls.some(({ options }) => options.method === 'POST'), false);
});

test('rejects a mismatched SHA returned by the create-deploy API', async () => {
  const fake = harness({ created: validCreated('queued', 'b'.repeat(40)) });
  await assert.rejects(deployRender({ apiKey, serviceId, commit, fetcher: fake.fetcher, logger }), /does not match GITHUB_SHA/);
});

test('reports terminal provider failures and deployment timeouts', async () => {
  const failed = harness({ created: validCreated('queued'), current: [validCreated('build_failed')] });
  await assert.rejects(deployRender({ apiKey, serviceId, commit, fetcher: failed.fetcher, logger }), /status=build_failed/);

  const slow = harness({ created: validCreated('queued'), current: [validCreated('queued')] });
  let now = 0;
  await assert.rejects(deployRender({
    apiKey, serviceId, commit, fetcher: slow.fetcher, timeoutMs: 10, pollIntervalMs: 10,
    now: () => now, sleep: async (ms) => { now += ms; }, logger,
  }), /Timed out waiting for Render deployment/);
});

test('suppresses API error bodies, secrets, and raw network errors', async () => {
  const privateBody = `token=${apiKey}`;
  const errorFetcher = async () => response({ message: privateBody }, 403);
  await assert.rejects(deployRender({ apiKey, serviceId, commit, fetcher: errorFetcher, logger }), (error) => {
    assert.match(error.message, /HTTP 403/);
    assert.equal(error.message.includes(apiKey), false);
    assert.equal(error.message.includes(privateBody), false);
    return true;
  });
  await assert.rejects(deployRender({ apiKey, serviceId, commit, fetcher: async () => { throw new Error(privateBody); }, logger }), (error) => {
    assert.equal(error.message.includes(apiKey), false);
    return true;
  });
});

test('retries readiness while unavailable and fails when readiness never becomes healthy', async () => {
  const fake = harness({
    created: validCreated('live'),
    health: [{ data: { status: 'ok' } }, { data: { status: 'ready' } }],
  });
  const success = await deployRender({ apiKey, serviceId, commit, fetcher: fake.fetcher, readinessTimeoutMs: 100, readinessPollIntervalMs: 10, logger });
  assert.equal(success.readiness, 'passed');

  const unavailable = harness({ created: validCreated('live'), health: [{ data: { status: 'ok' } }, { data: { status: 'unready' } }] });
  let now = 0;
  await assert.rejects(deployRender({
    apiKey, serviceId, commit, fetcher: unavailable.fetcher, readinessTimeoutMs: 10, readinessPollIntervalMs: 10,
    now: () => now, sleep: async (ms) => { now += ms; }, logger,
  }), /Timed out waiting for Render readiness/);
});
