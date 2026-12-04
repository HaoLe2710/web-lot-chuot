import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, relative, resolve } from 'node:path';
import { createDatabaseClient } from '../core/database/client.js';
import { createDrizzleIdentityStore } from '../core/repositories/drizzle-identity-store.js';
import { createIdentityService } from '../identity/identity-service.js';
import { loadConfig } from '../src/config.js';

interface Fixture {
  suffix: string;
  email: string;
  password: string;
  userId?: string;
  productTypeCode: string;
  productTypeName: string;
  metadataCode: string;
  metadataName: string;
  categorySlug: string;
  categoryName: string;
  productSlug: string;
}

function fixturePath(): string {
  const value = process.env.CATALOG_E2E_FIXTURE_PATH;
  if (!value || !isAbsolute(value)) {
    throw new Error('CATALOG_E2E_FIXTURE_PATH must be an absolute file path inside the system temporary directory.');
  }
  const absolute = resolve(value);
  const relativePath = relative(resolve(tmpdir()), absolute);
  if (!relativePath || relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new Error('CATALOG_E2E_FIXTURE_PATH must be an absolute file path inside the system temporary directory.');
  }
  return absolute;
}

function readFixture(): Fixture {
  return JSON.parse(readFileSync(fixturePath(), 'utf8')) as Fixture;
}

async function deleteFixture(database: ReturnType<typeof createDatabaseClient>, fixture: Fixture): Promise<void> {
  const pool = database.pool;
  const products = await pool.query<{ id: string }>('SELECT id FROM products WHERE slug = $1', [fixture.productSlug]);
  for (const row of products.rows) {
    await pool.query('DELETE FROM product_variants WHERE product_id = $1', [row.id]);
    await pool.query('DELETE FROM products WHERE id = $1', [row.id]);
  }
  const inventory = await pool.query<{ id: string }>(
    'SELECT id FROM inventory_items WHERE product_type_id IN (SELECT id FROM product_types WHERE code = $1)',
    [fixture.productTypeCode],
  );
  for (const row of inventory.rows) {
    await pool.query('DELETE FROM stock_reservations WHERE inventory_item_id = $1', [row.id]);
    await pool.query('DELETE FROM stock_movements WHERE inventory_item_id = $1', [row.id]);
    await pool.query('DELETE FROM inventory_items WHERE id = $1', [row.id]);
  }
  await pool.query('DELETE FROM categories WHERE slug = $1', [fixture.categorySlug]);
  await pool.query('DELETE FROM product_types WHERE code = $1', [fixture.productTypeCode]);
  await pool.query('DELETE FROM product_metadata WHERE code = $1', [fixture.metadataCode]);

  const users = await pool.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [fixture.email]);
  for (const row of users.rows) {
    await pool.query('UPDATE refresh_tokens SET replaced_by_id = NULL WHERE user_id = $1', [row.id]);
    await pool.query('DELETE FROM refresh_tokens WHERE user_id = $1', [row.id]);
    await pool.query('DELETE FROM auth_action_tokens WHERE user_id = $1', [row.id]);
    await pool.query('DELETE FROM user_auth_providers WHERE user_id = $1', [row.id]);
    await pool.query('DELETE FROM user_credentials WHERE user_id = $1', [row.id]);
    await pool.query('DELETE FROM user_roles WHERE user_id = $1', [row.id]);
    await pool.query('DELETE FROM users WHERE id = $1', [row.id]);
  }
}

async function main(): Promise<void> {
  const operation = process.argv[2];
  if (operation !== 'setup' && operation !== 'cleanup') throw new Error('Use setup or cleanup.');
  if (process.env.POD_DB_TEST_TARGET !== 'development') {
    throw new Error('Set POD_DB_TEST_TARGET=development after confirming DATABASE_URL points to the Development database.');
  }
  const path = fixturePath();
  const config = loadConfig({ ...process.env, NODE_ENV: 'test' });
  if (!config.databaseUrl || !config.authJwtSecret) throw new Error('The test database and API signing secret must be configured.');
  const database = createDatabaseClient({ ...config, pgPoolMax: Math.max(3, Math.min(config.pgPoolMax, 4)) });
  try {
    const inspection = await database.inspect();
    if (!inspection.tlsEncrypted) throw new Error('Catalog E2E requires a verified TLS database connection.');
    const name = await database.pool.query<{ database_name: string }>('SELECT current_database() AS database_name');
    if (/prod(uction)?/i.test(name.rows[0]?.database_name ?? '')) throw new Error('Refusing to run catalog E2E against a production-named database.');

    if (operation === 'cleanup') {
      if (existsSync(path)) {
        const fixture = readFixture();
        await deleteFixture(database, fixture);
        unlinkSync(path);
      }
      return;
    }

    if (existsSync(path)) throw new Error('A catalog E2E fixture file already exists; clean it up before starting a new run.');
    const suffix = randomBytes(5).toString('hex');
    const fixture: Fixture = {
      suffix,
      email: `catalog-e2e-${suffix}@invalid.example`,
      password: `${randomBytes(32).toString('base64url')}aA1!`,
      productTypeCode: `e2e_type_${suffix}`,
      productTypeName: `E2E custom print ${suffix}`,
      metadataCode: `e2e_material_${suffix}`,
      metadataName: `E2E material ${suffix}`,
      categorySlug: `e2e-category-${suffix}`,
      categoryName: `E2E category ${suffix}`,
      productSlug: `e2e-product-${suffix}`,
    };
    writeFileSync(path, JSON.stringify(fixture), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    try {
      const identity = createIdentityService(createDrizzleIdentityStore(database.db), config.authJwtSecret);
      const account = await identity.bootstrapAdmin(fixture.email, fixture.password, `Catalog E2E ${suffix}`);
      fixture.userId = account.userId;
      writeFileSync(path, JSON.stringify(fixture), { encoding: 'utf8', mode: 0o600 });
    } catch (error) {
      await deleteFixture(database, fixture).catch(() => undefined);
      unlinkSync(path);
      throw error;
    }
  } finally {
    await database.close();
  }
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Catalog E2E fixture operation failed.';
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
