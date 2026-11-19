import { describe, expect, it } from 'vitest';
import type { InventoryItemRow, InventoryStore, StockMovementRow, StockReservationRow } from '../core/repositories/inventory-store.js';
import type { CatalogStore, ProductMetadataRow, ProductTypeRow } from '../core/repositories/catalog-store.js';
import { InventoryService } from '../ecommerce/inventory/inventory-service.js';

const actor = { id: 'usr_inventory_test', email: 'inventory@example.test', displayName: 'Inventory tester' };

class MemoryInventoryStore implements InventoryStore {
  items = new Map<string, InventoryItemRow>();
  movements = new Map<string, StockMovementRow>();
  reservations = new Map<string, StockReservationRow>();
  orderItems = new Map<string, { id: string; variantId: string; quantity: number }>();
  variantInventory = new Map<string, string | null>();
  linkedVariants: Array<{ id: string; sku: string; productId: string; productName: string; productSlug: string; status: string; inventoryItemId: string }> = [];
  failMovementInsert = false;
  private transactionQueue: Promise<void> = Promise.resolve();

  constructor(rows: InventoryItemRow[] = []) {
    rows.forEach((row) => this.items.set(row.id, row));
  }

  async transaction<T>(work: (store: InventoryStore) => Promise<T>): Promise<T> {
    let unlock: () => void = () => undefined;
    const previous = this.transactionQueue;
    this.transactionQueue = new Promise<void>((resolve) => { unlock = resolve; });
    await previous;
    const snapshot = structuredClone({ items: this.items, movements: this.movements, reservations: this.reservations });
    try {
      return await work(this);
    } catch (error) {
      this.items = snapshot.items;
      this.movements = snapshot.movements;
      this.reservations = snapshot.reservations;
      throw error;
    } finally {
      unlock();
    }
  }

  async listItems(query: { page: number; pageSize: number; search?: string }) {
    const values = [...this.items.values()].filter((item) => !query.search || `${item.code} ${item.name}`.toLowerCase().includes(query.search.toLowerCase()));
    const offset = (query.page - 1) * query.pageSize;
    return { items: values.slice(offset, offset + query.pageSize), total: values.length };
  }

  async getItem(id: string): Promise<InventoryItemRow | null> { return this.items.get(id) ?? null; }

  async getItemByIdentity(productTypeId: string, stockIdentityKey: string, excludeId?: string) {
    return [...this.items.values()].find((item) => item.id !== excludeId && item.productTypeId === productTypeId && item.stockIdentityKey === stockIdentityKey) ?? null;
  }

  async listIdentityCandidates(productTypeId: string, excludeId?: string) {
    return [...this.items.values()].filter((item) => item.id !== excludeId && item.productTypeId === productTypeId);
  }

  async createItem(input: Parameters<InventoryStore['createItem']>[0]): Promise<InventoryItemRow> {
    if ([...this.items.values()].some((item) => item.code === input.code)) throw Object.assign(new Error(), { code: '23505' });
    const row: InventoryItemRow = {
      id: `inv_${this.items.size + 1}`,
      ...input,
      specifications: input.specifications ?? {},
      legacySpecifications: input.legacySpecifications ?? null,
      stockIdentityKey: input.stockIdentityKey ?? null,
      productTypeId: input.productTypeId ?? null,
      unit: input.unit ?? 'piece',
      onHandQty: 0,
      reservedQty: 0,
      status: 'ACTIVE',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.items.set(row.id, row);
    return row;
  }

  async updateItem(id: string, input: Parameters<InventoryStore['updateItem']>[1]) {
    const row = this.items.get(id);
    if (!row) return null;
    const updated = { ...row, ...input, updatedAt: new Date() };
    this.items.set(id, updated);
    return updated;
  }

  async updateCounts(id: string, onHandQty: number, reservedQty: number) {
    const row = this.items.get(id);
    if (!row) return null;
    const updated = { ...row, onHandQty, reservedQty, updatedAt: new Date() };
    this.items.set(id, updated);
    return updated;
  }

  async listLinkedVariants(id: string) {
    return this.linkedVariants.filter((variant) => variant.inventoryItemId === id).map(({ id: variantId, sku, productId, productName, productSlug, status }) => ({ id: variantId, sku, productId, productName, productSlug, status }));
  }

  async countHeldReservations(id: string) { return [...this.reservations.values()].filter((row) => row.inventoryItemId === id && row.status === 'HELD').length; }
  async countLinkedVariants(id: string) { return this.linkedVariants.filter((row) => row.inventoryItemId === id).length; }
  async countMovements(id: string) { return [...this.movements.values()].filter((row) => row.inventoryItemId === id).length; }
  async countReservations(id: string) { return [...this.reservations.values()].filter((row) => row.inventoryItemId === id).length; }

  async listMovements(id: string, query: { page: number; pageSize: number }) {
    const values = [...this.movements.values()].filter((row) => row.inventoryItemId === id).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const offset = (query.page - 1) * query.pageSize;
    return { items: values.slice(offset, offset + query.pageSize).map((movement) => ({ movement, actor: movement.actorUserId ? actor : null })), total: values.length };
  }

  async getMovementByOperationKey(key: string) { return [...this.movements.values()].find((movement) => movement.operationKey === key) ?? null; }
  async getMovement(id: string) {
    const movement = this.movements.get(id);
    return movement ? { movement, actor: movement.actorUserId ? actor : null } : null;
  }

  async createMovement(input: Pick<StockMovementRow, 'inventoryItemId' | 'movementType' | 'quantityDelta' | 'referenceType' | 'referenceId' | 'operationKey' | 'actorUserId' | 'note'>) {
    if (this.failMovementInsert) throw new Error('simulated movement insert failure');
    if (await this.getMovementByOperationKey(input.operationKey)) throw Object.assign(new Error(), { code: '23505' });
    const row: StockMovementRow = { id: `stm_${this.movements.size + 1}`, ...input, createdAt: new Date() };
    this.movements.set(row.id, row);
    return row;
  }

  async getOrderItem(id: string) { return this.orderItems.get(id) ?? null; }
  async getVariantInventoryItemId(variantId: string) { return this.variantInventory.get(variantId); }
  async getReservation(id: string) { return this.reservations.get(id) ?? null; }
  async getReservationByOrderItem(orderItemId: string) { return [...this.reservations.values()].find((row) => row.orderItemId === orderItemId) ?? null; }

  async createReservation(input: Pick<StockReservationRow, 'orderItemId' | 'inventoryItemId' | 'quantity' | 'status' | 'expiresAt' | 'releasedAt' | 'consumedAt'>) {
    const row: StockReservationRow = {
      id: `res_${this.reservations.size + 1}`,
      ...input,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.reservations.set(row.id, row);
    return row;
  }

  async updateReservation(id: string, status: 'HELD' | 'RELEASED' | 'CONSUMED', at: Date) {
    const row = this.reservations.get(id);
    if (!row) return null;
    const updated = { ...row, status, releasedAt: status === 'RELEASED' ? at : row.releasedAt, consumedAt: status === 'CONSUMED' ? at : row.consumedAt, updatedAt: at };
    this.reservations.set(id, updated);
    return updated;
  }
}

function inventoryFixture(onHandQty = 10, reservedQty = 0): InventoryItemRow {
  const at = new Date('2026-11-18T10:00:00Z');
  return {
    id: 'inv_test', code: 'MAT-TEST', name: 'Test blank', itemType: 'Blank', productTypeId: null, specifications: {}, legacySpecifications: null, stockIdentityKey: null,
    onHandQty, reservedQty, unit: 'piece', status: 'ACTIVE', createdAt: at, updatedAt: at,
  };
}

const testProductType = {
  id: 'pty_surface', code: 'surface_blank', name: 'Surface blank', description: null,
  defaultMetadata: { schemaVersion: 2, attributes: [{ code: 'size_mm', required: true, roles: ['stock_identity', 'customer_selectable'] }] },
  isActive: true, createdAt: new Date(), updatedAt: new Date(),
} as ProductTypeRow;
const testMetadata = {
  id: 'pmd_size', code: 'size_mm', name: 'Size', dataType: 'number',
  config: { schemaVersion: 1, required: true, unit: 'mm', min: 1, max: 5000, precision: 0 },
  isActive: true, createdAt: new Date(), updatedAt: new Date(),
} as ProductMetadataRow;
const testCatalog = {
  getProductType: async (id: string) => id === testProductType.id ? testProductType : null,
  getProductTypeByCode: async (code: string) => code === testProductType.code ? testProductType : null,
  getMetadataByCodes: async (codes: string[]) => codes.includes(testMetadata.code) ? [testMetadata] : [],
} as unknown as CatalogStore;

describe('InventoryService', () => {
  it('creates items at zero stock and rejects duplicate codes', async () => {
    const store = new MemoryInventoryStore();
    const service = new InventoryService(store, testCatalog);
    const item = await service.create({ code: 'mat-new', name: '  Blank surface ', productTypeId: testProductType.id, specifications: { size_mm: 900 } });
    expect(item).toMatchObject({ code: 'MAT-NEW', name: 'Blank surface', onHandQty: 0, reservedQty: 0, availableQty: 0, configurationStatus: 'READY' });
    await expect(service.create({ code: 'mat-new-2', name: 'Duplicate blank', productTypeId: testProductType.id, specifications: { size_mm: 900 } })).rejects.toMatchObject({ code: 'INVENTORY_IDENTITY_EXISTS' });
    await expect(service.create({ code: 'mat-new', name: 'Duplicate code', productTypeId: testProductType.id, specifications: { size_mm: 910 } })).rejects.toMatchObject({ code: 'INVENTORY_CODE_EXISTS' });
  });

  it('updates descriptive fields without exposing quantity mutation', async () => {
    const store = new MemoryInventoryStore([inventoryFixture(7, 2)]);
    const service = new InventoryService(store);
    const updated = await service.update('inv_test', { name: '  Updated blank ' });
    expect(updated).toMatchObject({ name: 'Updated blank', itemType: 'Blank', configurationStatus: 'LEGACY', onHandQty: 7, reservedQty: 2, availableQty: 5 });
  });

  it('applies receipts once per matching idempotency key and rejects payload reuse', async () => {
    const store = new MemoryInventoryStore([inventoryFixture()]);
    const service = new InventoryService(store);
    const first = await service.receive('inv_test', 5, 'receipt-test-001', actor.id, 'Supplier delivery');
    const retry = await service.receive('inv_test', 5, 'receipt-test-001', actor.id, 'Supplier delivery');
    expect(first.item).toMatchObject({ onHandQty: 15, availableQty: 15 });
    expect(retry.movement.id).toBe(first.movement.id);
    expect(store.movements.size).toBe(1);
    await expect(service.receive('inv_test', 6, 'receipt-test-001', actor.id, 'Supplier delivery')).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    expect(store.items.get('inv_test')?.onHandQty).toBe(15);
  });

  it('rolls the quantity update back when movement insertion fails', async () => {
    const store = new MemoryInventoryStore([inventoryFixture()]);
    store.failMovementInsert = true;
    const service = new InventoryService(store);
    await expect(service.receive('inv_test', 4, 'receipt-rollback-001', actor.id)).rejects.toThrow();
    expect(store.items.get('inv_test')?.onHandQty).toBe(10);
    expect(store.movements.size).toBe(0);
  });

  it('allows positive/negative adjustments but protects reserved stock and requires a reason', async () => {
    const store = new MemoryInventoryStore([inventoryFixture(20, 5)]);
    const service = new InventoryService(store);
    await expect(service.adjust('inv_test', 0, 'Count', 'adjustment-test-000', actor.id)).rejects.toMatchObject({ code: 'INVALID_ADJUSTMENT_QUANTITY' });
    await expect(service.adjust('inv_test', -16, 'Count', 'adjustment-test-001', actor.id)).rejects.toMatchObject({ code: 'ADJUSTMENT_BELOW_RESERVED' });
    await expect(service.adjust('inv_test', 1, '   ', 'adjustment-test-002', actor.id)).rejects.toMatchObject({ code: 'ADJUSTMENT_REASON_REQUIRED' });
    const adjusted = await service.adjust('inv_test', -3, 'Cycle count', 'adjustment-test-003', actor.id);
    expect(adjusted.item).toMatchObject({ onHandQty: 17, reservedQty: 5, availableQty: 12 });
    expect(adjusted.movement).toMatchObject({ movementType: 'ADJUSTMENT', quantityDelta: -3, note: 'Cycle count', actor: { id: actor.id } });
    const increased = await service.adjust('inv_test', 4, 'Recount', 'adjustment-test-004', actor.id);
    expect(increased.item).toMatchObject({ onHandQty: 21, reservedQty: 5, availableQty: 16 });
  });

  it('serializes competing reservations so available stock cannot be oversold', async () => {
    const store = new MemoryInventoryStore([inventoryFixture(10, 0)]);
    for (const id of ['oit_a', 'oit_b']) {
      store.orderItems.set(id, { id, variantId: `var_${id}`, quantity: 8 });
      store.variantInventory.set(`var_${id}`, 'inv_test');
    }
    const service = new InventoryService(store);
    const results = await Promise.allSettled([service.reserveForOrderItem('oit_a'), service.reserveForOrderItem('oit_b')]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(store.items.get('inv_test')).toMatchObject({ onHandQty: 10, reservedQty: 8 });
  });

  it('handles reserve, release and consume transitions idempotently', async () => {
    const store = new MemoryInventoryStore([inventoryFixture(10, 0)]);
    store.orderItems.set('oit_consume', { id: 'oit_consume', variantId: 'var_consume', quantity: 3 });
    store.variantInventory.set('var_consume', 'inv_test');
    store.orderItems.set('oit_release', { id: 'oit_release', variantId: 'var_release', quantity: 2 });
    store.variantInventory.set('var_release', 'inv_test');
    const service = new InventoryService(store);

    const held = await service.reserveForOrderItem('oit_consume');
    expect(await service.reserveForOrderItem('oit_consume')).toMatchObject({ id: held.id });
    expect(store.items.get('inv_test')).toMatchObject({ onHandQty: 10, reservedQty: 3 });
    const consumed = await service.consumeReservation(held.id);
    expect(await service.consumeReservation(held.id)).toMatchObject({ id: consumed.id, status: 'CONSUMED' });
    expect(store.items.get('inv_test')).toMatchObject({ onHandQty: 7, reservedQty: 0 });
    expect([...store.movements.values()]).toHaveLength(1);
    expect([...store.movements.values()][0]).toMatchObject({ movementType: 'CONSUME', quantityDelta: -3, referenceId: held.id });
    await expect(service.releaseReservation(held.id)).rejects.toMatchObject({ code: 'RESERVATION_NOT_HELD' });

    const toRelease = await service.reserveForOrderItem('oit_release');
    const released = await service.releaseReservation(toRelease.id);
    expect(await service.releaseReservation(toRelease.id)).toMatchObject({ id: released.id, status: 'RELEASED' });
    expect(store.items.get('inv_test')).toMatchObject({ onHandQty: 7, reservedQty: 0 });
    expect(store.movements.size).toBe(1);
    await expect(service.consumeReservation(toRelease.id)).rejects.toMatchObject({ code: 'RESERVATION_NOT_HELD' });
  });

  it('rejects reservations for missing orders, unmapped variants and inactive inventory', async () => {
    const store = new MemoryInventoryStore([inventoryFixture()]);
    const service = new InventoryService(store);
    await expect(service.reserveForOrderItem('oit_missing')).rejects.toMatchObject({ code: 'ORDER_ITEM_NOT_FOUND' });
    store.orderItems.set('oit_unmapped', { id: 'oit_unmapped', variantId: 'var_unmapped', quantity: 1 });
    store.variantInventory.set('var_unmapped', null);
    await expect(service.reserveForOrderItem('oit_unmapped')).rejects.toMatchObject({ code: 'VARIANT_INVENTORY_NOT_LINKED' });
    store.items.set('inv_test', { ...inventoryFixture(), status: 'INACTIVE' });
    store.orderItems.set('oit_inactive', { id: 'oit_inactive', variantId: 'var_inactive', quantity: 1 });
    store.variantInventory.set('var_inactive', 'inv_test');
    await expect(service.reserveForOrderItem('oit_inactive')).rejects.toMatchObject({ code: 'INVENTORY_ITEM_INACTIVE' });
  });

  it('refuses deactivation while variants still reference the material', async () => {
    const store = new MemoryInventoryStore([inventoryFixture()]);
    store.linkedVariants.push({ id: 'var_link', sku: 'SKU-1', productId: 'prd_1', productName: 'Product', productSlug: 'product', status: 'ACTIVE', inventoryItemId: 'inv_test' });
    const service = new InventoryService(store);
    await expect(service.update('inv_test', { status: 'INACTIVE' })).rejects.toMatchObject({ code: 'INVENTORY_ITEM_HAS_VARIANTS' });
    expect(store.items.get('inv_test')?.status).toBe('ACTIVE');
  });
});
