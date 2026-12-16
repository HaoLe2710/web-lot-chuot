import 'dotenv/config';
import { createDatabaseClient } from '../core/database/client.js';
import { loadConfig } from '../src/config.js';

const CONFIRMATION = 'CLEANUP_LOCAL_DEMO_CATALOG';

async function main(): Promise<void> {
  if (process.env.DEMO_CATALOG_CLEANUP_CONFIRM !== CONFIRMATION) throw new Error(`Set DEMO_CATALOG_CLEANUP_CONFIRM=${CONFIRMATION} to remove only local demo rows.`);
  if ((process.env.NODE_ENV ?? 'development') === 'production') throw new Error('Demo catalog cleanup is disabled in production.');
  const config = loadConfig();
  if (!config.databaseUrl) throw new Error('DATABASE_URL is required.');
  const database = createDatabaseClient(config);
  try {
    const inspection = await database.inspect();
    if (!inspection.tlsEncrypted) throw new Error('Refusing cleanup over an unencrypted database connection.');
    await database.pool.query('BEGIN');
    await database.pool.query("CREATE TEMP TABLE local_demo_product_ids ON COMMIT DROP AS SELECT id FROM products WHERE slug LIKE 'local-demo-%'");
    await database.pool.query("CREATE TEMP TABLE local_demo_inventory_ids ON COMMIT DROP AS SELECT id FROM inventory_items WHERE code LIKE 'LOCAL-DEMO-%'");
    await database.pool.query('DELETE FROM stock_reservations WHERE inventory_item_id IN (SELECT id FROM local_demo_inventory_ids)');
    await database.pool.query('DELETE FROM stock_movements WHERE inventory_item_id IN (SELECT id FROM local_demo_inventory_ids)');
    await database.pool.query('DELETE FROM product_media WHERE product_id IN (SELECT id FROM local_demo_product_ids)');
    await database.pool.query('DELETE FROM product_variants WHERE product_id IN (SELECT id FROM local_demo_product_ids)');
    await database.pool.query('DELETE FROM product_categories WHERE product_id IN (SELECT id FROM local_demo_product_ids)');
    const products = await database.pool.query<{ count: string }>('DELETE FROM products WHERE id IN (SELECT id FROM local_demo_product_ids) RETURNING id');
    const inventory = await database.pool.query<{ count: string }>('DELETE FROM inventory_items WHERE id IN (SELECT id FROM local_demo_inventory_ids) RETURNING id');
    await database.pool.query("DELETE FROM categories WHERE slug LIKE 'local-demo-%'");
    await database.pool.query("DELETE FROM product_types WHERE code = 'local_demo_deskmat'");
    await database.pool.query("DELETE FROM product_metadata WHERE code = 'local_demo_size'");
    await database.pool.query('COMMIT');
    console.log(JSON.stringify({ removed: { products: products.rowCount ?? 0, inventoryItems: inventory.rowCount ?? 0 }, scope: 'local-demo-* / LOCAL-DEMO-* only' }, null, 2));
  } catch (error) {
    await database.pool.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await database.close();
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'Local demo cleanup failed.'}\n`);
  process.exitCode = 1;
});
