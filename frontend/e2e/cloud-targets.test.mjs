import assert from 'node:assert/strict';
import test from 'node:test';
import {
  missingAdminCredentialVariables,
  resolveCloudTargets,
  sanitizeDiagnosticText,
  verifyConfiguredAppApiUrls,
} from './cloud-targets.mjs';

const validEnv = {
  E2E_CLOUD_API_URL: 'https://web-lot-chuot-api-dev.hostless.invalid/api/v1',
  E2E_CLOUD_CUSTOMER_URL: 'https://dev--customer-test.netlify.app',
  E2E_CLOUD_ADMIN_URL: 'https://dev--admin-test.netlify.app',
};

test('cloud target resolution reports every missing explicit deployment URL', () => {
  const result = resolveCloudTargets({});
  assert.equal(result.targets, null);
  assert.deepEqual(result.missing, [
    'E2E_CLOUD_API_URL',
    'E2E_CLOUD_CUSTOMER_URL',
    'E2E_CLOUD_ADMIN_URL',
  ]);
  assert.equal(result.blockers.length, 3);
});

test('cloud target resolution accepts explicit Hostless and Netlify dev branch origins', () => {
  const result = resolveCloudTargets(validEnv);
  assert.deepEqual(result.blockers, []);
  assert.deepEqual(result.targets, {
    apiBaseUrl: 'https://web-lot-chuot-api-dev.hostless.invalid/api/v1',
    apiOrigin: 'https://web-lot-chuot-api-dev.hostless.invalid',
    customerOrigin: 'https://dev--customer-test.netlify.app',
    adminOrigin: 'https://dev--admin-test.netlify.app',
  });
});

test('cloud target resolution accepts a configured custom dev branch subdomain', () => {
  const result = resolveCloudTargets({
    ...validEnv,
    E2E_CLOUD_CUSTOMER_URL: 'https://dev.customer.example.com',
    E2E_CLOUD_ADMIN_URL: 'https://dev.admin.example.com',
  });
  assert.deepEqual(result.blockers, []);
});

test('cloud target resolution rejects production Netlify URLs and an unrelated API', () => {
  const result = resolveCloudTargets({
    ...validEnv,
    E2E_CLOUD_API_URL: 'https://api-production.example.invalid',
    E2E_CLOUD_CUSTOMER_URL: 'https://customer-site.netlify.app',
  });
  assert.equal(result.targets, null);
  assert.ok(result.blockers.some((message) => message.includes('Hostless Dev app')));
  assert.ok(result.blockers.some((message) => message.includes('dev branch deploy')));
});

test('cloud target resolution rejects insecure URLs and secret-bearing URLs', () => {
  const result = resolveCloudTargets({
    ...validEnv,
    E2E_CLOUD_CUSTOMER_URL: 'http://dev--customer-test.netlify.app?token=hidden',
  });
  assert.equal(result.targets, null);
  assert.ok(result.blockers.some((message) => message.includes('HTTPS')));
  assert.ok(result.blockers.some((message) => message.includes('credentials, query parameters')));
});

test('admin credential validation reports variable names without reading values', () => {
  assert.deepEqual(missingAdminCredentialVariables({}), [
    'E2E_CLOUD_ADMIN_EMAIL',
    'E2E_CLOUD_ADMIN_PASSWORD',
  ]);
});

test('deployed Customer and Admin API URL confirmations must match the explicit Hostless Dev API', () => {
  const apiOrigin = 'https://web-lot-chuot-api-dev.hostless.invalid';
  const matching = verifyConfiguredAppApiUrls({
    E2E_CLOUD_CUSTOMER_API_URL: `${apiOrigin}/api/v1`,
    E2E_CLOUD_ADMIN_API_URL: apiOrigin,
  }, apiOrigin);
  assert.equal(matching.matches, true);
  assert.deepEqual(matching.blockers, []);

  const mismatched = verifyConfiguredAppApiUrls({
    E2E_CLOUD_CUSTOMER_API_URL: 'https://web-lot-chuot-api-dev.hostless.invalid',
    E2E_CLOUD_ADMIN_API_URL: 'https://api-production.example.invalid',
  }, apiOrigin);
  assert.equal(mismatched.matches, false);
  assert.ok(mismatched.blockers.some((message) => message.includes('does not match the explicit Hostless Dev API origin')));

  const missing = verifyConfiguredAppApiUrls({}, apiOrigin);
  assert.deepEqual(missing.missing, ['E2E_CLOUD_CUSTOMER_API_URL', 'E2E_CLOUD_ADMIN_API_URL']);
  assert.equal(missing.matches, false);
});

test('diagnostic sanitization removes credentials, JWTs, and URL query strings', () => {
  const result = sanitizeDiagnosticText(
    'password=hunter2 https://example.invalid/api?token=hidden Bearer abc.def.ghi eyJabc.def.ghi',
    ['hunter2'],
  );
  assert.ok(!result.includes('hunter2'));
  assert.ok(!result.includes('token=hidden'));
  assert.ok(!result.includes('abc.def.ghi'));
  assert.ok(!result.includes('eyJabc'));
});
