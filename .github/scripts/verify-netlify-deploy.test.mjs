import assert from 'node:assert/strict';
import test from 'node:test';
import { waitForNetlifyDeployment } from './verify-netlify-deploy.mjs';

const sha = 'a'.repeat(40);

function response(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}

test('polls until the exact branch commit is ready and published', async () => {
  const requests = [];
  const payloads = [
    [{ id: 'old', state: 'ready', branch: 'dev', commit_ref: 'b'.repeat(40), published: true }],
    [{ id: 'target', state: 'building', branch: 'dev', commit_ref: sha, published: false }],
    [{ id: 'target', state: 'ready', branch: 'dev', commit_ref: sha, published: true, ssl_url: 'https://customer.example' }],
  ];
  let index = 0;
  const result = await waitForNetlifyDeployment({
    token: 'token-value',
    siteId: 'site-id',
    expectedSha: sha,
    fetcher: async (url, options) => {
      requests.push({ url: String(url), options });
      return response(payloads[index++]);
    },
    sleep: async () => {},
    now: (() => { let time = 0; return () => time += 1; })(),
    timeoutMs: 100,
    pollIntervalMs: 1,
  });

  assert.deepEqual(result, {
    deploymentId: 'target',
    commitRef: sha,
    branch: 'dev',
    state: 'ready',
    published: true,
    url: 'https://customer.example',
  });
  assert.match(requests[0].url, /sites%2Fsite-id|sites\/site-id/);
  assert.match(requests[0].url, /branch=dev/);
  assert.equal(requests[0].options.headers.Authorization, 'Bearer token-value');
});

test('does not accept a ready but unpublished deployment', async () => {
  let calls = 0;
  await assert.rejects(
    waitForNetlifyDeployment({
      token: 'token-value',
      siteId: 'site-id',
      expectedSha: sha,
      fetcher: async () => {
        calls += 1;
        return response([{ id: 'target', state: 'ready', branch: 'dev', commit_ref: sha, published: false }]);
      },
      sleep: async () => {},
      now: (() => { let time = 0; return () => time += 2; })(),
      timeoutMs: 3,
      pollIntervalMs: 1,
    }),
    /Timed out waiting for Netlify deploy/,
  );
  assert.ok(calls >= 1);
});

test('blocks without the API token and never calls the API', async () => {
  let called = false;
  await assert.rejects(
    waitForNetlifyDeployment({
      token: '',
      siteId: 'site-id',
      expectedSha: sha,
      fetcher: async () => { called = true; return response([]); },
    }),
    /BLOCKED: NETLIFY_AUTH_TOKEN is missing or empty/,
  );
  assert.equal(called, false);
});

test('fails when Netlify reports a deploy error', async () => {
  await assert.rejects(
    waitForNetlifyDeployment({
      token: 'token-value',
      siteId: 'site-id',
      expectedSha: sha,
      fetcher: async () => response([{ id: 'target', state: 'error', branch: 'dev', commit_ref: sha }]),
    }),
    /failed \(state=error\)/,
  );
});

test('does not expose an API token in authorization errors', async () => {
  const token = 'super-secret-token';
  await assert.rejects(
    waitForNetlifyDeployment({
      token,
      siteId: 'site-id',
      expectedSha: sha,
      fetcher: async () => response({ message: 'nope' }, 403),
    }),
    (error) => {
      assert.match(error.message, /authorization was rejected/);
      assert.equal(error.message.includes(token), false);
      return true;
    },
  );
});
