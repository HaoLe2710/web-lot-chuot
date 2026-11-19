import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseClient, type DatabaseClient } from '../core/database/client.js';
import { createEntityId } from '../core/ids/entity-id.js';
import { createVariantKey } from '../core/shared/variant-key.js';
import { loadConfig } from '../src/config.js';

const expectedApplicationTables = [
  'audit_logs',
  'auth_action_tokens',
  'blog_categories',
  'blog_posts',
  'cart_items',
  'carts',
  'categories',
  'idempotency_records',
  'integration_events',
  'inventory_items',
  'media_assets',
  'order_items',
  'orders',
  'payments',
  'permissions',
  'product_categories',
  'product_media',
  'product_metadata',
  'product_types',
  'product_variants',
  'production_jobs',
  'products',
  'refresh_tokens',
  'role_permissions',
  'roles',
  'stock_movements',
  'stock_reservations',
  'user_auth_providers',
  'user_credentials',
  'user_roles',
  'users',
];

const suffix = randomUUID().replaceAll('-', '');
const ids = {
  productType: createEntityId('pty'),
  inventory: createEntityId('inv'),
  identityInventory: createEntityId('inv'),
  productA: createEntityId('prd'),
  productB: createEntityId('prd'),
  variantA: createEntityId('var'),
  variantB: createEntityId('var'),
  variantOtherProduct: createEntityId('var'),
  media: createEntityId('med'),
  sourceMedia: createEntityId('med'),
  previewMedia: createEntityId('med'),
  productMedia: createEntityId('pmi'),
  reviewer: createEntityId('usr'),
  order: createEntityId('ord'),
  orderItemMain: createEntityId('oit'),
  orderItemRollback: createEntityId('oit'),
  orderItemConcurrentA: createEntityId('oit'),
  orderItemConcurrentB: createEntityId('oit'),
  reservationMain: createEntityId('res'),
  reservationRollback: createEntityId('res'),
  reservationConcurrentA: createEntityId('res'),
  reservationConcurrentB: createEntityId('res'),
  productionJob: createEntityId('pjob'),
  integrationEvent: createEntityId('iev'),
};

const inventoryCode = `dbtest_inventory_${suffix}`;
const productCode = `dbtest_type_${suffix}`;
const productSlugA = `dbtest-product-a-${suffix}`;
const productSlugB = `dbtest-product-b-${suffix}`;
const skuA = `DBTEST-A-${suffix}`;
const skuB = `DBTEST-B-${suffix}`;
const skuOther = `DBTEST-X-${suffix}`;
const variantKeyA = createVariantKey({ size: '900x400mm', color: 'black' });
const variantKeyB = createVariantKey({ size: '800x300mm', color: 'black' });
const variantKeyOther = createVariantKey({ size: '900x400mm', color: 'white' });
const mediaStorageKey = `dbtest/${suffix}/catalog.png`;
const sourceStorageKey = `dbtest/${suffix}/source.png`;
const previewStorageKey = `dbtest/${suffix}/preview.png`;
const operationKey = `dbtest-consume-${suffix}`;
const eventId = `dbtest-payment-event-${suffix}`;

let database: DatabaseClient | undefined;

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

async function expectDatabaseFailure(operation: () => Promise<unknown>, code: string): Promise<void> {
  let caught: unknown;
  try {
    await operation();
  } catch (error) {
    caught = error;
  }
  expect(caught, `expected PostgreSQL error ${code}`).toBeDefined();
  expect(errorCode(caught)).toBe(code);
}

async function insertVariant(input: {
  id: string;
  productId: string;
  sku: string;
  variantKey: string;
  inventoryItemId?: string;
}): Promise<void> {
  await database?.pool.query(
    'INSERT INTO product_variants (id, product_id, sku, variant_key, price, inventory_item_id) ' +
      'VALUES ($1, $2, $3, $4, $5, $6)',
    [
      input.id,
      input.productId,
      input.sku,
      input.variantKey,
      '100.00',
      input.inventoryItemId ?? ids.inventory,
    ],
  );
}

async function createFixtures(): Promise<void> {
  const pool = database?.pool;
  if (!pool) throw new Error('Database client was not initialized.');

  await pool.query(
    'INSERT INTO product_types (id, code, name, default_metadata) VALUES ($1, $2, $3, $4::jsonb)',
    [ids.productType, productCode, 'DB integration test product type', JSON.stringify({ source: 'db-test' })],
  );
  await pool.query(
    'INSERT INTO inventory_items (id, code, name, item_type, specifications, on_hand_qty, reserved_qty) ' +
      'VALUES ($1, $2, $3, $4, $5::jsonb, 10, 0)',
    [
      ids.inventory,
      inventoryCode,
      'DB integration test mousepad blank',
      'MOUSEPAD_BLANK',
      JSON.stringify({
        size: '900x400mm',
        thickness: 4,
        material: 'rubber',
        surface: 'speed',
        color: 'black',
      }),
    ],
  );
  await pool.query(
    'INSERT INTO products (id, product_type_id, name, slug, metadata) VALUES ($1, $2, $3, $4, $5::jsonb), ($6, $2, $7, $8, $5::jsonb)',
    [
      ids.productA,
      ids.productType,
      'DB integration test product A',
      productSlugA,
      JSON.stringify({ testRun: suffix }),
      ids.productB,
      'DB integration test product B',
      productSlugB,
    ],
  );
  await insertVariant({
    id: ids.variantA,
    productId: ids.productA,
    sku: skuA,
    variantKey: variantKeyA,
  });
  await insertVariant({
    id: ids.variantB,
    productId: ids.productA,
    sku: skuB,
    variantKey: variantKeyB,
  });
  await insertVariant({
    id: ids.variantOtherProduct,
    productId: ids.productB,
    sku: skuOther,
    variantKey: variantKeyOther,
  });
  await pool.query(
    'INSERT INTO media_assets (id, provider, storage_key, kind, visibility, status, mime_type, byte_size) ' +
      "VALUES ($1, 'test', $2, 'PRODUCT', 'PUBLIC', 'READY', 'image/png', 42), " +
      "($3, 'test', $4, 'UPLOAD', 'PRIVATE', 'READY', 'image/png', 100), " +
      "($5, 'test', $6, 'PREVIEW', 'PRIVATE', 'READY', 'image/png', 80)",
    [ids.media, mediaStorageKey, ids.sourceMedia, sourceStorageKey, ids.previewMedia, previewStorageKey],
  );
  await pool.query(
    'INSERT INTO product_media (id, product_id, variant_id, media_id, is_primary) ' +
      'VALUES ($1, $2, $3, $4, true)',
    [ids.productMedia, ids.productA, ids.variantA, ids.media],
  );
  await pool.query(
    'INSERT INTO users (id, email, display_name) VALUES ($1, $2, $3)',
    [ids.reviewer, `dbtest-reviewer-${suffix}@invalid.example`, 'DB integration reviewer'],
  );
  await pool.query(
    'INSERT INTO orders (id, order_number, user_id, status, contact_info, shipping_address, ' +
      'subtotal_amount, total_amount) VALUES ($1, $2, NULL, \'PENDING\', $3::jsonb, $4::jsonb, $5, $5)',
    [
      ids.order,
      `DBTEST-${suffix}`,
      JSON.stringify({ name: 'DB Test', email: `dbtest-${suffix}@invalid.example` }),
      JSON.stringify({ city: 'Test City', country: 'VN' }),
      '1500.00',
    ],
  );
  await pool.query(
    'INSERT INTO order_items (id, order_id, variant_id, quantity, unit_price, line_total, product_snapshot, customization, source_media_id, preview_media_id) ' +
      'VALUES ($1, $2, $3, 3, 100, 300, $4::jsonb, $5::jsonb, $6, $7), ' +
      '($8, $2, $3, 2, 100, 200, $4::jsonb, NULL, NULL, NULL), ' +
      '($9, $2, $3, 5, 100, 500, $4::jsonb, NULL, NULL, NULL), ' +
      '($10, $2, $3, 5, 100, 500, $4::jsonb, NULL, NULL, NULL)',
    [
      ids.orderItemMain,
      ids.order,
      ids.variantA,
      JSON.stringify({ productName: 'Snapshot at order time', variantSku: skuA }),
      JSON.stringify({ placement: { x: 0.25, y: 0.5 }, scale: 1.2 }),
      ids.sourceMedia,
      ids.previewMedia,
      ids.orderItemRollback,
      ids.orderItemConcurrentA,
      ids.orderItemConcurrentB,
    ],
  );
}

async function cleanupFixtures(): Promise<void> {
  const pool = database?.pool;
  if (!pool) return;

  await pool.query('DELETE FROM stock_movements WHERE inventory_item_id = $1', [ids.inventory]);
  await pool.query('DELETE FROM production_jobs WHERE id = $1', [ids.productionJob]);
  await pool.query('DELETE FROM integration_events WHERE id = $1', [ids.integrationEvent]);
  await pool.query('DELETE FROM stock_reservations WHERE order_item_id = ANY($1::varchar[])', [
    [ids.orderItemMain, ids.orderItemRollback, ids.orderItemConcurrentA, ids.orderItemConcurrentB],
  ]);
  await pool.query('DELETE FROM order_items WHERE id = ANY($1::varchar[])', [
    [ids.orderItemMain, ids.orderItemRollback, ids.orderItemConcurrentA, ids.orderItemConcurrentB],
  ]);
  await pool.query('DELETE FROM orders WHERE id = $1', [ids.order]);
  await pool.query('DELETE FROM product_media WHERE id = $1', [ids.productMedia]);
  await pool.query('DELETE FROM product_variants WHERE id = ANY($1::varchar[])', [
    [ids.variantA, ids.variantB, ids.variantOtherProduct],
  ]);
  await pool.query('DELETE FROM products WHERE id = ANY($1::varchar[])', [
    [ids.productA, ids.productB],
  ]);
  await pool.query('DELETE FROM media_assets WHERE id = ANY($1::varchar[])', [
    [ids.media, ids.sourceMedia, ids.previewMedia],
  ]);
  await pool.query('DELETE FROM inventory_items WHERE id = ANY($1::varchar[])', [[ids.inventory, ids.identityInventory]]);
  await pool.query('DELETE FROM product_types WHERE id = $1', [ids.productType]);
  await pool.query('DELETE FROM users WHERE id = $1', [ids.reviewer]);
}

async function verifyNoFixturesRemain(): Promise<void> {
  const pool = database?.pool;
  if (!pool) throw new Error('Database client was not initialized.');
  const result = await pool.query<{ residual_count: string }>(
    'SELECT (' +
      '(SELECT count(*) FROM product_types WHERE id = $1) + ' +
      '(SELECT count(*) FROM inventory_items WHERE id = ANY($2::varchar[])) + ' +
      '(SELECT count(*) FROM products WHERE id = ANY($3::varchar[])) + ' +
      '(SELECT count(*) FROM product_variants WHERE id = ANY($4::varchar[])) + ' +
      '(SELECT count(*) FROM product_media WHERE id = $5) + ' +
      '(SELECT count(*) FROM media_assets WHERE id = ANY($6::varchar[])) + ' +
      '(SELECT count(*) FROM users WHERE id = $7) + ' +
      '(SELECT count(*) FROM orders WHERE id = $8) + ' +
      '(SELECT count(*) FROM order_items WHERE id = ANY($9::varchar[])) + ' +
      '(SELECT count(*) FROM stock_reservations WHERE id = ANY($10::varchar[])) + ' +
      '(SELECT count(*) FROM stock_movements WHERE operation_key = $11) + ' +
      '(SELECT count(*) FROM production_jobs WHERE id = $12) + ' +
      '(SELECT count(*) FROM integration_events WHERE id = $13)' +
      ') AS residual_count',
    [
      ids.productType,
      [ids.inventory, ids.identityInventory],
      [ids.productA, ids.productB],
      [ids.variantA, ids.variantB, ids.variantOtherProduct],
      ids.productMedia,
      [ids.media, ids.sourceMedia, ids.previewMedia],
      ids.reviewer,
      ids.order,
      [ids.orderItemMain, ids.orderItemRollback, ids.orderItemConcurrentA, ids.orderItemConcurrentB],
      [ids.reservationMain, ids.reservationRollback, ids.reservationConcurrentA, ids.reservationConcurrentB],
      operationKey,
      ids.productionJob,
      ids.integrationEvent,
    ],
  );
  expect(result.rows[0]?.residual_count).toBe('0');
}

async function waitUntilBlocked(pid: number): Promise<void> {
  const pool = database?.pool;
  if (!pool) throw new Error('Database client was not initialized.');
  const deadline = Date.now() + 10_000;

  while (Date.now() < deadline) {
    const result = await pool.query<{ waiting: boolean }>(
      "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE pid = $1 AND wait_event_type = 'Lock') AS waiting",
      [pid],
    );
    if (result.rows[0]?.waiting) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  throw new Error('The second reservation transaction did not wait on the inventory row lock.');
}

describe('Aiven PostgreSQL integration and concurrency', () => {
  beforeAll(async () => {
    const config = loadConfig();
    database = createDatabaseClient({ ...config, pgPoolMax: Math.max(3, Math.min(config.pgPoolMax, 4)) });
    await database.check();
    const metadata = await database.inspect();
    expect(metadata.tlsEncrypted).toBe(true);
    expect(metadata.serverVersion.startsWith('18.')).toBe(true);
    expect(metadata.pgBossSchemaExists).toBe(true);
    await createFixtures();
  });

  afterAll(async () => {
    try {
      await cleanupFixtures();
      await verifyNoFixturesRemain();
    } finally {
      await database?.close();
    }
  });

  it('verifies the applied 31-table catalog, real constraints and database types', async () => {
    const pool = database?.pool;
    if (!pool) throw new Error('Database client was not initialized.');

    const tables = await pool.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name",
    );
    expect(tables.rows.map((row) => row.table_name)).toEqual(expectedApplicationTables);

    const constraints = await pool.query<{
      foreign_key_count: string;
      foreign_keys_valid: boolean;
      check_count: string;
      checks_valid: boolean;
    }>(
      "SELECT count(*) FILTER (WHERE contype = 'f') AS foreign_key_count, " +
        "bool_and(convalidated) FILTER (WHERE contype = 'f' AND conname NOT IN ('media_assets_target_product_id_products_id_fk', 'media_assets_target_variant_id_product_variants_id_fk')) AS foreign_keys_valid, " +
        "count(*) FILTER (WHERE contype = 'c') AS check_count, " +
        "bool_and(convalidated) FILTER (WHERE contype = 'c' AND conname NOT IN ('media_assets_target_variant_product_ck', 'media_assets_designed_target_ck')) AS checks_valid " +
        "FROM pg_constraint WHERE connamespace = 'public'::regnamespace",
    );
    expect(constraints.rows[0]).toMatchObject({
      foreign_key_count: '48',
      foreign_keys_valid: true,
      check_count: '44',
      checks_valid: true,
    });

    const intentionallyUnvalidatedMediaConstraints = await pool.query<{ conname: string; contype: string }>(
      "SELECT conname, contype FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND NOT convalidated ORDER BY conname",
    );
    expect(intentionallyUnvalidatedMediaConstraints.rows).toEqual([
      { conname: 'media_assets_designed_target_ck', contype: 'c' },
      { conname: 'media_assets_target_product_id_products_id_fk', contype: 'f' },
      { conname: 'media_assets_target_variant_id_product_variants_id_fk', contype: 'f' },
      { conname: 'media_assets_target_variant_product_ck', contype: 'c' },
    ]);

    const keyConstraints = await pool.query<{ unique_constraints: string }>(
      "SELECT count(*) AS unique_constraints FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND contype IN ('p', 'u')",
    );
    expect(Number(keyConstraints.rows[0]?.unique_constraints)).toBe(32);

    const migrationPath = fileURLToPath(
      new URL('../core/database/migrations/0000_silky_vanisher.sql', import.meta.url),
    );
    const migrationSql = readFileSync(migrationPath, 'utf8');
    const expectedIndexes = [...migrationSql.matchAll(/^CREATE (?:UNIQUE )?INDEX "([^"]+)"/gim)]
      .map((match) => match[1])
      .sort();
    const actualIndexes = await pool.query<{ indexname: string }>(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[]) ORDER BY indexname",
      [expectedIndexes],
    );
    expect(expectedIndexes).toHaveLength(72);
    expect(actualIndexes.rows.map((row) => row.indexname)).toEqual(expectedIndexes);

    const types = await pool.query<{
      id_length: number;
      snapshot_type: string;
      money_precision: number;
      money_scale: number;
      created_at_type: string;
    }>(
      "SELECT (SELECT character_maximum_length FROM information_schema.columns WHERE table_schema='public' AND table_name='products' AND column_name='id') AS id_length, " +
        "(SELECT udt_name FROM information_schema.columns WHERE table_schema='public' AND table_name='order_items' AND column_name='product_snapshot') AS snapshot_type, " +
        "(SELECT numeric_precision FROM information_schema.columns WHERE table_schema='public' AND table_name='order_items' AND column_name='unit_price') AS money_precision, " +
        "(SELECT numeric_scale FROM information_schema.columns WHERE table_schema='public' AND table_name='order_items' AND column_name='unit_price') AS money_scale, " +
        "(SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='orders' AND column_name='created_at') AS created_at_type",
    );
    expect(types.rows[0]).toMatchObject({
      id_length: 32,
      snapshot_type: 'jsonb',
      money_precision: 18,
      money_scale: 2,
      created_at_type: 'timestamp with time zone',
    });

    const migration = await pool.query<{ migration_count: string }>(
      'SELECT count(*) AS migration_count FROM drizzle.__drizzle_migrations',
    );
    expect(migration.rows[0]?.migration_count).toBe('3');
  });

  it('enforces keys, references, checks, JSONB snapshots and guest orders', async () => {
    const pool = database?.pool;
    if (!pool) throw new Error('Database client was not initialized.');

    await expectDatabaseFailure(
      () =>
        pool.query(
          'INSERT INTO inventory_items (id, code, name, item_type) VALUES ($1, $2, $3, $4)',
          [ids.inventory, `dbtest_duplicate_${suffix}`, 'duplicate primary key', 'TEST'],
        ),
      '23505',
    );
    await expectDatabaseFailure(
      () =>
        insertVariant({
          id: createEntityId('var'),
          productId: ids.productA,
          sku: skuA,
          variantKey: createVariantKey({ test: 'sku-duplicate' }),
        }),
      '23505',
    );
    await expectDatabaseFailure(
      () =>
        insertVariant({
          id: createEntityId('var'),
          productId: ids.productA,
          sku: `DBTEST-KEY-DUP-${suffix}`,
          variantKey: variantKeyA,
        }),
      '23505',
    );
    await expectDatabaseFailure(
      () =>
        pool.query(
          'INSERT INTO inventory_items (id, code, name, item_type) VALUES ($1, $2, $3, $4)',
          [createEntityId('inv'), inventoryCode, 'duplicate inventory code', 'TEST'],
        ),
      '23505',
    );
    const stockIdentityKey = 'a'.repeat(64);
    await pool.query(
      'INSERT INTO inventory_items (id, code, name, item_type, specifications, product_type_id, stock_identity_key) ' +
        'VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)',
      [ids.identityInventory, `dbtest_identity_${suffix}`, 'Stock identity fixture', 'TEST', '{}', ids.productType, stockIdentityKey],
    );
    await expectDatabaseFailure(
      () => pool.query(
        'INSERT INTO inventory_items (id, code, name, item_type, specifications, product_type_id, stock_identity_key) ' +
          'VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)',
        [createEntityId('inv'), `dbtest_identity_duplicate_${suffix}`, 'Duplicate stock identity', 'TEST', '{}', ids.productType, stockIdentityKey],
      ),
      '23505',
    );
    await expectDatabaseFailure(
      () =>
        pool.query(
          'INSERT INTO inventory_items (id, code, name, item_type, on_hand_qty) VALUES ($1, $2, $3, $4, -1)',
          [createEntityId('inv'), `dbtest_negative_${suffix}`, 'negative stock', 'TEST'],
        ),
      '23514',
    );
    await expectDatabaseFailure(
      () =>
        pool.query(
          'INSERT INTO order_items (id, order_id, variant_id, quantity, unit_price, line_total, product_snapshot) ' +
            'VALUES ($1, $2, $3, -1, 100, -100, $4::jsonb)',
          [createEntityId('oit'), ids.order, ids.variantA, JSON.stringify({ invalidQuantity: true })],
        ),
      '23514',
    );
    await expectDatabaseFailure(
      () => pool.query('UPDATE inventory_items SET reserved_qty = 11 WHERE id = $1', [ids.inventory]),
      '23514',
    );
    await expectDatabaseFailure(
      () =>
        insertVariant({
          id: createEntityId('var'),
          productId: ids.productA,
          sku: `DBTEST-MISSING-INVENTORY-${suffix}`,
          variantKey: createVariantKey({ test: 'missing-inventory' }),
          inventoryItemId: createEntityId('inv'),
        }),
      '23503',
    );
    await expectDatabaseFailure(
      () =>
        pool.query(
          'INSERT INTO product_media (id, product_id, variant_id, media_id) VALUES ($1, $2, $3, $4)',
          [createEntityId('pmi'), ids.productA, ids.variantOtherProduct, ids.media],
        ),
      '23503',
    );

    const fixture = await pool.query<{
      user_id: string | null;
      specifications: { size: string; thickness: number; material: string };
      product_snapshot: { productName: string; variantSku: string };
      customization: { placement: { x: number; y: number }; scale: number };
      source_media_id: string;
      preview_media_id: string;
    }>(
      'SELECT o.user_id, i.specifications, oi.product_snapshot, oi.customization, oi.source_media_id, oi.preview_media_id ' +
        'FROM orders o JOIN order_items oi ON oi.order_id = o.id ' +
        'JOIN inventory_items i ON i.id = $2 WHERE o.id = $1 AND oi.id = $3',
      [ids.order, ids.inventory, ids.orderItemMain],
    );
    expect(fixture.rows[0]).toMatchObject({
      user_id: null,
      specifications: { size: '900x400mm', thickness: 4, material: 'rubber', color: 'black' },
      product_snapshot: { productName: 'Snapshot at order time', variantSku: skuA },
      customization: { placement: { x: 0.25, y: 0.5 }, scale: 1.2 },
      source_media_id: ids.sourceMedia,
      preview_media_id: ids.previewMedia,
    });

    await pool.query(
      "UPDATE products SET name = 'Changed after order' WHERE id = $1",
      [ids.productA],
    );
    await pool.query(
      'UPDATE product_variants SET price = 999, option_values = $2::jsonb WHERE id = $1',
      [ids.variantA, JSON.stringify({ size: 'changed', color: 'red' })],
    );
    const immutableSnapshot = await pool.query<{ product_snapshot: { productName: string; variantSku: string } }>(
      'SELECT product_snapshot FROM order_items WHERE id = $1',
      [ids.orderItemMain],
    );
    expect(immutableSnapshot.rows[0]?.product_snapshot).toEqual({
      productName: 'Snapshot at order time',
      variantSku: skuA,
    });

    await pool.query(
      'INSERT INTO integration_events (id, provider, event_id, event_type, status, payload) ' +
        "VALUES ($1, 'db-test-provider', $2, 'PAYMENT.SETTLED', 'RECEIVED', $3::jsonb)",
      [ids.integrationEvent, eventId, JSON.stringify({ testRun: suffix })],
    );
    await expectDatabaseFailure(
      () =>
        pool.query(
          'INSERT INTO integration_events (id, provider, event_id, event_type, status, payload) ' +
            "VALUES ($1, 'db-test-provider', $2, 'PAYMENT.SETTLED', 'RECEIVED', $3::jsonb)",
          [createEntityId('iev'), eventId, JSON.stringify({ duplicateDelivery: true })],
        ),
      '23505',
    );

    await expectDatabaseFailure(
      () =>
        pool.query(
          "INSERT INTO production_jobs (id, order_item_id, quantity, status) VALUES ($1, $2, 2, 'READY')",
          [ids.productionJob, ids.orderItemRollback],
        ),
      '23514',
    );
    await pool.query(
      "INSERT INTO production_jobs (id, order_item_id, quantity, status, approved_by, approved_at, review_note) " +
        "VALUES ($1, $2, 2, 'READY', $3, now(), 'Approved in DB integration test')",
      [ids.productionJob, ids.orderItemRollback, ids.reviewer],
    );
    const productionApproval = await pool.query<{
      status: string;
      approved_by: string;
      has_approved_at: boolean;
      review_note: string;
    }>(
      'SELECT status, approved_by, approved_at IS NOT NULL AS has_approved_at, review_note ' +
        'FROM production_jobs WHERE id = $1',
      [ids.productionJob],
    );
    expect(productionApproval.rows[0]).toEqual({
      status: 'READY',
      approved_by: ids.reviewer,
      has_approved_at: true,
      review_note: 'Approved in DB integration test',
    });

    const sharedInventory = await pool.query<{ variant_count: string; inventory_item_id: string }>(
      'SELECT count(*) AS variant_count, min(inventory_item_id) AS inventory_item_id ' +
        'FROM product_variants WHERE id = ANY($1::varchar[]) GROUP BY inventory_item_id',
      [[ids.variantA, ids.variantB]],
    );
    expect(sharedInventory.rows).toEqual([{ variant_count: '2', inventory_item_id: ids.inventory }]);
  });

  it('reserves stock atomically, rolls back partial writes, prevents over-reservation and consumes once', async () => {
    const pool = database?.pool;
    if (!pool) throw new Error('Database client was not initialized.');

    const reserveClient = await pool.connect();
    try {
      await reserveClient.query('BEGIN');
      const reserved = await reserveClient.query(
        'UPDATE inventory_items SET reserved_qty = reserved_qty + 3 ' +
          'WHERE id = $1 AND on_hand_qty - reserved_qty >= 3 RETURNING id',
        [ids.inventory],
      );
      expect(reserved.rowCount).toBe(1);
      await reserveClient.query(
        "INSERT INTO stock_reservations (id, order_item_id, inventory_item_id, quantity, status) VALUES ($1, $2, $3, 3, 'HELD')",
        [ids.reservationMain, ids.orderItemMain, ids.inventory],
      );
      await reserveClient.query('COMMIT');
    } catch (error) {
      await reserveClient.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      reserveClient.release();
    }

    const afterHold = await pool.query<{ on_hand_qty: number; reserved_qty: number; available: number }>(
      'SELECT on_hand_qty, reserved_qty, on_hand_qty - reserved_qty AS available FROM inventory_items WHERE id = $1',
      [ids.inventory],
    );
    expect(afterHold.rows[0]).toEqual({ on_hand_qty: 10, reserved_qty: 3, available: 7 });

    const rollbackClient = await pool.connect();
    try {
      await rollbackClient.query('BEGIN');
      await rollbackClient.query(
        'UPDATE inventory_items SET reserved_qty = reserved_qty + 2 WHERE id = $1',
        [ids.inventory],
      );
      await rollbackClient.query(
        "INSERT INTO stock_reservations (id, order_item_id, inventory_item_id, quantity, status) VALUES ($1, $2, $3, 2, 'HELD')",
        [ids.reservationRollback, ids.orderItemRollback, ids.inventory],
      );
      await expectDatabaseFailure(
        () =>
          rollbackClient.query(
            "INSERT INTO stock_movements (id, inventory_item_id, movement_type, quantity_delta, operation_key) VALUES ($1, $2, 'CONSUME', 0, $3)",
            [createEntityId('stm'), ids.inventory, `dbtest-invalid-movement-${suffix}`],
          ),
        '23514',
      );
      await rollbackClient.query('ROLLBACK');
    } catch (error) {
      await rollbackClient.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      rollbackClient.release();
    }
    const afterRollback = await pool.query<{
      reserved_qty: number;
      rolled_back_reservations: string;
    }>(
      'SELECT i.reserved_qty, (SELECT count(*) FROM stock_reservations WHERE id = $2) AS rolled_back_reservations ' +
        'FROM inventory_items i WHERE i.id = $1',
      [ids.inventory, ids.reservationRollback],
    );
    expect(afterRollback.rows[0]).toEqual({ reserved_qty: 3, rolled_back_reservations: '0' });

    const first = await pool.connect();
    const second = await pool.connect();
    let secondUpdate: Promise<{ rowCount: number | null }> | undefined;
    let firstTransactionOpen = false;
    let secondTransactionOpen = false;
    try {
      await first.query('BEGIN');
      firstTransactionOpen = true;
      const firstUpdate = await first.query(
        'UPDATE inventory_items SET reserved_qty = reserved_qty + 5 ' +
          'WHERE id = $1 AND on_hand_qty - reserved_qty >= 5 RETURNING id',
        [ids.inventory],
      );
      expect(firstUpdate.rowCount).toBe(1);
      await first.query(
        "INSERT INTO stock_reservations (id, order_item_id, inventory_item_id, quantity, status) VALUES ($1, $2, $3, 5, 'HELD')",
        [ids.reservationConcurrentA, ids.orderItemConcurrentA, ids.inventory],
      );

      await second.query('BEGIN');
      secondTransactionOpen = true;
      const pidResult = await second.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      const secondPid = pidResult.rows[0]?.pid;
      if (!secondPid) throw new Error('Could not identify the second PostgreSQL session.');
      secondUpdate = second.query(
        'UPDATE inventory_items SET reserved_qty = reserved_qty + 5 ' +
          'WHERE id = $1 AND on_hand_qty - reserved_qty >= 5 RETURNING id',
        [ids.inventory],
      );
      await waitUntilBlocked(secondPid);

      await first.query('COMMIT');
      firstTransactionOpen = false;
      const secondResult = await secondUpdate;
      expect(secondResult.rowCount).toBe(0);
      await second.query('ROLLBACK');
      secondTransactionOpen = false;
    } finally {
      if (firstTransactionOpen) await first.query('ROLLBACK').catch(() => undefined);
      if (secondTransactionOpen) await second.query('ROLLBACK').catch(() => undefined);
      if (secondUpdate) await secondUpdate.catch(() => undefined);
      first.release();
      second.release();
    }

    const afterCompetition = await pool.query<{ reserved_qty: number; reservations: string }>(
      'SELECT i.reserved_qty, (SELECT count(*) FROM stock_reservations WHERE inventory_item_id = i.id AND status = \'HELD\') AS reservations ' +
        'FROM inventory_items i WHERE i.id = $1',
      [ids.inventory],
    );
    expect(afterCompetition.rows[0]).toEqual({ reserved_qty: 8, reservations: '2' });

    const consume = async (): Promise<boolean> => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await client.query(
          'WITH consumed AS (' +
            "UPDATE stock_reservations SET status = 'CONSUMED', consumed_at = now() " +
            "WHERE id = $1 AND status = 'HELD' RETURNING inventory_item_id, quantity) " +
            'UPDATE inventory_items i SET on_hand_qty = i.on_hand_qty - consumed.quantity, ' +
            'reserved_qty = i.reserved_qty - consumed.quantity FROM consumed ' +
            'WHERE i.id = consumed.inventory_item_id AND i.on_hand_qty >= consumed.quantity ' +
            'AND i.reserved_qty >= consumed.quantity RETURNING i.id',
          [ids.reservationMain],
        );
        if (result.rowCount === 1) {
          await client.query(
            "INSERT INTO stock_movements (id, inventory_item_id, movement_type, quantity_delta, reference_type, reference_id, operation_key) " +
              "VALUES ($1, $2, 'CONSUME', -3, 'STOCK_RESERVATION', $3, $4)",
            [createEntityId('stm'), ids.inventory, ids.reservationMain, operationKey],
          );
        }
        await client.query('COMMIT');
        return result.rowCount === 1;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    };

    expect(await consume()).toBe(true);
    expect(await consume()).toBe(false);
    await expectDatabaseFailure(
      () =>
        pool.query(
          "INSERT INTO stock_movements (id, inventory_item_id, movement_type, quantity_delta, operation_key) VALUES ($1, $2, 'CONSUME', -3, $3)",
          [createEntityId('stm'), ids.inventory, operationKey],
        ),
      '23505',
    );

    const release = async (): Promise<boolean> => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const released = await client.query<{ inventory_item_id: string; quantity: number }>(
          "UPDATE stock_reservations SET status = 'RELEASED', released_at = now() " +
            "WHERE id = $1 AND status = 'HELD' RETURNING inventory_item_id, quantity",
          [ids.reservationConcurrentA],
        );
        if (released.rowCount === 1) {
          const inventory = released.rows[0];
          if (!inventory) throw new Error('A released reservation returned no inventory row.');
          const updated = await client.query(
            'UPDATE inventory_items SET reserved_qty = reserved_qty - $2 ' +
              'WHERE id = $1 AND reserved_qty >= $2 RETURNING id',
            [inventory.inventory_item_id, inventory.quantity],
          );
          if (updated.rowCount !== 1) throw new Error('Inventory did not match the released reservation.');
        }
        await client.query('COMMIT');
        return released.rowCount === 1;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    };

    expect(await release()).toBe(true);
    expect(await release()).toBe(false);

    const finalState = await pool.query<{
      on_hand_qty: number;
      reserved_qty: number;
      reservation_status: string;
      released_reservation_status: string;
      movement_count: string;
    }>(
      'SELECT i.on_hand_qty, i.reserved_qty, r.status AS reservation_status, ' +
        '(SELECT status FROM stock_reservations WHERE id = $4) AS released_reservation_status, ' +
        '(SELECT count(*) FROM stock_movements WHERE operation_key = $3) AS movement_count ' +
        'FROM inventory_items i JOIN stock_reservations r ON r.inventory_item_id = i.id ' +
        'WHERE i.id = $1 AND r.id = $2',
      [ids.inventory, ids.reservationMain, operationKey, ids.reservationConcurrentA],
    );
    expect(finalState.rows[0]).toEqual({
      on_hand_qty: 7,
      reserved_qty: 0,
      reservation_status: 'CONSUMED',
      released_reservation_status: 'RELEASED',
      movement_count: '1',
    });
  });
});
