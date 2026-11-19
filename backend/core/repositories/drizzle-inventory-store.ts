import { and, asc, count, desc, eq, ilike, ne, or, sql, type SQL } from 'drizzle-orm';
import type { DatabaseClient } from '../database/client.js';
import { inventoryItems, orderItems, productVariants, products, stockMovements, stockReservations, users } from '../database/schema/tables.js';
import { createEntityId } from '../ids/entity-id.js';
import type { InventoryDatabase, InventoryItemInput, InventoryItemPageQuery, InventoryMovementPageQuery, InventoryStore } from './inventory-store.js';

type Database = DatabaseClient['db'];
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type Executor = Database | Transaction;

function pageOffset(query: { page: number; pageSize: number }): number {
  return (query.page - 1) * query.pageSize;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function itemConditions(query: InventoryItemPageQuery): SQL[] {
  const conditions: SQL[] = [];
  if (query.status) conditions.push(eq(inventoryItems.status, query.status));
  if (query.itemType) conditions.push(eq(inventoryItems.itemType, query.itemType));
  if (query.productTypeId) conditions.push(eq(inventoryItems.productTypeId, query.productTypeId));
  if (query.specificationCode && query.specificationValue !== undefined) {
    const specValue = sql`${inventoryItems.specifications}->${query.specificationCode}`;
    conditions.push(sql`CASE WHEN jsonb_typeof(${specValue}) = 'array' THEN ${specValue} @> jsonb_build_array(to_jsonb(${query.specificationValue}::text)) ELSE ${inventoryItems.specifications}->>${query.specificationCode} = ${query.specificationValue} END`);
  }
  if (query.search) {
    const search = `%${escapeLike(query.search)}%`;
    conditions.push(or(ilike(inventoryItems.code, search), ilike(inventoryItems.name, search))!);
  }
  return conditions;
}

class DrizzleInventoryStore implements InventoryStore {
  constructor(private readonly db: Executor) {}

  async transaction<T>(work: (store: InventoryStore) => Promise<T>): Promise<T> {
    if (!('transaction' in this.db)) throw new Error('Cannot start a nested inventory transaction.');
    return this.db.transaction((tx) => work(new DrizzleInventoryStore(tx)));
  }

  async listItems(query: InventoryItemPageQuery) {
    const where = and(...itemConditions(query));
    const sort = query.sort;
    const orderBy = sort === 'code' ? asc(inventoryItems.code)
      : sort === '-code' ? desc(inventoryItems.code)
        : sort === 'name' ? asc(inventoryItems.name)
          : sort === '-name' ? desc(inventoryItems.name)
            : sort === 'available' ? asc(sql`${inventoryItems.onHandQty} - ${inventoryItems.reservedQty}`)
              : sort === '-available' ? desc(sql`${inventoryItems.onHandQty} - ${inventoryItems.reservedQty}`)
                : sort === 'onHand' ? asc(inventoryItems.onHandQty)
                  : sort === '-onHand' ? desc(inventoryItems.onHandQty)
                      : sort === 'createdAt' ? asc(inventoryItems.createdAt)
                        : sort === '-createdAt' ? desc(inventoryItems.createdAt)
                          : sort === 'updatedAt' ? asc(inventoryItems.updatedAt)
                            : desc(inventoryItems.updatedAt);
    const [items, totals] = await Promise.all([
      this.db.select().from(inventoryItems).where(where).orderBy(orderBy, asc(inventoryItems.id))
        .limit(query.pageSize).offset(pageOffset(query)),
      this.db.select({ total: count() }).from(inventoryItems).where(where),
    ]);
    return { items, total: totals[0]?.total ?? 0 };
  }

  async getItem(id: string, lock = false) {
    if (lock) {
      const [row] = await this.db.select().from(inventoryItems).where(eq(inventoryItems.id, id)).limit(1).for('update');
      return row ?? null;
    }
    const [row] = await this.db.select().from(inventoryItems).where(eq(inventoryItems.id, id)).limit(1);
    return row ?? null;
  }

  async getItemByIdentity(productTypeId: string, stockIdentityKey: string, excludeId?: string) {
    const conditions: SQL[] = [eq(inventoryItems.productTypeId, productTypeId), eq(inventoryItems.stockIdentityKey, stockIdentityKey)];
    if (excludeId) conditions.push(ne(inventoryItems.id, excludeId));
    const [row] = await this.db.select().from(inventoryItems).where(and(...conditions)).limit(1);
    return row ?? null;
  }

  async listIdentityCandidates(productTypeId: string, excludeId?: string, limit = 101) {
    const conditions: SQL[] = [eq(inventoryItems.productTypeId, productTypeId)];
    if (excludeId) conditions.push(ne(inventoryItems.id, excludeId));
    return this.db.select().from(inventoryItems).where(and(...conditions))
      .orderBy(asc(inventoryItems.code)).limit(Math.min(Math.max(limit, 1), 250));
  }

  async createItem(input: InventoryItemInput) {
    const [row] = await this.db.insert(inventoryItems).values({
      id: createEntityId('inv'),
      ...input,
      specifications: input.specifications as typeof inventoryItems.$inferInsert.specifications,
    }).returning();
    if (!row) throw new Error('Inventory item insert returned no row.');
    return row;
  }

  async updateItem(id: string, input: Partial<Pick<typeof inventoryItems.$inferSelect, 'code' | 'name' | 'itemType' | 'productTypeId' | 'specifications' | 'legacySpecifications' | 'stockIdentityKey' | 'unit' | 'status'>>) {
    const [row] = await this.db.update(inventoryItems).set({ ...input, updatedAt: new Date() })
      .where(eq(inventoryItems.id, id)).returning();
    return row ?? null;
  }

  async updateCounts(id: string, onHandQty: number, reservedQty: number) {
    const [row] = await this.db.update(inventoryItems).set({ onHandQty, reservedQty, updatedAt: new Date() })
      .where(eq(inventoryItems.id, id)).returning();
    return row ?? null;
  }

  async listLinkedVariants(id: string) {
    return this.db.select({
      id: productVariants.id,
      sku: productVariants.sku,
      productId: products.id,
      productName: products.name,
      productSlug: products.slug,
      status: productVariants.status,
    }).from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(eq(productVariants.inventoryItemId, id))
      .orderBy(asc(products.name), asc(productVariants.sku));
  }

  async countHeldReservations(id: string) {
    const [result] = await this.db.select({ total: count() }).from(stockReservations)
      .where(and(eq(stockReservations.inventoryItemId, id), eq(stockReservations.status, 'HELD')));
    return result?.total ?? 0;
  }

  async countLinkedVariants(id: string) {
    const [result] = await this.db.select({ total: count() }).from(productVariants)
      .where(eq(productVariants.inventoryItemId, id));
    return result?.total ?? 0;
  }

  async countMovements(id: string) {
    const [result] = await this.db.select({ total: count() }).from(stockMovements)
      .where(eq(stockMovements.inventoryItemId, id));
    return result?.total ?? 0;
  }

  async countReservations(id: string) {
    const [result] = await this.db.select({ total: count() }).from(stockReservations)
      .where(eq(stockReservations.inventoryItemId, id));
    return result?.total ?? 0;
  }

  async listMovements(id: string, query: InventoryMovementPageQuery) {
    const where = eq(stockMovements.inventoryItemId, id);
    const [rows, totals] = await Promise.all([
      this.db.select({ movement: stockMovements, actor: {
        id: users.id,
        email: users.email,
        displayName: users.displayName,
      } }).from(stockMovements)
        .leftJoin(users, eq(users.id, stockMovements.actorUserId))
        .where(where).orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
        .limit(query.pageSize).offset(pageOffset(query)),
      this.db.select({ total: count() }).from(stockMovements).where(where),
    ]);
    return {
      items: rows.map(({ movement, actor }) => ({ movement, actor: actor?.id ? actor : null })),
      total: totals[0]?.total ?? 0,
    };
  }

  async getMovement(id: string) {
    const [row] = await this.db.select({ movement: stockMovements, actor: {
      id: users.id,
      email: users.email,
      displayName: users.displayName,
    } }).from(stockMovements)
      .leftJoin(users, eq(users.id, stockMovements.actorUserId))
      .where(eq(stockMovements.id, id)).limit(1);
    if (!row) return null;
    return { movement: row.movement, actor: row.actor?.id ? row.actor : null };
  }

  async getMovementByOperationKey(key: string) {
    const [row] = await this.db.select().from(stockMovements).where(eq(stockMovements.operationKey, key)).limit(1);
    return row ?? null;
  }

  async createMovement(input: Pick<typeof stockMovements.$inferInsert, 'inventoryItemId' | 'movementType' | 'quantityDelta' | 'referenceType' | 'referenceId' | 'operationKey' | 'actorUserId' | 'note'>) {
    const [row] = await this.db.insert(stockMovements).values({ id: createEntityId('stm'), ...input }).returning();
    if (!row) throw new Error('Stock movement insert returned no row.');
    return row;
  }

  async getOrderItem(id: string, lock = false) {
    if (lock) {
      const [row] = await this.db.select({ id: orderItems.id, variantId: orderItems.variantId, quantity: orderItems.quantity })
        .from(orderItems).where(eq(orderItems.id, id)).limit(1).for('update');
      return row ?? null;
    }
    const [row] = await this.db.select({ id: orderItems.id, variantId: orderItems.variantId, quantity: orderItems.quantity })
      .from(orderItems).where(eq(orderItems.id, id)).limit(1);
    return row ?? null;
  }

  async getVariantInventoryItemId(variantId: string) {
    const [row] = await this.db.select({ inventoryItemId: productVariants.inventoryItemId }).from(productVariants)
      .where(eq(productVariants.id, variantId)).limit(1);
    return row?.inventoryItemId;
  }

  async getReservation(id: string, lock = false) {
    if (lock) {
      const [row] = await this.db.select().from(stockReservations).where(eq(stockReservations.id, id)).limit(1).for('update');
      return row ?? null;
    }
    const [row] = await this.db.select().from(stockReservations).where(eq(stockReservations.id, id)).limit(1);
    return row ?? null;
  }

  async getReservationByOrderItem(orderItemId: string, lock = false) {
    if (lock) {
      const [row] = await this.db.select().from(stockReservations).where(eq(stockReservations.orderItemId, orderItemId)).limit(1).for('update');
      return row ?? null;
    }
    const [row] = await this.db.select().from(stockReservations).where(eq(stockReservations.orderItemId, orderItemId)).limit(1);
    return row ?? null;
  }

  async createReservation(input: Pick<typeof stockReservations.$inferInsert, 'orderItemId' | 'inventoryItemId' | 'quantity' | 'status' | 'expiresAt' | 'releasedAt' | 'consumedAt'>) {
    const [row] = await this.db.insert(stockReservations).values({ id: createEntityId('res'), ...input }).returning();
    if (!row) throw new Error('Stock reservation insert returned no row.');
    return row;
  }

  async updateReservation(id: string, status: 'HELD' | 'RELEASED' | 'CONSUMED', at: Date) {
    const patch = status === 'RELEASED' ? { status, releasedAt: at, updatedAt: at }
      : status === 'CONSUMED' ? { status, consumedAt: at, updatedAt: at }
        : { status, releasedAt: null, consumedAt: null, updatedAt: at };
    const [row] = await this.db.update(stockReservations).set(patch).where(eq(stockReservations.id, id)).returning();
    return row ?? null;
  }
}

export function createDrizzleInventoryStore(database: InventoryDatabase): InventoryStore {
  return new DrizzleInventoryStore(database);
}
