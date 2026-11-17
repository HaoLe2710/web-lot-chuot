import 'dotenv/config';
import { createDatabaseClient } from '../core/database/client.js';
import { createDrizzleIdentityStore } from '../core/repositories/drizzle-identity-store.js';
import { createIdentityService } from '../identity/identity-service.js';
import { loadConfig } from '../src/config.js';

const CONFIRMATION = 'CREATE_OR_UPDATE_ADMIN';

async function main(): Promise<void> {
  if (process.env.ADMIN_BOOTSTRAP_CONFIRM !== CONFIRMATION) {
    throw new Error(`Set ADMIN_BOOTSTRAP_CONFIRM=${CONFIRMATION} to run this command.`);
  }
  if (!process.env.ADMIN_BOOTSTRAP_EMAIL?.trim() || !process.env.ADMIN_BOOTSTRAP_PASSWORD) {
    throw new Error('Set ADMIN_BOOTSTRAP_EMAIL and ADMIN_BOOTSTRAP_PASSWORD without placing them in source control.');
  }
  const config = loadConfig();
  if (!config.databaseUrl || !config.authJwtSecret) {
    throw new Error('DATABASE_URL and AUTH_JWT_SECRET must be configured before bootstrapping an administrator.');
  }
  if (config.nodeEnv === 'production' && process.env.ALLOW_ADMIN_BOOTSTRAP_IN_PRODUCTION !== 'true') {
    throw new Error('Production bootstrap also requires ALLOW_ADMIN_BOOTSTRAP_IN_PRODUCTION=true.');
  }

  const database = createDatabaseClient(config);
  try {
    const inspection = await database.inspect();
    if (!inspection.tlsEncrypted) throw new Error('Refusing to bootstrap over an unencrypted database connection.');
    const identity = createIdentityService(createDrizzleIdentityStore(database.db), config.authJwtSecret);
    await identity.bootstrapAdmin(
      process.env.ADMIN_BOOTSTRAP_EMAIL,
      process.env.ADMIN_BOOTSTRAP_PASSWORD,
      process.env.ADMIN_BOOTSTRAP_DISPLAY_NAME,
    );
    process.stdout.write('Administrator bootstrap completed.\n');
  } finally {
    await database.close();
  }
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Administrator bootstrap failed.';
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
