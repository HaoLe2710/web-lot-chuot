import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

const repositoryRoot = resolve(process.cwd());

export default defineConfig({
  testDir: resolve(repositoryRoot, 'frontend/e2e'),
  testMatch: '**/cloud-catalog.spec.mjs',
  timeout: 240_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  outputDir: resolve(repositoryRoot, 'test-results/cloud-e2e'),
  use: {
    browserName: 'chromium',
    headless: true,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
});
