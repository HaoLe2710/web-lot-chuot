import type { DatabaseClient } from '../database/client.js';
import type { inventoryItems, orderItems, stockMovements, stockReservations } from '../database/schema/tables.js';
import type { JsonObject } from '../database/schema/shared.js';

export type InventoryItemRow = typeof inventoryItems.$inferSelect;
export type StockMovementRow = typeof stockMovements.$inferSelect;
export type StockReservationRow = typeof stockReservations.$inferSelect;

export type InventoryItemPageQuery = {
  page: number;
  pageSize: number;
  search?: string;
  itemType?: string;
  productTypeId?: string;
  specificationCode?: string;
  specificationValue?: string;
  status?: 'ACTIVE' | 'INACTIVE';
  sort: 'code' | '-code' | 'name' | '-name' | 'available' | '-available' | 'onHand' | '-onHand' | 'createdAt' | '-createdAt' | 'updatedAt' | '-updatedAt';
};

export interface InventoryItemInput {
  code: string;
  name: string;
  itemType: string;
  productTypeId: string | null;
  specifications: JsonObject;
  legacySpecifications: JsonObject | null;
  stockIdentityKey: string | null;
  unit: 'piece';
}

export interface InventoryMovementPageQuery {
  page: number;
  pageSize: number;
}

export interface InventoryStore {
  transaction<T>(work: (store: InventoryStore) => Promise<T>): Promise<T>;
  listItems(query: InventoryItemPageQuery): Promise<{ items: InventoryItemRow[]; total: number }>;
  getItem(id: string, lock?: boolean): Promise<InventoryItemRow | null>;
  getItemByIdentity(productTypeId: string, stockIdentityKey: string, excludeId?: string): Promise<InventoryItemRow | null>;
  listIdentityCandidates(productTypeId: string, excludeId?: string, limit?: number): Promise<InventoryItemRow[]>;
  createItem(input: InventoryItemInput): Promise<InventoryItemRow>;
  updateItem(id: string, input: Partial<Pick<InventoryItemRow, 'code' | 'name' | 'itemType' | 'productTypeId' | 'specifications' | 'legacySpecifications' | 'stockIdentityKey' | 'unit' | 'status'>>): Promise<InventoryItemRow | null>;
  updateCounts(id: string, onHandQty: number, reservedQty: number): Promise<InventoryItemRow | null>;
  listLinkedVariants(id: string): Promise<Array<{
    id: string;
    sku: string;
    productId: string;
    productName: string;
    productSlug: string;
    status: string;
  }>>;
  countHeldReservations(id: string): Promise<number>;
  countLinkedVariants(id: string): Promise<number>;
  countMovements(id: string): Promise<number>;
  countReservations(id: string): Promise<number>;
  listMovements(id: string, query: InventoryMovementPageQuery): Promise<{
    items: Array<{ movement: StockMovementRow; actor: { id: string; email: string; displayName: string | null } | null }>;
    total: number;
  }>;
  getMovement(id: string): Promise<{ movement: StockMovementRow; actor: { id: string; email: string; displayName: string | null } | null } | null>;
  getMovementByOperationKey(key: string): Promise<StockMovementRow | null>;
  createMovement(input: Pick<StockMovementRow, 'inventoryItemId' | 'movementType' | 'quantityDelta' | 'referenceType' | 'referenceId' | 'operationKey' | 'actorUserId' | 'note'>): Promise<StockMovementRow>;
  getOrderItem(id: string, lock?: boolean): Promise<Pick<typeof orderItems.$inferSelect, 'id' | 'variantId' | 'quantity'> | null>;
  getVariantInventoryItemId(variantId: string): Promise<string | null | undefined>;
  getReservation(id: string, lock?: boolean): Promise<StockReservationRow | null>;
  getReservationByOrderItem(orderItemId: string, lock?: boolean): Promise<StockReservationRow | null>;
  createReservation(input: Pick<StockReservationRow, 'orderItemId' | 'inventoryItemId' | 'quantity' | 'status' | 'expiresAt' | 'releasedAt' | 'consumedAt'>): Promise<StockReservationRow>;
  updateReservation(id: string, status: StockReservationRow['status'], at: Date): Promise<StockReservationRow | null>;
}

type Database = DatabaseClient['db'];
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type InventoryDatabase = Database | Transaction;
