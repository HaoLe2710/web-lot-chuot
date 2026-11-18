import 'dotenv/config';
import { createDatabaseClient } from '../core/database/client.js';
import { createDrizzleIdentityStore } from '../core/repositories/drizzle-identity-store.js';
import { loadConfig } from '../src/config.js';

const CONFIRMATION = 'SYNC_ADMIN_ROLE_PERMISSIONS';

async function main(): Promise<void> {
  if (process.env.ADMIN_PERMISSION_SEED_CONFIRM !== CONFIRMATION) {
    throw new Error(`Set ADMIN_PERMISSION_SEED_CONFIRM=${CONFIRMATION} to run this controlled, idempotent seed.`);
  }
  const config = loadConfig();
  if (!config.databaseUrl || config.nodeEnv === 'production') {
    throw new Error('The permission seed requires a configured non-production database.');
  }

  const database = createDatabaseClient(config);
  try {
    const inspection = await database.inspect();
    if (!inspection.tlsEncrypted) throw new Error('Refusing to seed permissions over an unencrypted database connection.');
    const identityStore = createDrizzleIdentityStore(database.db);
    await identityStore.transaction((transaction) => transaction.ensureCatalogRolePermissions());
    process.stdout.write('Admin role permissions synchronized idempotently.\n');
  } finally {
    await database.close();
  }
}

void main().catch((error: unknown) => {
  const safeMessage = error instanceof Error && error.message.startsWith('Set ADMIN_PERMISSION_SEED_CONFIRM=')
    ? error.message
    : 'Admin role permission synchronization failed. Check the controlled task output without printing database credentials.';
  process.stderr.write(`${safeMessage}\n`);
  process.exitCode = 1;
});
