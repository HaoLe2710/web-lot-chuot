import 'dotenv/config';
import { createDatabaseClient } from '../core/database/client.js';
import { createDrizzleCatalogStore } from '../core/repositories/drizzle-catalog-store.js';
import { createDrizzleIdentityStore } from '../core/repositories/drizzle-identity-store.js';
import { ProductCatalogService } from '../ecommerce/catalog/product-service.js';
import { TaxonomyService } from '../ecommerce/catalog/taxonomy-service.js';
import { createIdentityService } from '../identity/identity-service.js';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';

async function start(): Promise<void> {
  const config = loadConfig();
  const database = config.databaseUrl ? createDatabaseClient(config) : undefined;
  if (database && !config.authJwtSecret) {
    await database.close();
    throw new Error('AUTH_JWT_SECRET is required when the catalog database is configured.');
  }

  let adminWritesEnabled = true;
  if (database && config.nodeEnv === 'production') {
    try {
      const inspection = await database.inspect();
      adminWritesEnabled = !(
        inspection.databaseRoleIsSuperuser ||
        inspection.databaseRoleCanCreateDatabase ||
        inspection.databaseRoleCanCreateRole
      );
    } catch {
      adminWritesEnabled = false;
    }
  }

  const catalogStore = database ? createDrizzleCatalogStore(database.db) : undefined;
  const identityStore = database ? createDrizzleIdentityStore(database.db) : undefined;
  const identity = identityStore && config.authJwtSecret
    ? createIdentityService(identityStore, config.authJwtSecret)
    : undefined;
  const app = await buildApp({
    config,
    ...(database ? { database } : {}),
    ...(identity ? { identity } : {}),
    ...(catalogStore ? { catalog: { taxonomy: new TaxonomyService(catalogStore), products: new ProductCatalogService(catalogStore) } } : {}),
    adminWritesEnabled,
  });
  if (!adminWritesEnabled) {
    app.log.warn('Admin catalog writes are disabled because the production database role is not least-privileged or could not be verified.');
  }
  let closing: Promise<void> | undefined;

  const shutdown = (signal: NodeJS.Signals): void => {
    app.log.info({ signal }, 'Shutdown requested');
    closing ??= app.close().then(() => undefined);
    void closing.catch(() => {
      process.exitCode = 1;
    });
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  try {
    await app.listen({ host: config.host, port: config.port });
  } catch {
    app.log.error('API startup failed.');
    await app.close();
    process.exitCode = 1;
  }
}

void start().catch(() => {
  process.stderr.write('API configuration or startup failed.\n');
  process.exitCode = 1;
});
