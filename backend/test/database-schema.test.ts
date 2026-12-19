import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { createEntityId, ENTITY_ID_PREFIXES, isEntityIdForPrefix } from '../core/ids/entity-id.js';
import { createVariantKey } from '../core/shared/variant-key.js';
import { isJsonObject } from '../core/database/schema/shared.js';
import {
  applicationTables,
  inventoryItems,
  mediaAssets,
  orderItems,
  paymentEvents,
  payments,
  productMedia,
  productVariants,
  stockReservations,
  shipmentEvents,
  shipments,
} from '../core/database/schema/index.js';

const expectedTables = [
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
  'payment_events',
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
  'shipment_events',
  'shipments',
  'stock_movements',
  'stock_reservations',
  'user_auth_providers',
  'user_credentials',
  'user_roles',
  'users',
];

const tableConfigs = applicationTables.map((table) => getTableConfig(table));

describe('Core entity IDs', () => {
  it('generates prefixed 18-character Base58 IDs from the controlled prefix set', () => {
    expect(ENTITY_ID_PREFIXES).toHaveLength(30);
    for (const prefix of ENTITY_ID_PREFIXES) {
      const id = createEntityId(prefix);
      expect(id).toMatch(/^[a-z]+_[1-9A-HJ-NP-Za-km-z]{18}$/);
      expect(isEntityIdForPrefix(id, prefix)).toBe(true);
      expect(isEntityIdForPrefix(id, 'usr')).toBe(prefix === 'usr');
    }
    expect(isEntityIdForPrefix('prd_0'.padEnd(22, '1'), 'prd')).toBe(false);
  });
});

describe('JSONB and variant key validation', () => {
  it('accepts nested JSON metadata objects and rejects values PostgreSQL JSONB cannot represent', () => {
    expect(isJsonObject({ schemaVersion: 1, options: ['matte', { code: 'size', value: 'M' }] })).toBe(
      true,
    );
    expect(isJsonObject([])).toBe(false);
    expect(isJsonObject({ value: Number.NaN })).toBe(false);
    expect(isJsonObject({ value: undefined })).toBe(false);
    expect(isJsonObject({ value: () => 'not JSON' })).toBe(false);
  });

  it('hashes option values canonically so key order does not create another Variant', () => {
    expect(createVariantKey({ size: 'M', color: 'black' })).toBe(
      createVariantKey({ color: 'black', size: 'M' }),
    );
    expect(createVariantKey({ size: 'M', color: 'black' })).not.toBe(
      createVariantKey({ size: 'L', color: 'black' }),
    );
  });
});

describe('Drizzle schema and generated migration', () => {
  it('exports the commerce schema with snake_case identifiers', () => {
    expect(tableConfigs.map((config) => config.name).sort()).toEqual(expectedTables);
    expect(
      tableConfigs.flatMap((config) => config.columns.map((column) => column.name)).every((name) =>
        /^[a-z][a-z0-9_]*$/.test(name),
      ),
    ).toBe(true);
    expect(tableConfigs.reduce((count, config) => count + config.foreignKeys.length, 0)).toBe(53);
    expect(tableConfigs.reduce((count, config) => count + config.checks.length, 0)).toBe(63);
  });

  it('stores media purpose, provider folder and Product/Variant upload targets independently of storage_key', () => {
    const config = getTableConfig(mediaAssets);
    expect(config.columns.map((column) => column.name)).toEqual(expect.arrayContaining([
      'storage_key', 'asset_folder', 'media_purpose', 'target_product_id', 'target_variant_id',
    ]));
    expect(config.foreignKeys.map((foreignKey) => foreignKey.getName())).toEqual(expect.arrayContaining([
      'media_assets_target_product_id_products_id_fk',
      'media_assets_target_variant_id_product_variants_id_fk',
    ]));
    expect(config.checks.map((constraint) => constraint.name)).toEqual(expect.arrayContaining([
      'media_assets_target_variant_product_ck',
      'media_assets_designed_target_ck',
    ]));
  });

  it('uses a real composite foreign key to keep variant media within the same Product', () => {
    const config = getTableConfig(productMedia);
    const composite = config.foreignKeys.find(
      (foreignKey) => foreignKey.getName() === 'product_media_variant_product_fk',
    );
    expect(composite).toBeDefined();
    expect(composite?.reference().columns.map((column) => column.name)).toEqual([
      'product_id',
      'variant_id',
    ]);
    expect(composite?.reference().foreignColumns.map((column) => column.name)).toEqual([
      'product_id',
      'id',
    ]);
  });

  it('declares the Variant, inventory and transaction invariants in the database schema', () => {
    const variantIndexes = getTableConfig(productVariants).indexes;
    expect(variantIndexes.map((index) => index.config.name)).toEqual(
      expect.arrayContaining([
        'product_variants_sku_uq',
        'product_variants_product_key_uq',
        'product_variants_default_uq',
      ]),
    );
    expect(
      getTableConfig(productVariants).uniqueConstraints.map((constraint) => constraint.getName()),
    ).toContain('product_variants_product_id_uq');
    expect(getTableConfig(inventoryItems).checks.map((constraint) => constraint.name)).toEqual(
      expect.arrayContaining([
        'inventory_items_on_hand_ck',
        'inventory_items_reserved_ck',
        'inventory_items_available_ck',
      ]),
    );
    expect(getTableConfig(stockReservations).foreignKeys).toHaveLength(2);
    expect(getTableConfig(payments).columns.map((column) => column.name)).toEqual(expect.arrayContaining([
      'provider_reference', 'idempotency_key', 'amount_minor_units', 'failure_reason',
    ]));
    expect(getTableConfig(payments).checks.map((constraint) => constraint.name)).toEqual(expect.arrayContaining([
      'payments_mock_method_ck', 'payments_amount_minor_units_ck',
    ]));
    expect(getTableConfig(paymentEvents).indexes.map((index) => index.config.name)).toContain('payment_events_provider_event_uq');
    expect(getTableConfig(paymentEvents).checks.map((constraint) => constraint.name)).toEqual(expect.arrayContaining([
      'payment_events_type_ck', 'payment_events_currency_ck',
    ]));
    expect(getTableConfig(shipments).indexes.map((index) => index.config.name)).toContain('shipments_order_uq');
    expect(getTableConfig(shipmentEvents).indexes.map((index) => index.config.name)).toContain('shipment_events_provider_event_uq');
    expect(getTableConfig(shipmentEvents).checks.map((constraint) => constraint.name)).toEqual(expect.arrayContaining([
      'shipment_events_previous_status_ck', 'shipment_events_location_ck',
    ]));
    expect(getTableConfig(orderItems).columns.find((column) => column.name === 'product_snapshot')?.dataType).toBe(
      'json',
    );
  });

  it('matches versioned migration DDL to Drizzle metadata and contains no destructive drops', () => {
    const migrationDirectory = fileURLToPath(
      new URL('../core/database/migrations/', import.meta.url),
    );
    const migrationFiles = readdirSync(migrationDirectory)
      .filter((file) => /^\d+.*\.sql$/.test(file))
      .sort();
    expect(migrationFiles).toHaveLength(5);

    const sql = migrationFiles
      .map((file) => readFileSync(`${migrationDirectory}/${file}`, 'utf8'))
      .join('\n');
    const mediaPathMigration = readFileSync(
      `${migrationDirectory}/0001_media_path_configuration.sql`,
      'utf8',
    );
    expect(mediaPathMigration).toMatch(/ADD COLUMN "asset_folder" text/i);
    expect(mediaPathMigration).toMatch(/ADD COLUMN "target_product_id" varchar\(32\)/i);
    expect(mediaPathMigration).toMatch(/ADD COLUMN "target_variant_id" varchar\(32\)/i);
    expect(mediaPathMigration).toMatch(/FOREIGN KEY .* NOT VALID/i);
    expect(mediaPathMigration).not.toMatch(
      /^\s*(?:DROP|TRUNCATE|DELETE\s+FROM|UPDATE\s+\S+\s+SET)\b/im,
    );
    const catalogInventoryMigration = readFileSync(`${migrationDirectory}/0002_catalog_inventory_v2.sql`, 'utf8');
    expect(catalogInventoryMigration).toMatch(/ADD COLUMN "product_type_id" varchar\(32\)/i);
    expect(catalogInventoryMigration).toMatch(/ADD COLUMN "legacy_specifications" jsonb/i);
    expect(catalogInventoryMigration).toMatch(/ADD COLUMN "stock_identity_key" char\(64\)/i);
    expect(catalogInventoryMigration).toMatch(/CREATE UNIQUE INDEX "inventory_items_stock_identity_uq"/i);
    expect(catalogInventoryMigration).not.toMatch(/^\s*(?:DROP|TRUNCATE|DELETE\s+FROM|UPDATE\s+\S+\s+SET)\b/im);
    const guestOrderMigration = readFileSync(`${migrationDirectory}/0003_slippery_madame_hydra.sql`, 'utf8');
    expect(guestOrderMigration).toMatch(/ADD COLUMN "guest_access_token_hash" char\(64\)/i);
    expect(guestOrderMigration).toMatch(/CREATE INDEX "orders_guest_token_created_idx"/i);
    expect(guestOrderMigration).not.toMatch(/^\s*(?:DROP|TRUNCATE|DELETE\s+FROM|UPDATE\s+\S+\s+SET)\b/im);
    const paymentShipmentMigrationName = migrationFiles.find((file) => file.startsWith('0004_'));
    expect(paymentShipmentMigrationName).toBeDefined();
    const paymentShipmentMigration = readFileSync(`${migrationDirectory}/${paymentShipmentMigrationName}`, 'utf8');
    expect(paymentShipmentMigration).toMatch(/ADD COLUMN "idempotency_key" varchar\(160\)/i);
    expect(paymentShipmentMigration).toMatch(/CREATE TABLE "payment_events"/i);
    expect(paymentShipmentMigration).toMatch(/CREATE TABLE "shipments"/i);
    expect(paymentShipmentMigration).toMatch(/CREATE TABLE "shipment_events"/i);
    expect(paymentShipmentMigration).toMatch(/payments_order_idempotency_key_uq/i);
    expect(paymentShipmentMigration).toMatch(/payments_mock_method_ck/i);
    expect(paymentShipmentMigration).toMatch(/payment_events_provider_event_uq/i);
    expect(paymentShipmentMigration).toMatch(/shipment_events_provider_event_uq/i);
    expect(paymentShipmentMigration).toMatch(/shipments_tracking_number_uq/i);
    expect(paymentShipmentMigration).not.toMatch(/^\s*(?:DROP|TRUNCATE|DELETE\s+FROM)\b/im);
    const createdTables = [...sql.matchAll(/^CREATE TABLE "([^"]+)"/gim)].map((match) => match[1]);
    expect(createdTables.sort()).toEqual(expectedTables);
    expect(sql).not.toMatch(/\bDROP\s+(?:TABLE|INDEX|SCHEMA)\b/i);
    const referencedUniqueConstraint = sql.indexOf(
      'CONSTRAINT "product_variants_product_id_uq" UNIQUE("product_id","id")',
    );
    const compositeForeignKey = sql.indexOf(
      'CONSTRAINT "product_media_variant_product_fk" FOREIGN KEY ("product_id","variant_id")',
    );
    expect(referencedUniqueConstraint).toBeGreaterThanOrEqual(0);
    expect(compositeForeignKey).toBeGreaterThan(referencedUniqueConstraint);
    expect([...sql.matchAll(/\bFOREIGN KEY\s*\(/gi)]).toHaveLength(
      tableConfigs.reduce((count, config) => count + config.foreignKeys.length, 0),
    );
    expect([...sql.matchAll(/^CREATE (?:UNIQUE )?INDEX /gim)]).toHaveLength(
      tableConfigs.reduce((count, config) => count + config.indexes.length, 0),
    );
    expect([...sql.matchAll(/\bCHECK\s*\(/gi)]).toHaveLength(
      tableConfigs.reduce((count, config) => count + config.checks.length, 0) + 1,
    );
  });
});
