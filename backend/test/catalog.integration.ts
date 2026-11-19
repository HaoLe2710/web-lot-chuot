import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseClient, type DatabaseClient } from '../core/database/client.js';
import { createDrizzleCatalogStore } from '../core/repositories/drizzle-catalog-store.js';
import { createDrizzleIdentityStore } from '../core/repositories/drizzle-identity-store.js';
import { ProductCatalogService } from '../ecommerce/catalog/product-service.js';
import { TaxonomyService } from '../ecommerce/catalog/taxonomy-service.js';
import { createIdentityService, type IdentityService } from '../identity/identity-service.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { FastifyInstance } from 'fastify';

const suffix = randomBytes(6).toString('hex');
const email = `catalog-dbtest-${suffix}@invalid.example`;
const password = `${randomBytes(32).toString('base64url')}aA1!`;
const typeCode = `dbcat_type_${suffix}`;
const metadataCode = `dbcat_material_${suffix}`;
const categorySlug = `dbcat-category-${suffix}`;
const productSlug = `dbcat-product-${suffix}`;
const rollbackSlug = `dbcat-rollback-${suffix}`;
const skuSmall = `DBCAT-${suffix}-S`.toUpperCase();
const skuLarge = `DBCAT-${suffix}-L`.toUpperCase();
const skuInactive = `DBCAT-${suffix}-I`.toUpperCase();

let database: DatabaseClient | undefined;
let app: FastifyInstance | undefined;
let identity: IdentityService | undefined;
let adminToken = '';
let productTypeId = '';
let categoryId = '';
let productId = '';
let variantLargeId = '';

function responseData<T>(response: { json(): unknown }): T {
  return (response.json() as { data: T }).data;
}

async function cleanup(): Promise<void> {
  const pool = database?.pool;
  if (!pool) return;
  const productRows = await pool.query<{ id: string }>('SELECT id FROM products WHERE slug IN ($1, $2)', [productSlug, rollbackSlug]);
  for (const row of productRows.rows) {
    await pool.query('DELETE FROM product_variants WHERE product_id = $1', [row.id]);
    await pool.query('DELETE FROM products WHERE id = $1', [row.id]);
  }
  await pool.query('DELETE FROM categories WHERE slug = $1', [categorySlug]);
  await pool.query('DELETE FROM product_types WHERE code = $1', [typeCode]);
  await pool.query('DELETE FROM product_metadata WHERE code = $1', [`dbcat_extra_${suffix}`]);
  await pool.query('DELETE FROM product_metadata WHERE code = $1', [metadataCode]);
  const user = await pool.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [email]);
  for (const row of user.rows) {
    await pool.query('UPDATE refresh_tokens SET replaced_by_id = NULL WHERE user_id = $1', [row.id]);
    await pool.query('DELETE FROM refresh_tokens WHERE user_id = $1', [row.id]);
    await pool.query('DELETE FROM auth_action_tokens WHERE user_id = $1', [row.id]);
    await pool.query('DELETE FROM user_auth_providers WHERE user_id = $1', [row.id]);
    await pool.query('DELETE FROM user_credentials WHERE user_id = $1', [row.id]);
    await pool.query('DELETE FROM user_roles WHERE user_id = $1', [row.id]);
    await pool.query('DELETE FROM users WHERE id = $1', [row.id]);
  }
}

describe('catalog lifecycle on PostgreSQL', () => {
  beforeAll(async () => {
    if (process.env.POD_DB_TEST_TARGET !== 'development') {
      throw new Error('Set POD_DB_TEST_TARGET=development after confirming DATABASE_URL points to the Development database.');
    }
    const loadedConfig = loadConfig({ ...process.env, NODE_ENV: 'test' });
    if (!loadedConfig.databaseUrl) throw new Error('DATABASE_URL is required for catalog integration tests.');
    const config = { ...loadedConfig, authJwtSecret: loadedConfig.authJwtSecret ?? randomBytes(48).toString('base64url') };
    database = createDatabaseClient({ ...config, pgPoolMax: Math.max(3, Math.min(config.pgPoolMax, 4)) });
    const inspection = await database.inspect();
    expect(inspection.tlsEncrypted).toBe(true);
    const databaseName = await database.pool.query<{ name: string }>('SELECT current_database() AS name');
    expect(databaseName.rows[0]?.name).not.toMatch(/prod(uction)?/i);

    const store = createDrizzleCatalogStore(database.db);
    const identityStore = createDrizzleIdentityStore(database.db);
    identity = createIdentityService(identityStore, config.authJwtSecret);
    await identity.bootstrapAdmin(email, password, 'Catalog database integration');
    const taxonomy = new TaxonomyService(store);
    await taxonomy.createMetadata({
      code: metadataCode,
      name: `DB integration material ${suffix}`,
      dataType: 'text',
      config: { schemaVersion: 1, required: true, minLength: 3, maxLength: 120 },
    });
    const productType = await taxonomy.createProductType({
      code: typeCode,
      name: `DB integration product ${suffix}`,
      defaultMetadata: { schemaVersion: 1, fields: [metadataCode] },
    });
    productTypeId = productType.id;
    const category = await taxonomy.createCategory({ name: `DB integration category ${suffix}`, slug: categorySlug });
    categoryId = category.id;
    app = await buildApp({
      config,
      database,
      identity,
      catalog: { taxonomy, products: new ProductCatalogService(store) },
      adminWritesEnabled: true,
    });
  }, 60_000);

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await app?.close();
      if (!app) await database?.close();
    }
  }, 60_000);

  it('creates, validates, publishes, serves, transitions and cleans a product using the generated REST contract', async () => {
    if (!app) throw new Error('Integration API did not initialize.');
    const anonymousAdmin = await app.inject({ method: 'GET', url: '/api/v1/admin/catalog/products' });
    expect(anonymousAdmin.statusCode).toBe(401);

    const throttled = [];
    for (let index = 0; index < 6; index += 1) {
      throttled.push(await app.inject({ method: 'POST', url: '/api/v1/admin/auth/login', remoteAddress: '192.0.2.77', payload: { email: `missing-${suffix}@invalid.example`, password: 'wrong' } }));
    }
    expect(throttled.slice(0, 5).every((response) => response.statusCode === 401)).toBe(true);
    expect(throttled[5]?.statusCode).toBe(429);

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/auth/login',
      payload: { email, password },
    });
    expect(login.statusCode).toBe(200);
    const authData = responseData<{ accessToken: string; refreshToken: string }>(login);
    adminToken = authData.accessToken;
    const authorization = { authorization: `Bearer ${adminToken}` };

    const metadataResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/catalog/metadata',
      headers: authorization,
      payload: {
        code: `dbcat_extra_${suffix}`,
        name: `DB integration optional metadata ${suffix}`,
        dataType: 'select',
        config: { schemaVersion: 1, options: [{ value: 'matte', label: 'Matte' }] },
      },
    });
    expect(metadataResponse.statusCode).toBe(201);
    expect(responseData<{ id: string }>(metadataResponse).id).toMatch(/^pmd_/);

    const publicDraft = await app.inject({ method: 'GET', url: `/api/v1/products/${productSlug}` });
    expect(publicDraft.statusCode).toBe(404);

    const createBody = {
      productTypeId,
      name: `DB integration product ${suffix}`,
      slug: productSlug,
      description: 'Real PostgreSQL catalog lifecycle fixture.',
      metadata: { [metadataCode]: 'Cotton canvas' },
      optionConfig: {
        schemaVersion: 1,
        options: [{ code: 'size', label: 'Size', values: ['Small', 'Large', 'Display'], required: true }],
      },
      categories: [{ categoryId, isPrimary: true }],
      variants: [
        {
          sku: skuSmall,
          optionValues: { size: 'Small' },
          price: '129000',
          isDefault: true,
          status: 'ACTIVE',
          printConfig: { schemaVersion: 1, notes: 'Catalog note only.' },
        },
        { sku: skuLarge, optionValues: { size: 'Large' }, price: '249000.00', status: 'ACTIVE' },
        { sku: skuInactive, optionValues: { size: 'Display' }, price: '500000', status: 'INACTIVE' },
      ],
    };

    const created = await app.inject({
      method: 'POST', url: '/api/v1/admin/catalog/products', headers: authorization, payload: createBody,
    });
    expect(created.statusCode).toBe(201);
    const createdData = responseData<{ product: { id: string }; categories: Array<{ id: string; isPrimary: boolean }>; variants: Array<{ id: string; sku: string; price: string; variantKey: string }> }>(created);
    productId = createdData.product.id;
    variantLargeId = createdData.variants.find(({ sku }) => sku === skuLarge)?.id ?? '';
    expect(createdData.variants.map(({ sku }) => sku)).toEqual(expect.arrayContaining([skuSmall, skuLarge, skuInactive]));
    expect(createdData.categories).toEqual([expect.objectContaining({ id: categoryId, isPrimary: true })]);
    expect(createdData.variants.map(({ variantKey }) => variantKey)).toEqual(expect.arrayContaining([expect.stringMatching(/^[0-9a-f]{64}$/)]));
    expect(createdData.variants.find(({ sku }) => sku === skuLarge)?.price).toBe('249000.00');

    const duplicateSlug = await app.inject({
      method: 'POST', url: '/api/v1/admin/catalog/products', headers: authorization,
      payload: { ...createBody, name: `Duplicate slug ${suffix}`, variants: [] },
    });
    expect(duplicateSlug.statusCode).toBe(409);

    const checklist = await app.inject({
      method: 'GET', url: `/api/v1/admin/catalog/products/${productId}/publish-checklist`, headers: authorization,
    });
    expect(checklist.statusCode).toBe(200);
    expect(responseData(checklist)).toEqual({ publishable: true, violations: [] });

    const beforePublication = await app.inject({ method: 'GET', url: `/api/v1/products?search=${encodeURIComponent(suffix)}` });
    expect(responseData<unknown[]>(beforePublication)).toHaveLength(0);

    const published = await app.inject({
      method: 'POST', url: `/api/v1/admin/catalog/products/${productId}/publish`, headers: authorization,
    });
    expect(published.statusCode).toBe(200);
    expect(responseData<{ product: { status: string } }>(published).product.status).toBe('ACTIVE');

    const publicList = await app.inject({ method: 'GET', url: `/api/v1/products?search=${encodeURIComponent(suffix)}` });
    expect(publicList.statusCode).toBe(200);
    expect(responseData<Array<{ id: string; slug: string }>>(publicList)).toEqual([expect.objectContaining({ id: productId, slug: productSlug })]);
    const publicDetail = await app.inject({ method: 'GET', url: `/api/v1/products/${productSlug}` });
    expect(publicDetail.statusCode).toBe(200);
    const publicProduct = responseData<{ variants: Array<{ sku: string | null; isDefault: boolean; status: string; availability: string }>; metadata: unknown[] }>(publicDetail);
    expect(publicProduct.variants.map(({ sku }) => sku)).toEqual([skuSmall, null, skuLarge]);
    expect(publicProduct.variants[1]).toMatchObject({ sku: null, status: 'INACTIVE', availability: 'UNAVAILABLE' });
    expect(publicProduct.variants.find(({ sku }) => sku === skuSmall)?.isDefault).toBe(true);
    expect(JSON.stringify(publicProduct)).not.toContain('Catalog note only.');

    const switchedDefault = await app.inject({
      method: 'POST', url: `/api/v1/admin/catalog/products/${productId}/variants/${variantLargeId}/set-default`, headers: authorization,
    });
    expect(switchedDefault.statusCode).toBe(200);
    const updatedPublic = await app.inject({ method: 'GET', url: `/api/v1/products/${productSlug}` });
    expect(responseData<{ variants: Array<{ sku: string; isDefault: boolean }> }>(updatedPublic).variants.find(({ sku }) => sku === skuLarge)?.isDefault).toBe(true);

    const categoryInUse = await app.inject({
      method: 'PATCH', url: `/api/v1/admin/catalog/categories/${categoryId}`, headers: authorization,
      payload: { status: 'INACTIVE' },
    });
    expect(categoryInUse.statusCode).toBe(409);
    expect((categoryInUse.json() as { code: string }).code).toBe('CATEGORY_IN_USE');

    const duplicateSku = await app.inject({
      method: 'POST', url: '/api/v1/admin/catalog/products', headers: authorization,
      payload: { ...createBody, slug: rollbackSlug, variants: [{ sku: skuSmall, optionValues: { size: 'Small' }, price: '100', isDefault: true }] },
    });
    expect(duplicateSku.statusCode).toBe(409);
    const rolledBack = await database?.pool.query<{ count: string }>('SELECT count(*) AS count FROM products WHERE slug = $1', [rollbackSlug]);
    expect(rolledBack?.rows[0]?.count).toBe('0');

    const unpublish = await app.inject({
      method: 'POST', url: `/api/v1/admin/catalog/products/${productId}/unpublish`, headers: authorization,
    });
    expect(unpublish.statusCode).toBe(200);
    expect(responseData<{ product: { status: string } }>(unpublish).product.status).toBe('DRAFT');
    expect((await app.inject({ method: 'GET', url: `/api/v1/products/${productSlug}` })).statusCode).toBe(404);

    const archive = await app.inject({
      method: 'POST', url: `/api/v1/admin/catalog/products/${productId}/archive`, headers: authorization,
    });
    expect(archive.statusCode).toBe(200);
    expect(responseData<{ product: { status: string } }>(archive).product.status).toBe('ARCHIVED');
    expect((await app.inject({ method: 'GET', url: `/api/v1/products?search=${encodeURIComponent(suffix)}` })).statusCode).toBe(200);
    expect(responseData<unknown[]>(await app.inject({ method: 'GET', url: `/api/v1/products?search=${encodeURIComponent(suffix)}` }))).toHaveLength(0);

    const invalidMoney = await app.inject({
      method: 'POST', url: '/api/v1/admin/catalog/products', headers: authorization,
      payload: { ...createBody, slug: `dbcat-fraction-${suffix}`, variants: [{ sku: `DBCAT-${suffix}-F`, optionValues: { size: 'Small' }, price: '99.50', isDefault: true }] },
    });
    expect(invalidMoney.statusCode).toBe(400);

    const rotated = await app.inject({ method: 'POST', url: '/api/v1/admin/auth/refresh', payload: { refreshToken: authData.refreshToken } });
    expect(rotated.statusCode).toBe(200);
    const replacement = responseData<{ refreshToken: string }>(rotated).refreshToken;
    const reused = await app.inject({ method: 'POST', url: '/api/v1/admin/auth/refresh', payload: { refreshToken: authData.refreshToken } });
    expect(reused.statusCode).toBe(401);
    const familyRevoked = await app.inject({ method: 'POST', url: '/api/v1/admin/auth/refresh', payload: { refreshToken: replacement } });
    expect(familyRevoked.statusCode).toBe(401);

    const writesDisabledApp = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' }),
      identity: identity as IdentityService,
      catalog: { taxonomy: new TaxonomyService(createDrizzleCatalogStore(database!.db)), products: new ProductCatalogService(createDrizzleCatalogStore(database!.db)) },
      adminWritesEnabled: false,
    });
    try {
      const disabled = await writesDisabledApp.inject({
        method: 'POST', url: '/api/v1/admin/catalog/products', headers: { authorization: `Bearer ${adminToken}` },
        payload: createBody,
      });
      expect(disabled.statusCode).toBe(503);
    } finally {
      await writesDisabledApp.close();
    }

  }, 120_000);
});
