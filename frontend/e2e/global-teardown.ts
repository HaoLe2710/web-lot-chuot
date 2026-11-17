import { execSync } from 'node:child_process';
import { resolve } from 'node:path';

export default function globalTeardown(): void {
  const repositoryRoot = resolve(process.cwd());
  execSync('pnpm --filter @pod/backend exec tsx scripts/catalog-e2e-fixture.ts cleanup', {
    cwd: repositoryRoot,
    stdio: 'inherit',
    env: { ...process.env },
  });
}
