import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseClient, type DatabaseClient } from '../core/database/client.js';
import * as schema from '../core/database/schema/index.js';
import { createEntityId } from '../core/ids/entity-id.js';
import { createVariantKey } from '../core/shared/variant-key.js';
import { createDrizzleInventoryStore } from '../core/repositories/drizzle-inventory-store.js';
import { InventoryService } from '../ecommerce/inventory/inventory-service.js';
import { loadConfig } from '../src/config.js';

const useDevelopmentDatabase = process.env.POD_DB_TEST_TARGET === 'development';
const localConnectionString = process.env.INVENTORY_TEST_DATABASE_URL;
const suite = useDevelopmentDatabase || localConnectionString ? describe : describe.skip;
const suffix = randomUUID().replaceAll('-', '');
const ids = {
  inventory: createEntityId('inv'),
  productType: createEntityId('pty'),
  product: createEntityId('prd'),
  variant: createEntityId('var'),
  order: createEntityId('ord'),
  orderItemA: createEntityId('oit'),
  orderItemB: createEntityId('oit'),
  orderItemC: createEntityId('oit'),
  user: createEntityId('usr'),
};

let pool: Pool | undefined;
let database: DatabaseClient | undefined;
let service: InventoryService | undefined;

function testDatabaseIsLoopback(value: string): boolean {
  try {
    const hostname = new URL(value).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  } catch {
    return false;
  }
}

suite('InventoryService PostgreSQL concurrency integration', () => {
  beforeAll(async () => {
    if (useDevelopmentDatabase) {
      const config = loadConfig({ ...process.env, NODE_ENV: 'test' });
      if (!config.databaseUrl) throw new Error('DATABASE_URL is required for development PostgreSQL integration tests.');
      const target = new URL(config.databaseUrl);
      if (
        !target.hostname.endsWith('.pooler.supabase.com') ||
        !target.username.startsWith('pod_runtime.') ||
        target.pathname !== '/postgres' ||
        target.searchParams.get('sslmode') !== 'verify-full'
      ) {
        throw new Error('Development integration tests require the confirmed Supabase Session Pooler and pod_runtime.');
      }
      database = createDatabaseClient({ ...config, pgPoolMax: 3 });
      pool = database.pool;
      const inspection = await database.inspect();
      if (
        !inspection.tlsEncrypted ||
        inspection.databaseRoleIsSuperuser ||
        inspection.databaseRoleCanCreateDatabase ||
        inspection.databaseRoleCanCreateRole
      ) {
        throw new Error('Development integration tests require verified TLS and a restricted database role.');
      }
      const targetIdentity = await pool.query<{ role: string; database: string }>(
        'SELECT current_user AS role, current_database() AS database',
      );
      if (targetIdentity.rows[0]?.role !== 'pod_runtime' || targetIdentity.rows[0]?.database !== 'postgres') {
        throw new Error('Development integration tests require pod_runtime on the confirmed Supabase database.');
      }
      await database.check();
    } else {
      if (!localConnectionString || !testDatabaseIsLoopback(localConnectionString)) {
        throw new Error('INVENTORY_TEST_DATABASE_URL must point to a disposable PostgreSQL instance on loopback.');
      }
      pool = new Pool({ connectionString: localConnectionString, max: 5, connectionTimeoutMillis: 3000 });
    }
    const db = drizzle(pool, { schema });
    service = new InventoryService(createDrizzleInventoryStore(db));
    await pool.query('SELECT 1');
    await pool.query(
      'INSERT INTO inventory_items (id, code, name, item_type, on_hand_qty, reserved_qty) VALUES ($1, $2, $3, $4, 10, 0)',
      [ids.inventory, `DBTEST-INV-${suffix}`, 'Inventory concurrency test material', 'INTEGRATION_TEST'],
    );
    await pool.query(
      'INSERT INTO product_types (id, code, name, default_metadata) VALUES ($1, $2, $3, $4::jsonb)',
      [ids.productType, `dbtest_type_${suffix}`, 'Inventory test type', JSON.stringify({})],
    );
    await pool.query(
      'INSERT INTO products (id, product_type_id, name, slug, metadata, option_config, status) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)',
      [ids.product, ids.productType, 'Inventory concurrency test product', `inventory-test-${suffix}`, JSON.stringify({}), JSON.stringify({ schemaVersion: 1, options: [] }), 'DRAFT'],
    );
    await pool.query(
      'INSERT INTO product_variants (id, product_id, sku, variant_key, price, inventory_item_id) VALUES ($1, $2, $3, $4, 100, $5)',
      [ids.variant, ids.product, `DBTEST-${suffix}`, createVariantKey({ size: 'test' }), ids.inventory],
    );
    await pool.query(
      'INSERT INTO orders (id, order_number, status, contact_info, shipping_address, subtotal_amount, total_amount) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, 24, 24)',
      [ids.order, `DBTEST-${suffix}`, 'PENDING', JSON.stringify({ email: 'inventory@example.test' }), JSON.stringify({ country: 'VN' })],
    );
    for (const orderItemId of [ids.orderItemA, ids.orderItemB, ids.orderItemC]) {
      await pool.query(
        'INSERT INTO order_items (id, order_id, variant_id, quantity, unit_price, line_total, product_snapshot) VALUES ($1, $2, $3, 8, 1, 8, $4::jsonb)',
        [orderItemId, ids.order, ids.variant, JSON.stringify({ sku: `DBTEST-${suffix}` })],
      );
    }
    await pool.query('INSERT INTO users (id, email, display_name, status) VALUES ($1, $2, $3, $4)', [ids.user, `inventory-${suffix}@example.test`, 'Inventory integration', 'ACTIVE']);
  }, 30_000);

  afterAll(async () => {
    if (!pool) return;
    await pool.query('DELETE FROM stock_movements WHERE inventory_item_id = $1', [ids.inventory]).catch(() => undefined);
    await pool.query('DELETE FROM stock_reservations WHERE order_item_id = ANY($1::varchar[])', [[ids.orderItemA, ids.orderItemB, ids.orderItemC]]).catch(() => undefined);
    await pool.query('DELETE FROM order_items WHERE id = ANY($1::varchar[])', [[ids.orderItemA, ids.orderItemB, ids.orderItemC]]).catch(() => undefined);
    await pool.query('DELETE FROM orders WHERE id = $1', [ids.order]).catch(() => undefined);
    await pool.query('DELETE FROM product_variants WHERE id = $1', [ids.variant]).catch(() => undefined);
    await pool.query('DELETE FROM products WHERE id = $1', [ids.product]).catch(() => undefined);
    await pool.query('DELETE FROM product_types WHERE id = $1', [ids.productType]).catch(() => undefined);
    await pool.query('DELETE FROM inventory_items WHERE id = $1', [ids.inventory]).catch(() => undefined);
    await pool.query('DELETE FROM users WHERE id = $1', [ids.user]).catch(() => undefined);
    if (database) await database.close();
    else await pool.end();
  });

  it('uses database row locks to prevent concurrent reservations from overselling', async () => {
    if (!service || !pool) throw new Error('Inventory integration database was not initialized.');
    const results = await Promise.allSettled([
      service.reserveForOrderItem(ids.orderItemA),
      service.reserveForOrderItem(ids.orderItemB),
    ]);
    const successful = results.filter((result) => result.status === 'fulfilled');
    const failed = results.filter((result) => result.status === 'rejected');
    expect(successful).toHaveLength(1);
    expect(failed).toHaveLength(1);
    const state = await pool.query<{ on_hand_qty: number; reserved_qty: number; available_qty: number }>(
      'SELECT on_hand_qty, reserved_qty, on_hand_qty - reserved_qty AS available_qty FROM inventory_items WHERE id = $1',
      [ids.inventory],
    );
    expect(state.rows[0]).toEqual({ on_hand_qty: 10, reserved_qty: 8, available_qty: 2 });
    const held = successful[0];
    if (held?.status !== 'fulfilled') throw new Error('Expected one successful reservation.');
    await service.releaseReservation(held.value.id);
  });

  it('deduplicates simultaneous receipt retries and consumes a reservation atomically', async () => {
    if (!service || !pool) throw new Error('Inventory integration database was not initialized.');
    const receiptKey = `receipt-${suffix}`;
    const receipts = await Promise.all([
      service.receive(ids.inventory, 5, receiptKey, ids.user, 'Concurrent retry test'),
      service.receive(ids.inventory, 5, receiptKey, ids.user, 'Concurrent retry test'),
    ]);
    expect(receipts[0]?.movement.id).toBe(receipts[1]?.movement.id);
    const receiptCount = await pool.query<{ total: string }>(
      'SELECT count(*) AS total FROM stock_movements WHERE operation_key = $1', [receiptKey],
    );
    expect(receiptCount.rows[0]?.total).toBe('1');

    const reservation = await service.reserveForOrderItem(ids.orderItemC);
    await service.consumeReservation(reservation.id);
    const finalState = await pool.query<{ on_hand_qty: number; reserved_qty: number; available_qty: number }>(
      'SELECT on_hand_qty, reserved_qty, on_hand_qty - reserved_qty AS available_qty FROM inventory_items WHERE id = $1',
      [ids.inventory],
    );
    expect(finalState.rows[0]).toEqual({ on_hand_qty: 7, reserved_qty: 0, available_qty: 7 });
    const consumed = await pool.query<{ total: string }>(
      "SELECT count(*) AS total FROM stock_movements WHERE inventory_item_id = $1 AND movement_type = 'CONSUME'",
      [ids.inventory],
    );
    expect(consumed.rows[0]?.total).toBe('1');
  });
});
