import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

const repositoryRoot = resolve(process.cwd());
process.env.CATALOG_E2E_FIXTURE_PATH ??= join(tmpdir(), `pod-catalog-e2e-${randomBytes(12).toString('hex')}.json`);
process.env.AUTH_JWT_SECRET ??= randomBytes(48).toString('base64url');

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  globalSetup: './global-setup.ts',
  globalTeardown: './global-teardown.ts',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:3000',
    browserName: 'chromium',
    headless: true,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: [
    {
      command: 'pnpm --filter @pod/backend dev',
      cwd: repositoryRoot,
      url: 'http://127.0.0.1:4000/api/v1/health',
      timeout: 120_000,
      reuseExistingServer: false,
      env: { NODE_ENV: 'development', HOST: '127.0.0.1', PORT: '4000' },
    },
    {
      command: 'pnpm --filter @pod/customer dev',
      cwd: repositoryRoot,
      url: 'http://127.0.0.1:3000/products',
      timeout: 120_000,
      reuseExistingServer: false,
      env: { NODE_ENV: 'development', NEXT_PUBLIC_API_BASE_URL: 'http://127.0.0.1:4000/api/v1', NEXT_PUBLIC_SITE_URL: 'http://127.0.0.1:3000' },
    },
    {
      command: 'pnpm --filter @pod/admin dev',
      cwd: repositoryRoot,
      url: 'http://127.0.0.1:3001/login',
      timeout: 120_000,
      reuseExistingServer: false,
      env: { NODE_ENV: 'development', API_BASE_URL: 'http://127.0.0.1:4000' },
    },
  ],
});
