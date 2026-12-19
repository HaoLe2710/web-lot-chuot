import { and, asc, count, desc, eq, exists, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { DatabaseClient } from '../database/client.js';
import {
  auditLogs,
  cartItems,
  carts,
  idempotencyRecords,
  inventoryItems,
  mediaAssets,
  orderItems,
  orders,
  paymentEvents,
  payments,
  productionJobs,
  productMedia,
  productTypes,
  productVariants,
  products,
  stockReservations,
  shipmentEvents,
  shipments,
  users,
} from '../database/schema/tables.js';
import { createEntityId } from '../ids/entity-id.js';
import { createDrizzleInventoryStore } from './drizzle-inventory-store.js';
import type { JsonObject } from '../database/schema/shared.js';
import type {
  AdminOrderQuery,
  CartSaleLine,
  CommerceStore,
  CommerceTransaction,
  CreatePaymentInput,
  CreateOrderInput,
  CreateOrderItemInput,
  PublicProductMediaCandidate,
} from './commerce-store.js';

type Database = DatabaseClient['db'];
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type Executor = Database | Transaction;

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function orderConditions(query: AdminOrderQuery, db: Executor): SQL[] {
  const conditions: SQL[] = [];
  if (query.search) conditions.push(ilike(orders.orderNumber, `%${escapeLike(query.search)}%`));
  if (query.customerSearch) {
    const pattern = `%${escapeLike(query.customerSearch)}%`;
    conditions.push(or(
      sql`${orders.contactInfo}->>'recipientName' ILIKE ${pattern}`,
      sql`${orders.contactInfo}->>'phone' ILIKE ${pattern}`,
      sql`${orders.contactInfo}->>'email' ILIKE ${pattern}`,
    )!);
  }
  if (query.status) conditions.push(eq(orders.status, query.status));
  if (query.createdFrom) conditions.push(sql`${orders.createdAt} >= ${query.createdFrom}`);
  if (query.createdTo) conditions.push(sql`${orders.createdAt} <= ${query.createdTo}`);
  if (query.paymentStatus || query.paymentMethod) {
    const paymentConditions: SQL[] = [eq(payments.orderId, orders.id)];
    if (query.paymentStatus) paymentConditions.push(eq(payments.status, query.paymentStatus));
    if (query.paymentMethod) paymentConditions.push(eq(payments.method, query.paymentMethod));
    conditions.push(exists(db.select({ id: payments.id }).from(payments).where(and(...paymentConditions))));
  }
  return conditions;
}

class DrizzleCommerceStore implements CommerceStore {
  constructor(private readonly db: Executor) {}

  async transaction<T>(work: (transaction: CommerceTransaction) => Promise<T>): Promise<T> {
    if (!('transaction' in this.db)) throw new Error('Cannot start a nested commerce transaction.');
    return this.db.transaction((tx) => work({
      commerce: new DrizzleCommerceStore(tx),
      inventory: createDrizzleInventoryStore(tx),
    }));
  }

  async findActiveGuestCart(tokenHash: string, lock = false) {
    const query = this.db.select().from(carts)
      .where(and(eq(carts.guestTokenHash, tokenHash), eq(carts.status, 'ACTIVE'))).limit(1);
    const [row] = lock ? await query.for('update') : await query;
    return row ?? null;
  }

  async createGuestCart(tokenHash: string) {
    const [row] = await this.db.insert(carts).values({
      id: createEntityId('crt'),
      guestTokenHash: tokenHash,
      userId: null,
      status: 'ACTIVE',
      expiresAt: null,
    }).returning();
    if (!row) throw new Error('Guest cart insert returned no row.');
    return row;
  }

  async getCart(id: string, lock = false) {
    const query = this.db.select().from(carts).where(eq(carts.id, id)).limit(1);
    const [row] = lock ? await query.for('update') : await query;
    return row ?? null;
  }

  async listCartItems(cartId: string, lock = false) {
    const query = this.db.select().from(cartItems).where(eq(cartItems.cartId, cartId))
      .orderBy(asc(cartItems.createdAt), asc(cartItems.id));
    return lock ? query.for('update') : query;
  }

  async listCartSaleLines(variantIds: string[]): Promise<CartSaleLine[]> {
    if (variantIds.length === 0) return [];
    return this.db.select({
      variantId: productVariants.id,
      productId: products.id,
      productName: products.name,
      productSlug: products.slug,
      productStatus: products.status,
      productTypeId: productTypes.id,
      productTypeName: productTypes.name,
      productTypeCode: productTypes.code,
      productTypeActive: productTypes.isActive,
      optionConfig: products.optionConfig,
      variantSku: productVariants.sku,
      variantOptionValues: productVariants.optionValues,
      variantPrice: productVariants.price,
      variantCurrency: productVariants.currency,
      variantStatus: productVariants.status,
      variantInventoryItemId: productVariants.inventoryItemId,
      inventoryItemName: inventoryItems.name,
      inventoryItemCode: inventoryItems.code,
      inventorySpecifications: inventoryItems.specifications,
      inventoryUnit: inventoryItems.unit,
      inventoryStatus: inventoryItems.status,
      onHandQty: inventoryItems.onHandQty,
      reservedQty: inventoryItems.reservedQty,
      artworkMediaId: productVariants.artworkMediaId,
    }).from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .innerJoin(productTypes, eq(productTypes.id, products.productTypeId))
      .leftJoin(inventoryItems, eq(inventoryItems.id, productVariants.inventoryItemId))
      .where(inArray(productVariants.id, variantIds));
  }

  async listPublicProductMedia(productIds: string[], variantIds: string[]): Promise<PublicProductMediaCandidate[]> {
    if (productIds.length === 0) return [];
    const variantFilter = variantIds.length > 0
      ? or(isNull(productMedia.variantId), inArray(productMedia.variantId, variantIds))
      : isNull(productMedia.variantId);
    return this.db.select({
      productId: productMedia.productId,
      variantId: productMedia.variantId,
      mediaId: mediaAssets.id,
      storageKey: mediaAssets.storageKey,
      isPrimary: productMedia.isPrimary,
      sortOrder: productMedia.sortOrder,
    }).from(productMedia)
      .innerJoin(mediaAssets, eq(mediaAssets.id, productMedia.mediaId))
      .where(and(
        inArray(productMedia.productId, productIds),
        variantFilter,
        eq(mediaAssets.visibility, 'PUBLIC'),
        eq(mediaAssets.status, 'READY'),
      ))
      .orderBy(desc(productMedia.isPrimary), asc(productMedia.sortOrder), asc(mediaAssets.id));
  }

  async findMergeableCartItems(cartId: string, variantId: string, lock = false) {
    const query = this.db.select().from(cartItems).where(and(
      eq(cartItems.cartId, cartId),
      eq(cartItems.variantId, variantId),
      isNull(cartItems.customization),
      isNull(cartItems.sourceMediaId),
      isNull(cartItems.previewMediaId),
    )).orderBy(asc(cartItems.createdAt), asc(cartItems.id));
    return lock ? query.for('update') : query;
  }

  async createCartItem(cartId: string, variantId: string, quantity: number) {
    const [row] = await this.db.insert(cartItems).values({
      id: createEntityId('cit'), cartId, variantId, quantity,
      customization: null, sourceMediaId: null, previewMediaId: null,
    }).returning();
    if (!row) throw new Error('Cart item insert returned no row.');
    return row;
  }

  async touchCart(cartId: string): Promise<void> {
    await this.db.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, cartId));
  }

  async updateCartItemQuantity(cartId: string, itemId: string, quantity: number) {
    const [row] = await this.db.update(cartItems).set({ quantity, updatedAt: new Date() })
      .where(and(eq(cartItems.cartId, cartId), eq(cartItems.id, itemId))).returning();
    return row ?? null;
  }

  async removeCartItem(cartId: string, itemId: string) {
    const rows = await this.db.delete(cartItems).where(and(
      eq(cartItems.cartId, cartId), eq(cartItems.id, itemId),
    )).returning({ id: cartItems.id });
    return rows.length > 0;
  }

  async clearCartItems(cartId: string): Promise<void> {
    await this.db.delete(cartItems).where(eq(cartItems.cartId, cartId));
  }

  async setCartStatus(cartId: string, status: typeof carts.$inferSelect.status) {
    const [row] = await this.db.update(carts).set({ status, updatedAt: new Date() })
      .where(eq(carts.id, cartId)).returning();
    return row ?? null;
  }

  async variantProductIds(variantIds: string[]) {
    if (variantIds.length === 0) return [];
    return this.db.select({ variantId: productVariants.id, productId: productVariants.productId })
      .from(productVariants).where(inArray(productVariants.id, variantIds))
      .orderBy(asc(productVariants.productId), asc(productVariants.id));
  }

  async lockProducts(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.db.select({ id: products.id }).from(products).where(inArray(products.id, ids))
      .orderBy(asc(products.id)).for('update');
  }

  async lockVariants(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.db.select({ id: productVariants.id }).from(productVariants).where(inArray(productVariants.id, ids))
      .orderBy(asc(productVariants.id)).for('update');
  }

  async findIdempotencyRecord(scope: string, key: string, lock = false) {
    const query = this.db.select().from(idempotencyRecords)
      .where(and(eq(idempotencyRecords.scope, scope), eq(idempotencyRecords.key, key))).limit(1);
    const [row] = lock ? await query.for('update') : await query;
    return row ?? null;
  }

  async createIdempotencyRecord(input: Pick<typeof idempotencyRecords.$inferSelect, 'scope' | 'key' | 'requestHash' | 'status' | 'responseStatus' | 'responseBody' | 'expiresAt'>) {
    const [row] = await this.db.insert(idempotencyRecords).values({ id: createEntityId('idm'), ...input }).returning();
    if (!row) throw new Error('Idempotency record insert returned no row.');
    return row;
  }

  async completeIdempotencyRecord(scope: string, key: string, responseStatus: number, responseBody: JsonObject): Promise<void> {
    await this.db.update(idempotencyRecords).set({
      status: 'COMPLETED', responseStatus, responseBody, updatedAt: new Date(),
    }).where(and(eq(idempotencyRecords.scope, scope), eq(idempotencyRecords.key, key)));
  }

  async createOrder(input: CreateOrderInput) {
    const [row] = await this.db.insert(orders).values({ id: createEntityId('ord'), ...input }).returning();
    if (!row) throw new Error('Order insert returned no row.');
    return row;
  }

  async createOrderItem(input: CreateOrderItemInput) {
    const [row] = await this.db.insert(orderItems).values({ id: createEntityId('oit'), ...input }).returning();
    if (!row) throw new Error('Order item insert returned no row.');
    return row;
  }

  async createPayment(input: CreatePaymentInput) {
    const [row] = await this.db.insert(payments).values({ id: createEntityId('pay'), ...input }).returning({
      id: payments.id,
      orderId: payments.orderId,
      method: payments.method,
      provider: payments.provider,
      status: payments.status,
      amount: payments.amount,
      currency: payments.currency,
      providerReference: payments.providerReference,
      confirmedBy: payments.confirmedBy,
      paidAt: payments.paidAt,
      expiresAt: payments.expiresAt,
      createdAt: payments.createdAt,
      updatedAt: payments.updatedAt,
    });
    if (!row) throw new Error('Payment insert returned no row.');
    return row;
  }

  async getOrder(id: string, lock = false) {
    const query = this.db.select().from(orders).where(eq(orders.id, id)).limit(1);
    const [row] = lock ? await query.for('update') : await query;
    return row ?? null;
  }

  async getOrderForGuest(id: string, tokenHash: string) {
    const [row] = await this.db.select().from(orders).where(and(
      eq(orders.id, id), eq(orders.guestAccessTokenHash, tokenHash),
    )).limit(1);
    return row ?? null;
  }

  async getOrderByNumberForGuest(orderNumber: string, tokenHash: string) {
    const [row] = await this.db.select().from(orders).where(and(
      eq(orders.orderNumber, orderNumber), eq(orders.guestAccessTokenHash, tokenHash),
    )).limit(1);
    return row ?? null;
  }

  async listOrders(query: AdminOrderQuery) {
    const conditions = orderConditions(query, this.db);
    const where = and(...conditions);
    const sort = query.sort;
    const orderBy = sort === 'orderNumber' ? asc(orders.orderNumber)
      : sort === '-orderNumber' ? desc(orders.orderNumber)
        : sort === 'total' ? asc(orders.totalAmount)
          : sort === '-total' ? desc(orders.totalAmount)
            : sort === 'createdAt' ? asc(orders.createdAt)
              : desc(orders.createdAt);
    const [items, totals] = await Promise.all([
      this.db.select().from(orders).where(where).orderBy(orderBy, asc(orders.id))
        .limit(query.pageSize).offset((query.page - 1) * query.pageSize),
      this.db.select({ total: count() }).from(orders).where(where),
    ]);
    return { items, total: totals[0]?.total ?? 0 };
  }

  async listOrderItems(orderIds: string[]) {
    if (orderIds.length === 0) return [];
    return this.db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds))
      .orderBy(asc(orderItems.createdAt), asc(orderItems.id));
  }

  async listPayments(orderIds: string[]) {
    if (orderIds.length === 0) return [];
    return this.db.select({
      id: payments.id,
      orderId: payments.orderId,
      method: payments.method,
      provider: payments.provider,
      status: payments.status,
      amount: payments.amount,
      currency: payments.currency,
      providerReference: payments.providerReference,
      confirmedBy: payments.confirmedBy,
      paidAt: payments.paidAt,
      expiresAt: payments.expiresAt,
      createdAt: payments.createdAt,
      updatedAt: payments.updatedAt,
    }).from(payments).where(inArray(payments.orderId, orderIds))
      .orderBy(desc(payments.createdAt), desc(payments.id));
  }

  async getPayment(id: string, lock = false) {
    const query = this.db.select().from(payments).where(eq(payments.id, id)).limit(1);
    const [row] = lock ? await query.for('update') : await query;
    return row ?? null;
  }

  async updatePayment(id: string, input: Pick<typeof payments.$inferSelect, 'status' | 'paidAt' | 'failureReason'>) {
    const [row] = await this.db.update(payments).set({ ...input, updatedAt: new Date() })
      .where(eq(payments.id, id)).returning();
    return row ?? null;
  }

  async createPaymentEvent(input: Omit<typeof paymentEvents.$inferInsert, 'id' | 'createdAt'>) {
    const [row] = await this.db.insert(paymentEvents).values({ id: createEntityId('pev'), ...input }).returning();
    if (!row) throw new Error('Payment event insert returned no row.');
    return row;
  }

  async getPaymentEvent(provider: string, providerEventId: string) {
    const [row] = await this.db.select().from(paymentEvents).where(and(
      eq(paymentEvents.provider, provider), eq(paymentEvents.providerEventId, providerEventId),
    )).limit(1);
    return row ?? null;
  }

  async listPaymentEvents(paymentId: string) {
    return this.db.select().from(paymentEvents).where(eq(paymentEvents.paymentId, paymentId))
      .orderBy(asc(paymentEvents.eventAt), asc(paymentEvents.createdAt), asc(paymentEvents.id));
  }

  async getShipmentByOrderId(orderId: string, lock = false) {
    const query = this.db.select().from(shipments).where(eq(shipments.orderId, orderId)).limit(1);
    const [row] = lock ? await query.for('update') : await query;
    return row ?? null;
  }

  async getShipment(id: string, lock = false) {
    const query = this.db.select().from(shipments).where(eq(shipments.id, id)).limit(1);
    const [row] = lock ? await query.for('update') : await query;
    return row ?? null;
  }

  async createShipment(input: Pick<typeof shipments.$inferInsert, 'orderId' | 'provider' | 'trackingNumber' | 'status'>) {
    const [row] = await this.db.insert(shipments).values({ id: createEntityId('shp'), ...input }).returning();
    if (!row) throw new Error('Shipment insert returned no row.');
    return row;
  }

  async updateShipment(id: string, input: Pick<typeof shipments.$inferSelect, 'status' | 'failureReason' | 'pickedUpAt' | 'deliveredAt'>) {
    const [row] = await this.db.update(shipments).set({ ...input, updatedAt: new Date() })
      .where(eq(shipments.id, id)).returning();
    return row ?? null;
  }

  async createShipmentEvent(input: Omit<typeof shipmentEvents.$inferInsert, 'id' | 'createdAt'>) {
    const [row] = await this.db.insert(shipmentEvents).values({ id: createEntityId('sev'), ...input }).returning();
    if (!row) throw new Error('Shipment event insert returned no row.');
    return row;
  }

  async getShipmentEvent(provider: string, providerEventId: string) {
    const [row] = await this.db.select().from(shipmentEvents).where(and(
      eq(shipmentEvents.provider, provider), eq(shipmentEvents.providerEventId, providerEventId),
    )).limit(1);
    return row ?? null;
  }

  async listShipmentEvents(shipmentId: string, appliedOnly = false) {
    const conditions = [eq(shipmentEvents.shipmentId, shipmentId)];
    if (appliedOnly) conditions.push(eq(shipmentEvents.processingResult, 'APPLIED'));
    return this.db.select().from(shipmentEvents).where(and(...conditions))
      .orderBy(asc(shipmentEvents.occurredAt), asc(shipmentEvents.createdAt), asc(shipmentEvents.id));
  }

  async listProductionJobs(orderId: string, lock = false) {
    const orderItemIds = this.db.select({ id: orderItems.id }).from(orderItems)
      .where(eq(orderItems.orderId, orderId));
    const query = this.db.select().from(productionJobs)
      .where(inArray(productionJobs.orderItemId, orderItemIds))
      .orderBy(asc(productionJobs.orderItemId), asc(productionJobs.id));
    return lock ? query.for('update') : query;
  }

  async listReservations(orderId: string, lock = false) {
    const orderItemIds = this.db.select({ id: orderItems.id }).from(orderItems)
      .where(eq(orderItems.orderId, orderId));
    const query = this.db.select().from(stockReservations)
      .where(inArray(stockReservations.orderItemId, orderItemIds))
      .orderBy(asc(stockReservations.inventoryItemId), asc(stockReservations.id));
    return lock ? query.for('update') : query;
  }

  async listAuditHistory(orderId: string) {
    const rows = await this.db.select({ log: auditLogs, actor: {
      id: users.id, email: users.email, displayName: users.displayName,
    } }).from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorUserId))
      .where(and(eq(auditLogs.resourceType, 'order'), eq(auditLogs.resourceId, orderId)))
      .orderBy(asc(auditLogs.createdAt), asc(auditLogs.id));
    return rows.map(({ log, actor }) => ({ log, actor: actor?.id ? actor : null }));
  }

  async createAuditLog(input: Pick<typeof auditLogs.$inferSelect, 'actorUserId' | 'action' | 'resourceType' | 'resourceId' | 'requestId' | 'details'>) {
    const [row] = await this.db.insert(auditLogs).values({ id: createEntityId('aud'), ...input }).returning();
    if (!row) throw new Error('Audit log insert returned no row.');
    return row;
  }

  async transitionOrder(id: string, input: Partial<Pick<typeof orders.$inferSelect, 'status' | 'confirmedAt' | 'shippedAt' | 'completedAt' | 'cancelledAt' | 'cancellationReason'>>) {
    const [row] = await this.db.update(orders).set({ ...input, updatedAt: new Date() })
      .where(eq(orders.id, id)).returning();
    return row ?? null;
  }
}

export function createDrizzleCommerceStore(database: DatabaseClient['db']): CommerceStore {
  return new DrizzleCommerceStore(database);
}
