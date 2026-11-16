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
  orderItems,
  productMedia,
  productVariants,
  stockReservations,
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

const tableConfigs = applicationTables.map((table) => getTableConfig(table));

describe('Core entity IDs', () => {
  it('generates prefixed 18-character Base58 IDs from the controlled prefix set', () => {
    expect(ENTITY_ID_PREFIXES).toHaveLength(27);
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
  it('exports exactly the approved 31 tables with snake_case identifiers', () => {
    expect(tableConfigs.map((config) => config.name).sort()).toEqual(expectedTables);
    expect(
      tableConfigs.flatMap((config) => config.columns.map((column) => column.name)).every((name) =>
        /^[a-z][a-z0-9_]*$/.test(name),
      ),
    ).toBe(true);
    expect(tableConfigs.reduce((count, config) => count + config.foreignKeys.length, 0)).toBe(45);
    expect(tableConfigs.reduce((count, config) => count + config.checks.length, 0)).toBe(42);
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
    expect(migrationFiles).toHaveLength(1);

    const sql = migrationFiles
      .map((file) => readFileSync(`${migrationDirectory}/${file}`, 'utf8'))
      .join('\n');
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
      tableConfigs.reduce((count, config) => count + config.checks.length, 0),
    );
  });
});
