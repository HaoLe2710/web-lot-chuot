import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './security-tests',
  testMatch: '**/*.playwright.ts',
  fullyParallel: true,
  reporter: 'list',
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:3011',
    browserName: 'chromium',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: {
    command: 'pnpm --filter @pod/admin exec next dev --hostname 127.0.0.1 --port 3011',
    url: 'http://127.0.0.1:3011/login',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
