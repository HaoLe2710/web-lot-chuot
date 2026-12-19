import { createHash, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseClient, type DatabaseClient } from '../core/database/client.js';
import * as schema from '../core/database/schema/index.js';
import { createEntityId } from '../core/ids/entity-id.js';
import { createVariantKey } from '../core/shared/variant-key.js';
import { createDrizzleCommerceStore } from '../core/repositories/drizzle-commerce-store.js';
import { createDrizzleInventoryStore } from '../core/repositories/drizzle-inventory-store.js';
import { CartService } from '../ecommerce/cart/cart-service.js';
import type { CheckoutPolicy } from '../ecommerce/checkout/checkout-service.js';
import { CheckoutService } from '../ecommerce/checkout/checkout-service.js';
import { InventoryService } from '../ecommerce/inventory/inventory-service.js';
import type { InventoryStore } from '../core/repositories/inventory-store.js';
import { OrderService } from '../ecommerce/orders/order-service.js';
import { loadConfig } from '../src/config.js';

const useDevelopmentDatabase = process.env.POD_DB_TEST_TARGET === 'development';
const localConnectionString = process.env.COMMERCE_TEST_DATABASE_URL;
const suite = useDevelopmentDatabase || localConnectionString ? describe : describe.skip;
const suffix = randomUUID().replaceAll('-', '');
const policy: CheckoutPolicy = { codEnabled: true, flatShippingFeeVnd: '0.00', taxAmountVnd: '0.00', cancellationEnabled: true };

interface Fixture {
  productTypeId: string;
  inventoryIds: string[];
  productIds: string[];
  variantIds: string[];
  cartId: string;
  tokenHash: string;
  cartItemIds: string[];
}

interface CartInputLine { variantIndex: number; quantity: number }

let pool: Pool | undefined;
let database: DatabaseClient | undefined;
let store: ReturnType<typeof createDrizzleCommerceStore> | undefined;
let cartService: CartService | undefined;
let inventoryService: InventoryService | undefined;
let checkoutService: CheckoutService | undefined;
let orderService: OrderService | undefined;
const fixtures: Fixture[] = [];
let userId: string;

function isLoopbackDatabase(value: string): boolean {
  try {
    const hostname = new URL(value).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  } catch { return false; }
}

async function seedFixture(inventoryQuantities: number[], variantInventoryIndexes: number[], lines: CartInputLine[]): Promise<Fixture> {
  if (!pool) throw new Error('Disposable PostgreSQL was not initialized.');
  const productTypeId = createEntityId('pty');
  const inventoryIds = inventoryQuantities.map(() => createEntityId('inv'));
  const productIds = variantInventoryIndexes.map(() => createEntityId('prd'));
  const variantIds = variantInventoryIndexes.map(() => createEntityId('var'));
  const cartId = createEntityId('crt');
  const tokenHash = createHash('sha256').update(randomUUID()).digest('hex');
  const cartItemIds = lines.map(() => createEntityId('cit'));
  const fixture = { productTypeId, inventoryIds, productIds, variantIds, cartId, tokenHash, cartItemIds };
  fixtures.push(fixture);

  for (let index = 0; index < inventoryIds.length; index += 1) {
    await pool.query('INSERT INTO inventory_items (id, code, name, item_type, on_hand_qty, reserved_qty, status) VALUES ($1, $2, $3, $4, $5, 0, $6)',
      [inventoryIds[index], `COMTEST-${suffix}-${index}-${randomUUID().slice(0, 8)}`, `Commerce test blank ${index}`, 'INTEGRATION_TEST', inventoryQuantities[index], 'ACTIVE']);
  }
  await pool.query('INSERT INTO product_types (id, code, name, default_metadata, is_active) VALUES ($1, $2, $3, $4::jsonb, true)',
    [productTypeId, `comtest_${productTypeId.slice(-12)}`, 'Commerce integration type', JSON.stringify({})]);
  for (let index = 0; index < variantIds.length; index += 1) {
    const productId = productIds[index];
    const variantId = variantIds[index];
    const inventoryId = inventoryIds[variantInventoryIndexes[index] ?? -1];
    if (!productId || !variantId || !inventoryId) throw new Error('Commerce integration fixture has an invalid inventory mapping.');
    await pool.query('INSERT INTO products (id, product_type_id, name, slug, metadata, option_config, status) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)',
      [productId, productTypeId, `Commerce test product ${index}`, `comtest-${suffix}-${productId.slice(-8)}-${index}`, JSON.stringify({}), JSON.stringify({ schemaVersion: 1, options: [] }), 'ACTIVE']);
    await pool.query('INSERT INTO product_variants (id, product_id, sku, variant_key, price, currency, inventory_item_id, option_values, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)',
      [variantId, productId, `COMTEST-${suffix}-${productId.slice(-8)}-${index}`, createVariantKey({ sample: `v${index}` }), '125.50', 'VND', inventoryId, JSON.stringify({}), 'ACTIVE']);
  }
  await pool.query('INSERT INTO carts (id, guest_token_hash, user_id, status) VALUES ($1, $2, NULL, $3)', [cartId, tokenHash, 'ACTIVE']);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const variantId = line ? variantIds[line.variantIndex] : undefined;
    const cartItemId = cartItemIds[index];
    if (!line || !variantId || !cartItemId) throw new Error('Commerce integration fixture has an invalid cart line.');
    await pool.query('INSERT INTO cart_items (id, cart_id, variant_id, quantity) VALUES ($1, $2, $3, $4)', [cartItemId, cartId, variantId, line.quantity]);
  }
  return fixture;
}

async function cleanFixture(fixture: Fixture): Promise<void> {
  if (!pool) return;
  const orders = await pool.query<{ id: string }>('SELECT id FROM orders WHERE guest_access_token_hash = $1', [fixture.tokenHash]).catch(() => ({ rows: [] as Array<{ id: string }> }));
  const orderIds = orders.rows.map(({ id }) => id);
  await pool.query("DELETE FROM idempotency_records WHERE scope = $1 OR (scope LIKE 'admin-order:%' AND split_part(scope, ':', 3) = ANY($2::varchar[]))", [`checkout:${fixture.cartId}:${fixture.tokenHash}`, orderIds]).catch(() => undefined);
  await pool.query("DELETE FROM audit_logs WHERE resource_type = 'order' AND resource_id IN (SELECT id FROM orders WHERE guest_access_token_hash = $1)", [fixture.tokenHash]).catch(() => undefined);
  await pool.query('DELETE FROM stock_movements WHERE inventory_item_id = ANY($1::varchar[])', [fixture.inventoryIds]).catch(() => undefined);
  await pool.query('DELETE FROM stock_reservations WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE guest_access_token_hash = $1))', [fixture.tokenHash]).catch(() => undefined);
  await pool.query('DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE guest_access_token_hash = $1)', [fixture.tokenHash]).catch(() => undefined);
  await pool.query('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE guest_access_token_hash = $1)', [fixture.tokenHash]).catch(() => undefined);
  await pool.query('DELETE FROM orders WHERE guest_access_token_hash = $1', [fixture.tokenHash]).catch(() => undefined);
  await pool.query('DELETE FROM cart_items WHERE cart_id = $1', [fixture.cartId]).catch(() => undefined);
  await pool.query('DELETE FROM carts WHERE id = $1', [fixture.cartId]).catch(() => undefined);
  await pool.query('DELETE FROM product_variants WHERE id = ANY($1::varchar[])', [fixture.variantIds]).catch(() => undefined);
  await pool.query('DELETE FROM products WHERE id = ANY($1::varchar[])', [fixture.productIds]).catch(() => undefined);
  await pool.query('DELETE FROM product_types WHERE id = $1', [fixture.productTypeId]).catch(() => undefined);
  await pool.query('DELETE FROM inventory_items WHERE id = ANY($1::varchar[])', [fixture.inventoryIds]).catch(() => undefined);
}

function checkoutInput(fixture: Fixture, quoteVersion: string) {
  return {
    cartId: fixture.cartId,
    quoteVersion,
    paymentMethod: 'COD' as const,
    contact: { recipientName: 'Integration Customer', phone: '0900000000', email: 'commerce@example.test' },
    shippingAddress: { line1: '1 Test Street', ward: 'Ward 1', district: 'District 1', province: 'HCMC', country: 'VN' as const },
  };
}

suite('Cart, checkout, and orders PostgreSQL integration', () => {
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
      if (!localConnectionString || !isLoopbackDatabase(localConnectionString)) {
        throw new Error('COMMERCE_TEST_DATABASE_URL must point to a disposable PostgreSQL database on loopback.');
      }
      pool = new Pool({ connectionString: localConnectionString, max: 8, connectionTimeoutMillis: 3000 });
    }
    await pool.query('SELECT 1');
    const migration = await pool.query<{ exists: boolean }>("SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'orders' AND column_name = 'guest_access_token_hash') AS exists");
    if (!migration.rows[0]?.exists) throw new Error('Apply migration 0003 to this disposable database before running commerce integration tests.');
    const db = drizzle(pool, { schema });
    store = createDrizzleCommerceStore(db);
    cartService = new CartService(store);
    inventoryService = new InventoryService(createDrizzleInventoryStore(db));
    checkoutService = new CheckoutService(store, cartService, inventoryService, policy);
    orderService = new OrderService(store, inventoryService, policy);
    userId = createEntityId('usr');
    await pool.query('INSERT INTO users (id, email, display_name, status) VALUES ($1, $2, $3, $4)', [userId, `commerce-${suffix}@example.test`, 'Commerce integration', 'ACTIVE']);
  }, 30_000);

  afterEach(async () => {
    while (fixtures.length > 0) {
      const fixture = fixtures.pop();
      if (fixture) await cleanFixture(fixture);
    }
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query('DELETE FROM audit_logs WHERE actor_user_id = $1', [userId]).catch(() => undefined);
    await pool.query('DELETE FROM users WHERE id = $1', [userId]).catch(() => undefined);
    if (database) await database.close();
    else await pool.end();
  });

  it('rejects aggregate demand across variants sharing one blank without creating a partial order', async () => {
    if (!pool || !checkoutService) throw new Error('Commerce integration database was not initialized.');
    const fixture = await seedFixture([10], [0, 0], [{ variantIndex: 0, quantity: 6 }, { variantIndex: 1, quantity: 5 }]);
    const quote = await checkoutService.quoteGuestCart(fixture.tokenHash, fixture.cartId);
    expect(quote.canCheckout).toBe(false);
    expect(quote.blockers.map(({ code }) => code)).toContain('INSUFFICIENT_STOCK');
    await expect(checkoutService.createGuestOrder(fixture.tokenHash, checkoutInput(fixture, quote.quoteVersion), `shared-${suffix}-001`)).rejects.toMatchObject({ code: 'CART_REQUIRES_CHANGES' });

    const state = await pool.query<{ on_hand_qty: number; reserved_qty: number; orders: string; reservations: string }>(
      'SELECT i.on_hand_qty, i.reserved_qty, (SELECT count(*) FROM orders WHERE guest_access_token_hash = $2) AS orders, (SELECT count(*) FROM stock_reservations r JOIN order_items oi ON oi.id = r.order_item_id JOIN orders o ON o.id = oi.order_id WHERE o.guest_access_token_hash = $2) AS reservations FROM inventory_items i WHERE i.id = $1',
      [fixture.inventoryIds[0], fixture.tokenHash],
    );
    expect(state.rows[0]).toEqual({ on_hand_qty: 10, reserved_qty: 0, orders: '0', reservations: '0' });
  });

  it('creates one atomic order, replays idempotently, then releases held stock on cancellation', async () => {
    if (!pool || !checkoutService || !orderService) throw new Error('Commerce integration services were not initialized.');
    const fixture = await seedFixture([100], [0], [{ variantIndex: 0, quantity: 20 }]);
    const quote = await checkoutService.quoteGuestCart(fixture.tokenHash, fixture.cartId);
    expect(quote.canCheckout).toBe(true);
    const input = checkoutInput(fixture, quote.quoteVersion);
    const key = `success-${suffix}-001`;
    const created = await checkoutService.createGuestOrder(fixture.tokenHash, input, key);
    const replay = await checkoutService.createGuestOrder(fixture.tokenHash, input, key);
    expect(created.orderNumber).toBe(replay.orderNumber);
    expect(created.totalAmount).toBe('2510.00');
    expect(created.payment).toMatchObject({
      id: expect.stringMatching(/^pay_/),
      method: 'COD',
      status: 'PENDING',
      provider: null,
      transactionReference: null,
      amount: '2510.00',
      currency: 'VND',
    });
    await expect(checkoutService.createGuestOrder(fixture.tokenHash, { ...input, contact: { ...input.contact, phone: '0900000001' } }, key)).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });

    const beforeCancel = await pool.query<{ on_hand_qty: number; reserved_qty: number; cart_status: string; held: string; snapshot: Record<string, unknown> }>(
      'SELECT i.on_hand_qty, i.reserved_qty, c.status AS cart_status, (SELECT count(*) FROM stock_reservations r JOIN order_items oi ON oi.id = r.order_item_id WHERE oi.order_id = o.id AND r.status = \'HELD\') AS held, (SELECT oi.product_snapshot FROM order_items oi WHERE oi.order_id = o.id LIMIT 1) AS snapshot FROM inventory_items i CROSS JOIN carts c CROSS JOIN orders o WHERE i.id = $1 AND c.id = $2 AND o.guest_access_token_hash = $3',
      [fixture.inventoryIds[0], fixture.cartId, fixture.tokenHash],
    );
    expect(beforeCancel.rows[0]).toMatchObject({ on_hand_qty: 100, reserved_qty: 20, cart_status: 'CHECKED_OUT', held: '1' });
    const snapshot = beforeCancel.rows[0]?.snapshot;
    expect(snapshot).toMatchObject({ product: { name: 'Commerce test product 0' }, variant: { sku: `COMTEST-${suffix}-${fixture.productIds[0]?.slice(-8)}-0`, optionLabels: [] }, publicThumbnailMediaId: null, sale: { unitPrice: '125.50', quantity: 20, lineTotal: '2510.00' } });

    const order = await store?.getOrder(created.id);
    if (!order) throw new Error('Created order could not be loaded.');
    const cancelled = await orderService.cancelOrder(order.id, userId, 'Customer requested cancellation', `cancel-${suffix}-001`, `req-${suffix}`);
    expect(cancelled.status).toBe('CANCELLED');
    const afterCancel = await pool.query<{ on_hand_qty: number; reserved_qty: number; released: string; payment_status: string; audit_reason: string }>(
      'SELECT i.on_hand_qty, i.reserved_qty, (SELECT count(*) FROM stock_reservations r JOIN order_items oi ON oi.id = r.order_item_id WHERE oi.order_id = o.id AND r.status = \'RELEASED\') AS released, (SELECT status FROM payments WHERE order_id = o.id LIMIT 1) AS payment_status, (SELECT details->>\'reason\' FROM audit_logs WHERE resource_type = \'order\' AND resource_id = o.id AND action = \'order.cancelled\' LIMIT 1) AS audit_reason FROM inventory_items i CROSS JOIN orders o WHERE i.id = $1 AND o.id = $2',
      [fixture.inventoryIds[0], order.id],
    );
    expect(afterCancel.rows[0]).toEqual({ on_hand_qty: 100, reserved_qty: 0, released: '1', payment_status: 'PENDING', audit_reason: 'Customer requested cancellation' });
    const retry = await orderService.cancelOrder(order.id, userId, 'Customer requested cancellation', `cancel-${suffix}-001`, `req-${suffix}`);
    expect(retry.status).toBe('CANCELLED');
    const auditCount = await pool.query<{ count: string }>("SELECT count(*) FROM audit_logs WHERE resource_id = $1 AND action = 'order.cancelled'", [order.id]);
    expect(auditCount.rows[0]?.count).toBe('1');
  });

  it('rejects a stale price quote and rolls back a failure after the first reservation', async () => {
    if (!pool || !store || !cartService || !inventoryService || !checkoutService) throw new Error('Commerce integration services were not initialized.');
    const actualInventory = inventoryService;
    const priceFixture = await seedFixture([100], [0], [{ variantIndex: 0, quantity: 1 }]);
    const priceQuote = await checkoutService.quoteGuestCart(priceFixture.tokenHash, priceFixture.cartId);
    await pool.query('UPDATE product_variants SET price = $2 WHERE id = $1', [priceFixture.variantIds[0], '200.00']);
    await expect(checkoutService.createGuestOrder(priceFixture.tokenHash, checkoutInput(priceFixture, priceQuote.quoteVersion), `price-${suffix}-001`)).rejects.toMatchObject({ code: 'PRICING_CHANGED' });

    const rollbackFixture = await seedFixture([40, 40], [0, 1], [{ variantIndex: 0, quantity: 2 }, { variantIndex: 1, quantity: 3 }]);
    const quote = await checkoutService.quoteGuestCart(rollbackFixture.tokenHash, rollbackFixture.cartId);
    let reservationsAttempted = 0;
    const failingInventory = {
      reserveForOrderItemInTransaction: async (transaction: InventoryStore, orderItemId: string, expiresAt: Date | null) => {
        const reservation = await actualInventory.reserveForOrderItemInTransaction(transaction, orderItemId, expiresAt);
        reservationsAttempted += 1;
        if (reservationsAttempted === 1) throw new Error('simulated failure after first reservation');
        return reservation;
      },
    } as unknown as InventoryService;
    const rollbackCheckout = new CheckoutService(store, cartService, failingInventory, policy);
    await expect(rollbackCheckout.createGuestOrder(rollbackFixture.tokenHash, checkoutInput(rollbackFixture, quote.quoteVersion), `rollback-${suffix}-001`)).rejects.toThrow('simulated failure');
    expect(reservationsAttempted).toBe(1);
    const state = await pool.query<{ reserved_qty: number; orders: string; reservations: string; cart_status: string }>(
      'SELECT (SELECT sum(reserved_qty) FROM inventory_items WHERE id = ANY($1::varchar[])) AS reserved_qty, (SELECT count(*) FROM orders WHERE guest_access_token_hash = $2) AS orders, (SELECT count(*) FROM stock_reservations r JOIN order_items oi ON oi.id = r.order_item_id JOIN orders o ON o.id = oi.order_id WHERE o.guest_access_token_hash = $2) AS reservations, (SELECT status FROM carts WHERE id = $3) AS cart_status',
      [rollbackFixture.inventoryIds, rollbackFixture.tokenHash, rollbackFixture.cartId],
    );
    expect(state.rows[0]).toEqual({ reserved_qty: '0', orders: '0', reservations: '0', cart_status: 'ACTIVE' });
  });

  it('allows only one concurrent checkout when two guests compete for shared inventory', async () => {
    if (!pool || !checkoutService) throw new Error('Commerce integration services were not initialized.');
    const first = await seedFixture([10], [0], [{ variantIndex: 0, quantity: 8 }]);
    const second = await seedFixture([10], [0], [{ variantIndex: 0, quantity: 8 }]);
    // Both carts use a second product fixture's catalog variant but the same physical inventory row.
    // Repoint the second variant to the first fixture's shared Inventory Item.
    await pool.query('UPDATE product_variants SET inventory_item_id = $2 WHERE id = $1', [second.variantIds[0], first.inventoryIds[0]]);
    const firstQuote = await checkoutService.quoteGuestCart(first.tokenHash, first.cartId);
    const secondQuote = await checkoutService.quoteGuestCart(second.tokenHash, second.cartId);
    expect(firstQuote.canCheckout).toBe(true);
    expect(secondQuote.canCheckout).toBe(true);
    const outcomes = await Promise.allSettled([
      checkoutService.createGuestOrder(first.tokenHash, checkoutInput(first, firstQuote.quoteVersion), `race-a-${suffix}-001`),
      checkoutService.createGuestOrder(second.tokenHash, checkoutInput(second, secondQuote.quoteVersion), `race-b-${suffix}-001`),
    ]);
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.status === 'rejected')).toHaveLength(1);
    const stock = await pool.query<{ on_hand_qty: number; reserved_qty: number; available_qty: number }>('SELECT on_hand_qty, reserved_qty, on_hand_qty - reserved_qty AS available_qty FROM inventory_items WHERE id = $1', [first.inventoryIds[0]]);
    expect(stock.rows[0]).toEqual({ on_hand_qty: 10, reserved_qty: 8, available_qty: 2 });
  });
});
