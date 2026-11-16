import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/database.integration.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
