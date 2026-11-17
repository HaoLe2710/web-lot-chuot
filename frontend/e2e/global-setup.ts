import { execSync } from 'node:child_process';
import { resolve } from 'node:path';

export default function globalSetup(): void {
  if (process.env.POD_DB_TEST_TARGET !== 'development') {
    throw new Error('Set POD_DB_TEST_TARGET=development after confirming the database target before running Playwright.');
  }
  const repositoryRoot = resolve(process.cwd());
  execSync('pnpm --filter @pod/backend exec tsx scripts/catalog-e2e-fixture.ts setup', {
    cwd: repositoryRoot,
    stdio: 'inherit',
    env: { ...process.env },
  });
}
