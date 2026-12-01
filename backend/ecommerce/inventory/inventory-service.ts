import { isJsonObject, type JsonObject } from '../../core/database/schema/shared.js';
import type { InventoryItemRow, InventoryStore, StockMovementRow, StockReservationRow } from '../../core/repositories/inventory-store.js';
import type { CatalogStore, ProductMetadataRow, ProductTypeRow } from '../../core/repositories/catalog-store.js';
import type { InventoryItemInput, InventoryItemPatch, InventoryItemQuery } from './contracts.js';
import { DomainError } from '../../core/shared/domain-error.js';
import { buildStockIdentity, normalizeDefaultMetadata, validateDefaultMetadata } from '../catalog/rules.js';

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

function itemDto(item: InventoryItemRow, productType: Pick<ProductTypeRow, 'id' | 'code' | 'name'> | null, configurationStatus: 'READY' | 'LEGACY' | 'NEEDS_REVIEW', configurationIssues: string[]) {
  return {
    id: item.id,
    code: item.code,
    name: item.name,
    itemType: item.itemType,
    productTypeId: item.productTypeId,
    productType,
    specifications: item.specifications,
    legacySpecifications: item.legacySpecifications ?? (item.productTypeId ? null : item.specifications),
    configurationStatus,
    configurationIssues,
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
  constructor(private readonly store: InventoryStore, private readonly catalog?: CatalogStore) {}

  private async getTypeConfiguration(productTypeId: string): Promise<{ productType: ProductTypeRow; defaults: ReturnType<typeof normalizeDefaultMetadata>; definitions: ProductMetadataRow[] }> {
    if (!this.catalog) throw new DomainError(503, 'CATALOG_VALIDATION_UNAVAILABLE', 'Service Unavailable', 'Inventory configuration cannot be validated without the catalog metadata store.');
    const productType = await this.catalog.getProductType(productTypeId);
    if (!productType) badRequest('INVALID_PRODUCT_TYPE', 'Choose an existing product type.');
    const defaults = normalizeDefaultMetadata(productType.defaultMetadata);
    const definitions = await this.catalog.getMetadataByCodes(defaults.fields);
    const validatedDefaults = validateDefaultMetadata(productType.defaultMetadata, definitions);
    return { productType, defaults: validatedDefaults, definitions };
  }

  private async serializeItem(item: InventoryItemRow) {
    if (!item.productTypeId) return itemDto(item, null, 'LEGACY', ['Chưa gán Product Type; cần rà soát và ánh xạ thông số thủ công.']);
    if (!this.catalog) return itemDto(item, null, 'NEEDS_REVIEW', ['Không thể xác minh metadata Product Type.']);
    try {
      const { productType, defaults, definitions } = await this.getTypeConfiguration(item.productTypeId);
      const built = buildStockIdentity(productType.id, defaults, definitions, item.specifications);
      if (!item.stockIdentityKey || built.identityKey !== item.stockIdentityKey) {
        return itemDto(item, { id: productType.id, code: productType.code, name: productType.name }, 'NEEDS_REVIEW', ['Thông số không khớp identity đã lưu; cần kiểm tra cấu hình.']);
      }
      return itemDto(item, { id: productType.id, code: productType.code, name: productType.name }, 'READY', []);
    } catch (error) {
      const detail = error instanceof DomainError ? error.message : 'Thông số không thể xác minh theo Product Type.';
      return itemDto(item, null, 'NEEDS_REVIEW', [detail]);
    }
  }

  private async resolveProductType(input: { productTypeId?: string; itemType?: string }): Promise<ProductTypeRow> {
    if (!this.catalog) throw new DomainError(503, 'CATALOG_VALIDATION_UNAVAILABLE', 'Service Unavailable', 'Inventory configuration cannot be validated without the catalog metadata store.');
    const productType = input.productTypeId
      ? await this.catalog.getProductType(input.productTypeId)
      : input.itemType?.trim() ? await this.catalog.getProductTypeByCode(input.itemType.trim()) : null;
    if (!productType) badRequest('INVALID_PRODUCT_TYPE', 'Choose an existing product type.');
    if (!productType.isActive) conflict('INACTIVE_PRODUCT_TYPE', 'New inventory items must use an active product type.');
    return productType;
  }

  private async normalizeForType(productType: ProductTypeRow, specifications: JsonObject) {
    const { defaults, definitions } = await this.getTypeConfiguration(productType.id);
    const result = buildStockIdentity(productType.id, defaults, definitions, specifications);
    return { ...result, defaults, definitions };
  }

  async list(query: InventoryItemQuery) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const result = await this.store.listItems({
      page,
      pageSize,
      sort: query.sort ?? '-createdAt',
      ...(query.search?.trim() ? { search: query.search.trim() } : {}),
      ...(query.itemType?.trim() ? { itemType: query.itemType.trim() } : {}),
      ...(query.productTypeId ? { productTypeId: query.productTypeId } : {}),
      ...(query.specificationCode && query.specificationValue !== undefined ? { specificationCode: query.specificationCode, specificationValue: query.specificationValue } : {}),
      ...(query.status ? { status: query.status } : {}),
    });
    return { data: await Promise.all(result.items.map((item) => this.serializeItem(item))), total: result.total, meta: pageMeta(page, pageSize, result.total) };
  }

  async get(id: string) {
    const item = await this.store.getItem(id);
    if (!item) notFound();
    return this.serializeItem(item);
  }

  async detail(id: string) {
    const item = await this.store.getItem(id);
    if (!item) notFound();
    const variants = await this.store.listLinkedVariants(id);
    return { item: await this.serializeItem(item), variants };
  }

  async create(input: InventoryItemInput) {
    const productType = await this.resolveProductType(input);
    const configuration = await this.normalizeForType(productType, normalizeSpecifications(input.specifications ?? {}));
    const existing = await this.store.getItemByIdentity(productType.id, configuration.identityKey);
    if (existing) conflict('INVENTORY_IDENTITY_EXISTS', `This physical blank already exists as ${existing.code}. Link products to that shared stock item instead of creating another.`);
    const normalized = {
      code: normalizeCode(input.code),
      name: normalizeName(input.name),
      itemType: productType.code,
      productTypeId: productType.id,
      specifications: configuration.specifications,
      legacySpecifications: null,
      stockIdentityKey: configuration.identityKey,
      unit: 'piece' as const,
    };
    try {
      const item = await this.store.createItem(normalized);
      return this.serializeItem(item);
    } catch (error) {
      if (uniqueViolation(error)) {
        const duplicate = await this.store.getItemByIdentity(productType.id, configuration.identityKey);
        if (duplicate) conflict('INVENTORY_IDENTITY_EXISTS', `This physical blank already exists as ${duplicate.code}. Link products to that shared stock item instead of creating another.`);
        conflict('INVENTORY_CODE_EXISTS', 'An inventory item already uses this material code.');
      }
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
        if (input.unit !== undefined) patch.unit = input.unit;
        if (input.status !== undefined) patch.status = input.status;
        const itemTypeChanged = input.itemType !== undefined && input.itemType.trim() !== current.itemType;
        const wantsConfigurationChange = input.productTypeId !== undefined || itemTypeChanged || input.specifications !== undefined || input.legacyFieldMappings !== undefined;
        if (wantsConfigurationChange) {
          const selectedType: { productTypeId?: string; itemType?: string } = {};
          const selectedId = input.productTypeId ?? (itemTypeChanged ? undefined : current.productTypeId ?? undefined);
          const selectedCode = input.productTypeId || (!itemTypeChanged && current.productTypeId) ? undefined : input.itemType;
          if (selectedId) selectedType.productTypeId = selectedId;
          if (selectedCode) selectedType.itemType = selectedCode;
          const productType = await this.resolveProductType(selectedType);
          const legacySource = current.productTypeId ? current.legacySpecifications ?? {} : current.legacySpecifications ?? current.specifications;
          const mappings = input.legacyFieldMappings ?? {};
          const configuredFields = normalizeDefaultMetadata(productType.defaultMetadata).fields;
          const mapped: JsonObject = {};
          const seenTargets = new Set<string>();
          for (const [sourceCode, targetCode] of Object.entries(mappings)) {
            if (!(sourceCode in legacySource)) badRequest('INVALID_LEGACY_FIELD_MAPPING', `Legacy field “${sourceCode}” is not present on this item.`);
            if (!configuredFields.includes(targetCode)) badRequest('INVALID_LEGACY_FIELD_MAPPING', `Target field “${targetCode}” is not part of this product type.`);
            if (seenTargets.has(targetCode)) badRequest('INVALID_LEGACY_FIELD_MAPPING', `More than one legacy field maps to “${targetCode}”.`);
            seenTargets.add(targetCode);
            mapped[targetCode] = legacySource[sourceCode]!;
          }
          const supplied = input.specifications === undefined ? {} : normalizeSpecifications(input.specifications);
          const rawSpecifications = { ...mapped, ...supplied };
          const configuration = await this.normalizeForType(productType, rawSpecifications);
          const identityChanged = current.productTypeId !== productType.id || current.stockIdentityKey !== configuration.identityKey;
          if (identityChanged) {
            const [movementCount, reservationCount, variantCount] = await Promise.all([
              transaction.countMovements(id), transaction.countReservations(id), transaction.countLinkedVariants(id),
            ]);
            if (current.onHandQty > 0 || current.reservedQty > 0 || movementCount > 0 || reservationCount > 0 || variantCount > 0) {
              conflict('INVENTORY_IDENTITY_LOCKED', 'Physical stock identity cannot change after stock, movement, reservation, or variant usage exists. Create a separate inventory item and preserve this history.');
            }
            const duplicate = await transaction.getItemByIdentity(productType.id, configuration.identityKey, id);
            if (duplicate) conflict('INVENTORY_IDENTITY_EXISTS', `This physical blank already exists as ${duplicate.code}. Use the existing shared stock item.`);
          }
          patch.itemType = productType.code;
          patch.productTypeId = productType.id;
          patch.specifications = configuration.specifications;
          patch.stockIdentityKey = configuration.identityKey;
          patch.legacySpecifications = current.legacySpecifications ?? (current.productTypeId ? null : current.specifications);
        }
        const updated = await transaction.updateItem(id, patch);
        if (!updated) notFound();
        return this.serializeItem(updated);
      });
    } catch (error) {
      if (uniqueViolation(error)) {
        if (input.productTypeId !== undefined || input.itemType !== undefined || input.specifications !== undefined || input.legacyFieldMappings !== undefined) {
          conflict('INVENTORY_IDENTITY_EXISTS', 'Another inventory item has the same physical stock identity. Reuse that item rather than duplicating stock.');
        }
        conflict('INVENTORY_CODE_EXISTS', 'An inventory item already uses this material code.');
      }
      throw error;
    }
  }

  async checkIdentity(input: { productTypeId: string; specifications: JsonObject; excludeItemId?: string }) {
    const productType = await this.resolveProductType({ productTypeId: input.productTypeId });
    const configuration = await this.normalizeForType(productType, normalizeSpecifications(input.specifications));
    const [exact, candidates] = await Promise.all([
      this.store.getItemByIdentity(productType.id, configuration.identityKey, input.excludeItemId),
      this.store.listIdentityCandidates(productType.id, input.excludeItemId, 250),
    ]);
    const identityCodes = new Set(configuration.defaults.attributes.filter(({ roles }) => roles.includes('stock_identity')).map(({ code }) => code));
    const similar = candidates.flatMap((item) => {
      if (item.stockIdentityKey === configuration.identityKey) return [];
      const matchingAttributes: string[] = [];
      const differingAttributes: string[] = [];
      for (const code of identityCodes) {
        if (JSON.stringify(item.specifications[code]) === JSON.stringify(configuration.specifications[code])) matchingAttributes.push(code);
        else differingAttributes.push(code);
      }
      return matchingAttributes.length ? [{ item, matchingAttributes, differingAttributes }] : [];
    }).sort((left, right) => right.matchingAttributes.length - left.matchingAttributes.length || left.item.code.localeCompare(right.item.code)).slice(0, 8);
    return {
      identityKey: configuration.identityKey,
      exactMatches: exact ? [await this.serializeItem(exact)] : [],
      similarMatches: await Promise.all(similar.map(async (entry) => ({ ...entry, item: await this.serializeItem(entry.item) }))),
    };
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
          return { item: await this.serializeItem(item), movement: movementDto(details.movement, details.actor) };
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
        return { item: await this.serializeItem(updated), movement: movementDto(details.movement, details.actor) };
      });
    } catch (error) {
      if (!uniqueViolation(error)) throw error;
      const existing = await this.store.getMovementByOperationKey(input.operationKey);
      if (!existing) conflict('STOCK_MOVEMENT_CONFLICT', 'A stock movement conflicts with an existing record.');
      if (!sameMovementPayload(existing, expected)) conflict('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used for a different stock operation.');
      const item = await this.store.getItem(existing.inventoryItemId);
      const details = await this.store.getMovement(existing.id);
      if (!item || !details) throw new Error('The existing stock movement is inconsistent.', { cause: error });
      return { item: await this.serializeItem(item), movement: movementDto(details.movement, details.actor) };
    }
  }

  async reserveForOrderItem(orderItemId: string, expiresAt: Date | null = null): Promise<StockReservationRow> {
    return this.store.transaction((transaction) => this.reserveForOrderItemInTransaction(transaction, orderItemId, expiresAt));
  }

  async reserveForOrderItemInTransaction(
    transaction: InventoryStore,
    orderItemId: string,
    expiresAt: Date | null = null,
  ): Promise<StockReservationRow> {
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
  }

  async getReservation(id: string): Promise<StockReservationRow> {
    const reservation = await this.store.getReservation(id);
    if (!reservation) throw new DomainError(404, 'RESERVATION_NOT_FOUND', 'Not Found', 'The stock reservation was not found.');
    return reservation;
  }

  async releaseReservation(id: string): Promise<StockReservationRow> {
    return this.store.transaction((transaction) => this.releaseReservationInTransaction(transaction, id));
  }

  async releaseReservationInTransaction(transaction: InventoryStore, id: string): Promise<StockReservationRow> {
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
  }

  async consumeReservation(id: string): Promise<StockReservationRow> {
    return this.store.transaction((transaction) => this.consumeReservationInTransaction(transaction, id));
  }

  async consumeReservationInTransaction(transaction: InventoryStore, id: string): Promise<StockReservationRow> {
    const reservation = await transaction.getReservation(id, true);
    if (!reservation) throw new DomainError(404, 'RESERVATION_NOT_FOUND', 'Not Found', 'The stock reservation was not found.');
    if (reservation.status === 'CONSUMED') return reservation;
    if (reservation.status !== 'HELD') conflict('RESERVATION_NOT_HELD', 'Only a held reservation can be consumed.');
    const item = await transaction.getItem(reservation.inventoryItemId, true);
    if (!item) notFound();
    if (item.reservedQty < reservation.quantity || item.onHandQty < reservation.quantity) {
      conflict('RESERVATION_INVARIANT_FAILED', 'The on-hand or reserved quantity is inconsistent with this reservation.');
    }
    const updated = await transaction.updateCounts(
      item.id,
      item.onHandQty - reservation.quantity,
      item.reservedQty - reservation.quantity,
    );
    if (!updated) notFound();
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
  }
}
