import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { verifyWorkerArtifact } from './verify-worker-artifact.mjs';

const sha = 'a'.repeat(40);
const api = 'https://web-lot-chuot-api-dev.onrender.com';
const site = 'https://web-lot-chuot-customer-dev.lengochao123-27102004.workers.dev';

function createArtifact(target, overrides = {}) {
  const appDirectory = mkdtempSync(join(tmpdir(), `pod-${target}-artifact-`));
  const server = join(appDirectory, 'dist', 'server');
  const client = join(appDirectory, 'dist', 'client');
  mkdirSync(server, { recursive: true });
  mkdirSync(client, { recursive: true });
  const name = target === 'admin' ? 'web-lot-chuot-admin-dev' : 'web-lot-chuot-customer-dev';
  const config = {
    name,
    workers_dev: true,
    compatibility_flags: ['nodejs_compat'],
    main: 'index.js',
    assets: { directory: '../client', binding: 'ASSETS' },
    vars: target === 'admin' ? { API_BASE_URL: api } : {},
    ...overrides,
  };
  writeFileSync(join(server, 'wrangler.json'), JSON.stringify(config));
  writeFileSync(join(server, 'index.js'), 'export default {};');
  if (target === 'customer') writeFileSync(join(server, 'bundle.js'), `${api} ${site}`);
  return appDirectory;
}

test('verifies the Customer Worker name, bindings, checked-out SHA, and build-time API/site URLs', () => {
  const appDirectory = createArtifact('customer');
  try {
    const result = verifyWorkerArtifact({ target: 'customer', expectedSha: sha, checkedOutSha: sha, appDirectory, expectedApiBaseUrl: api, expectedSiteUrl: site });
    assert.equal(result.workerName, 'web-lot-chuot-customer-dev');
    assert.equal(result.sourceSha, sha);
  } finally { rmSync(appDirectory, { recursive: true, force: true }); }
});

test('verifies Admin runtime binding and refuses a different source commit or Worker name', () => {
  const appDirectory = createArtifact('admin');
  try {
    assert.equal(verifyWorkerArtifact({ target: 'admin', expectedSha: sha, checkedOutSha: sha, appDirectory, expectedApiBaseUrl: api }).workerName, 'web-lot-chuot-admin-dev');
    assert.throws(() => verifyWorkerArtifact({ target: 'admin', expectedSha: sha, checkedOutSha: 'b'.repeat(40), appDirectory }), /checked-out GITHUB_SHA/);
    const wrongName = createArtifact('admin', { name: 'another-worker' });
    try { assert.throws(() => verifyWorkerArtifact({ target: 'admin', expectedSha: sha, checkedOutSha: sha, appDirectory: wrongName }), /Worker name/); }
    finally { rmSync(wrongName, { recursive: true, force: true }); }
  } finally { rmSync(appDirectory, { recursive: true, force: true }); }
});

test('fails if the Customer API origin was not embedded in the server artifact', () => {
  const appDirectory = createArtifact('customer');
  try {
    writeFileSync(join(appDirectory, 'dist', 'server', 'bundle.js'), site);
    assert.throws(() => verifyWorkerArtifact({ target: 'customer', expectedSha: sha, checkedOutSha: sha, appDirectory, expectedApiBaseUrl: api, expectedSiteUrl: site }), /NEXT_PUBLIC_API_BASE_URL/);
  } finally { rmSync(appDirectory, { recursive: true, force: true }); }
});
