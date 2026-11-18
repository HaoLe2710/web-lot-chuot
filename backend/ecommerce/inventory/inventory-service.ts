import { isJsonObject, type JsonObject } from '../../core/database/schema/shared.js';
import type { InventoryItemRow, InventoryStore, StockMovementRow, StockReservationRow } from '../../core/repositories/inventory-store.js';
import type { InventoryItemInput, InventoryItemPatch, InventoryItemQuery } from './contracts.js';
import { DomainError } from '../../core/shared/domain-error.js';

const MAX_POSTGRES_INTEGER = 2_147_483_647;

function badRequest(code: string, detail: string): never {
  throw new DomainError(400, code, 'Bad Request', detail);
}

function conflict(code: string, detail: string): never {
  throw new DomainError(409, code, 'Conflict', detail);
}

function notFound(): never {
  throw new DomainError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Not Found', 'The inventory item was not found.');
}

function normalizeCode(value: string): string {
  const code = value.trim().toUpperCase();
  if (code.length < 2 || code.length > 120 || !/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(code)) {
    badRequest('INVALID_INVENTORY_CODE', 'Use 2–120 uppercase letters, numbers, and single hyphen separators for the material code.');
  }
  return code;
}

function normalizeName(value: string): string {
  const name = value.trim();
  if (!name || name.length > 240) badRequest('INVALID_INVENTORY_NAME', 'Enter a material name of at most 240 characters.');
  return name;
}

function normalizeItemType(value: string): string {
  const itemType = value.trim();
  if (!itemType || itemType.length > 80) badRequest('INVALID_INVENTORY_TYPE', 'Enter a material type of at most 80 characters.');
  return itemType;
}

function normalizeSpecifications(value: unknown): JsonObject {
  if (!isJsonObject(value) || Object.keys(value).length > 50) {
    badRequest('INVALID_INVENTORY_SPECIFICATIONS', 'Specifications must be a JSON object with at most 50 properties.');
  }
  return value;
}

function normalizeNote(value: string | undefined, required: boolean): string | null {
  const note = value?.trim() ?? '';
  if (required && !note) badRequest('ADJUSTMENT_REASON_REQUIRED', 'An adjustment reason is required.');
  if (note.length > 1000) badRequest('INVALID_MOVEMENT_NOTE', 'The movement reason must be at most 1000 characters.');
  return note || null;
}

function validateOperationKey(value: string): string {
  const key = value.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,159}$/.test(key)) {
    badRequest('INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key must be 8–160 characters using letters, numbers, dots, underscores, colons, or hyphens.');
  }
  return key;
}

function uniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof current !== 'object' || current === null) return false;
    const value = current as { code?: unknown; cause?: unknown };
    if (value.code === '23505') return true;
    current = value.cause;
  }
  return false;
}

function itemDto(item: InventoryItemRow) {
  return {
    id: item.id,
    code: item.code,
    name: item.name,
    itemType: item.itemType,
    specifications: item.specifications,
    onHandQty: item.onHandQty,
    reservedQty: item.reservedQty,
    availableQty: item.onHandQty - item.reservedQty,
    unit: 'piece' as const,
    status: item.status as 'ACTIVE' | 'INACTIVE',
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

function movementDto(movement: StockMovementRow, actor: { id: string; email: string; displayName: string | null } | null) {
  return {
    id: movement.id,
    inventoryItemId: movement.inventoryItemId,
    movementType: movement.movementType as 'RECEIPT' | 'CONSUME' | 'ADJUSTMENT' | 'RETURN',
    quantityDelta: movement.quantityDelta,
    referenceType: movement.referenceType,
    referenceId: movement.referenceId,
    operationKey: movement.operationKey,
    actor,
    note: movement.note,
    createdAt: movement.createdAt.toISOString(),
  };
}

function pageMeta(page: number, pageSize: number, total: number) {
  return { page, pageSize, total, totalPages: total === 0 ? 0 : Math.ceil(total / pageSize) };
}

function sameMovementPayload(
  movement: StockMovementRow,
  expected: { itemId: string; type: string; quantityDelta: number; actorUserId: string; note: string | null },
): boolean {
  return movement.inventoryItemId === expected.itemId && movement.movementType === expected.type &&
    movement.quantityDelta === expected.quantityDelta && movement.actorUserId === expected.actorUserId && movement.note === expected.note;
}

export class InventoryService {
  constructor(private readonly store: InventoryStore) {}

  async list(query: InventoryItemQuery) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const result = await this.store.listItems({
      page,
      pageSize,
      sort: query.sort ?? '-createdAt',
      ...(query.search?.trim() ? { search: query.search.trim() } : {}),
      ...(query.itemType?.trim() ? { itemType: query.itemType.trim() } : {}),
      ...(query.status ? { status: query.status } : {}),
    });
    return { data: result.items.map(itemDto), total: result.total, meta: pageMeta(page, pageSize, result.total) };
  }

  async get(id: string) {
    const item = await this.store.getItem(id);
    if (!item) notFound();
    return itemDto(item);
  }

  async detail(id: string) {
    const item = await this.store.getItem(id);
    if (!item) notFound();
    const variants = await this.store.listLinkedVariants(id);
    return { item: itemDto(item), variants };
  }

  async create(input: InventoryItemInput) {
    const normalized = {
      code: normalizeCode(input.code),
      name: normalizeName(input.name),
      itemType: normalizeItemType(input.itemType),
      specifications: normalizeSpecifications(input.specifications ?? {}),
      unit: 'piece' as const,
    };
    try {
      const item = await this.store.createItem(normalized);
      return itemDto(item);
    } catch (error) {
      if (uniqueViolation(error)) conflict('INVENTORY_CODE_EXISTS', 'An inventory item already uses this material code.');
      throw error;
    }
  }

  async update(id: string, input: InventoryItemPatch) {
    try {
      return await this.store.transaction(async (transaction) => {
        const current = await transaction.getItem(id, true);
        if (!current) notFound();
        if (input.status === 'INACTIVE' && current.status !== 'INACTIVE' && await transaction.countHeldReservations(id) > 0) {
          conflict('INVENTORY_ITEM_HAS_RESERVATIONS', 'Release or consume held reservations before deactivating this material.');
        }
        if (input.status === 'INACTIVE' && current.status !== 'INACTIVE' && await transaction.countLinkedVariants(id) > 0) {
          conflict('INVENTORY_ITEM_HAS_VARIANTS', 'Unlink all product variants before deactivating this material.');
        }
        const patch: Parameters<InventoryStore['updateItem']>[1] = {};
        if (input.code !== undefined) patch.code = normalizeCode(input.code);
        if (input.name !== undefined) patch.name = normalizeName(input.name);
        if (input.itemType !== undefined) patch.itemType = normalizeItemType(input.itemType);
        if (input.specifications !== undefined) patch.specifications = normalizeSpecifications(input.specifications) as InventoryItemRow['specifications'];
        if (input.unit !== undefined) patch.unit = input.unit;
        if (input.status !== undefined) patch.status = input.status;
        const updated = await transaction.updateItem(id, patch);
        if (!updated) notFound();
        return itemDto(updated);
      });
    } catch (error) {
      if (uniqueViolation(error)) conflict('INVENTORY_CODE_EXISTS', 'An inventory item already uses this material code.');
      throw error;
    }
  }

  async movements(id: string, page = 1, pageSize = 25) {
    if (!await this.store.getItem(id)) notFound();
    const result = await this.store.listMovements(id, { page, pageSize });
    return {
      data: result.items.map(({ movement, actor }) => movementDto(movement, actor)),
      total: result.total,
      meta: pageMeta(page, pageSize, result.total),
    };
  }

  async receive(id: string, quantity: number, operationKeyInput: string, actorUserId: string, noteInput?: string) {
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_POSTGRES_INTEGER) {
      badRequest('INVALID_RECEIPT_QUANTITY', 'Receipt quantity must be a positive whole number.');
    }
    return this.applyMovement({
      itemId: id,
      movementType: 'RECEIPT',
      quantityDelta: quantity,
      operationKey: validateOperationKey(operationKeyInput),
      actorUserId,
      note: normalizeNote(noteInput, false),
    });
  }

  async adjust(id: string, quantityDelta: number, reasonInput: string, operationKeyInput: string, actorUserId: string) {
    if (!Number.isInteger(quantityDelta) || quantityDelta === 0 || Math.abs(quantityDelta) > MAX_POSTGRES_INTEGER) {
      badRequest('INVALID_ADJUSTMENT_QUANTITY', 'Adjustment must be a non-zero whole number.');
    }
    return this.applyMovement({
      itemId: id,
      movementType: 'ADJUSTMENT',
      quantityDelta,
      operationKey: validateOperationKey(operationKeyInput),
      actorUserId,
      note: normalizeNote(reasonInput, true),
    });
  }

  private async applyMovement(input: {
    itemId: string;
    movementType: 'RECEIPT' | 'ADJUSTMENT';
    quantityDelta: number;
    operationKey: string;
    actorUserId: string;
    note: string | null;
  }) {
    const expected = {
      itemId: input.itemId,
      type: input.movementType,
      quantityDelta: input.quantityDelta,
      actorUserId: input.actorUserId,
      note: input.note,
    };
    try {
      return await this.store.transaction(async (transaction) => {
        const previous = await transaction.getMovementByOperationKey(input.operationKey);
        if (previous) {
          if (!sameMovementPayload(previous, expected)) conflict('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used for a different stock operation.');
          const item = await transaction.getItem(previous.inventoryItemId);
          const details = await transaction.getMovement(previous.id);
          if (!item || !details) throw new Error('The existing stock movement is inconsistent.');
          return { item: itemDto(item), movement: movementDto(details.movement, details.actor) };
        }

        const item = await transaction.getItem(input.itemId, true);
        if (!item) notFound();
        if (input.movementType === 'RECEIPT' && item.status !== 'ACTIVE') {
          conflict('INVENTORY_ITEM_INACTIVE', 'A receipt cannot be recorded for an inactive material.');
        }
        const nextOnHand = item.onHandQty + input.quantityDelta;
        if (nextOnHand > MAX_POSTGRES_INTEGER) conflict('INVENTORY_QUANTITY_OVERFLOW', 'The resulting on-hand quantity exceeds the supported range.');
        if (nextOnHand < 0) conflict('INSUFFICIENT_ON_HAND', 'On-hand quantity cannot be negative.');
        if (nextOnHand < item.reservedQty) conflict('ADJUSTMENT_BELOW_RESERVED', 'On-hand quantity cannot be reduced below the currently reserved quantity.');

        const updated = await transaction.updateCounts(item.id, nextOnHand, item.reservedQty);
        if (!updated) notFound();
        const movement = await transaction.createMovement({
          inventoryItemId: item.id,
          movementType: input.movementType,
          quantityDelta: input.quantityDelta,
          referenceType: null,
          referenceId: null,
          operationKey: input.operationKey,
          actorUserId: input.actorUserId,
          note: input.note,
        });
        const details = await transaction.getMovement(movement.id);
        if (!details) throw new Error('The new stock movement could not be read back.');
        return { item: itemDto(updated), movement: movementDto(details.movement, details.actor) };
      });
    } catch (error) {
      if (!uniqueViolation(error)) throw error;
      const existing = await this.store.getMovementByOperationKey(input.operationKey);
      if (!existing) conflict('STOCK_MOVEMENT_CONFLICT', 'A stock movement conflicts with an existing record.');
      if (!sameMovementPayload(existing, expected)) conflict('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used for a different stock operation.');
      const item = await this.store.getItem(existing.inventoryItemId);
      const details = await this.store.getMovement(existing.id);
      if (!item || !details) throw new Error('The existing stock movement is inconsistent.', { cause: error });
      return { item: itemDto(item), movement: movementDto(details.movement, details.actor) };
    }
  }

  async reserveForOrderItem(orderItemId: string, expiresAt: Date | null = null): Promise<StockReservationRow> {
    return this.store.transaction(async (transaction) => {
      const orderItem = await transaction.getOrderItem(orderItemId, true);
      if (!orderItem) throw new DomainError(404, 'ORDER_ITEM_NOT_FOUND', 'Not Found', 'The order item was not found.');
      if (!Number.isInteger(orderItem.quantity) || orderItem.quantity < 1) conflict('INVALID_ORDER_ITEM_QUANTITY', 'The order item quantity is invalid.');
      const previous = await transaction.getReservationByOrderItem(orderItem.id, true);
      if (previous) {
        if (previous.status === 'HELD' && previous.quantity === orderItem.quantity) return previous;
        conflict('RESERVATION_ALREADY_EXISTS', 'This order item already has a reservation that cannot be held again.');
      }
      const inventoryItemId = await transaction.getVariantInventoryItemId(orderItem.variantId);
      if (!inventoryItemId) conflict('VARIANT_INVENTORY_NOT_LINKED', 'The order item variant has no linked inventory item.');
      const item = await transaction.getItem(inventoryItemId, true);
      if (!item) notFound();
      if (item.status !== 'ACTIVE') conflict('INVENTORY_ITEM_INACTIVE', 'An inactive material cannot be reserved.');
      if (item.onHandQty - item.reservedQty < orderItem.quantity) conflict('INSUFFICIENT_AVAILABLE_STOCK', 'There is not enough available stock for this order item.');
      const updated = await transaction.updateCounts(item.id, item.onHandQty, item.reservedQty + orderItem.quantity);
      if (!updated) notFound();
      return transaction.createReservation({
        orderItemId: orderItem.id,
        inventoryItemId: item.id,
        quantity: orderItem.quantity,
        status: 'HELD',
        expiresAt,
        releasedAt: null,
        consumedAt: null,
      });
    });
  }

  async getReservation(id: string): Promise<StockReservationRow> {
    const reservation = await this.store.getReservation(id);
    if (!reservation) throw new DomainError(404, 'RESERVATION_NOT_FOUND', 'Not Found', 'The stock reservation was not found.');
    return reservation;
  }

  async releaseReservation(id: string): Promise<StockReservationRow> {
    return this.store.transaction(async (transaction) => {
      const reservation = await transaction.getReservation(id, true);
      if (!reservation) throw new DomainError(404, 'RESERVATION_NOT_FOUND', 'Not Found', 'The stock reservation was not found.');
      if (reservation.status === 'RELEASED') return reservation;
      if (reservation.status !== 'HELD') conflict('RESERVATION_NOT_HELD', 'Only a held reservation can be released.');
      const item = await transaction.getItem(reservation.inventoryItemId, true);
      if (!item) notFound();
      if (item.reservedQty < reservation.quantity) conflict('RESERVATION_INVARIANT_FAILED', 'The reserved quantity is inconsistent with this reservation.');
      const updatedItem = await transaction.updateCounts(item.id, item.onHandQty, item.reservedQty - reservation.quantity);
      if (!updatedItem) notFound();
      const updatedReservation = await transaction.updateReservation(reservation.id, 'RELEASED', new Date());
      if (!updatedReservation) throw new Error('The reservation could not be released.');
      return updatedReservation;
    });
  }

  async consumeReservation(id: string): Promise<StockReservationRow> {
    return this.store.transaction(async (transaction) => {
      const reservation = await transaction.getReservation(id, true);
      if (!reservation) throw new DomainError(404, 'RESERVATION_NOT_FOUND', 'Not Found', 'The stock reservation was not found.');
      if (reservation.status === 'CONSUMED') return reservation;
      if (reservation.status !== 'HELD') conflict('RESERVATION_NOT_HELD', 'Only a held reservation can be consumed.');
      const item = await transaction.getItem(reservation.inventoryItemId, true);
      if (!item) notFound();
      if (item.reservedQty < reservation.quantity || item.onHandQty < reservation.quantity) {
        conflict('RESERVATION_INVARIANT_FAILED', 'The on-hand or reserved quantity is inconsistent with this reservation.');
      }
      const updatedItem = await transaction.updateCounts(
        item.id,
        item.onHandQty - reservation.quantity,
        item.reservedQty - reservation.quantity,
      );
      if (!updatedItem) notFound();
      const at = new Date();
      const updatedReservation = await transaction.updateReservation(reservation.id, 'CONSUMED', at);
      if (!updatedReservation) throw new Error('The reservation could not be consumed.');
      await transaction.createMovement({
        inventoryItemId: item.id,
        movementType: 'CONSUME',
        quantityDelta: -reservation.quantity,
        referenceType: 'stock_reservation',
        referenceId: reservation.id,
        operationKey: `reservation-consume:${reservation.id}`,
        actorUserId: null,
        note: 'Reservation consumption',
      });
      return updatedReservation;
    });
  }
}
