import assert from 'node:assert/strict';
import test from 'node:test';
import { postNetlifyBuildHook } from './post-netlify-build-hook.mjs';

const fakeBuildHook = 'https://hooks.example.invalid/netlify-build-hook-test';

test('POSTs the supplied Build Hook URL unchanged and returns the HTTP status', async () => {
  let receivedUrl;
  let receivedOptions;
  const status = await postNetlifyBuildHook(fakeBuildHook, async (url, options) => {
    receivedUrl = url;
    receivedOptions = options;
    return { ok: true, status: 202 };
  });

  assert.equal(receivedUrl, fakeBuildHook);
  assert.deepEqual(receivedOptions, { method: 'POST' });
  assert.equal(status, 202);
});

test('rejects a missing Build Hook secret without making a request', async () => {
  let called = false;
  await assert.rejects(
    postNetlifyBuildHook('', async () => {
      called = true;
      return { ok: true, status: 200 };
    }, 'NETLIFY_CUSTOMER_DEV_HOOK'),
    /NETLIFY_CUSTOMER_DEV_HOOK is missing or empty\./,
  );
  assert.equal(called, false);
});

test('rejects an unsuccessful HTTP response and reports only its status', async () => {
  await assert.rejects(
    postNetlifyBuildHook(fakeBuildHook, async () => ({ ok: false, status: 503 })),
    /HTTP 503/,
  );
});

test('does not echo the Build Hook URL when the request fails', async () => {
  const privateHook = 'https://hooks.example.invalid/private-secret-path';
  await assert.rejects(
    postNetlifyBuildHook(privateHook, async () => {
      throw new Error(`network error for ${privateHook}`);
    }),
    (error) => {
      assert.equal(error.message, 'Build Hook POST failed before an HTTP response was received.');
      assert.equal(error.message.includes(privateHook), false);
      return true;
    },
  );
});
