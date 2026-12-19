import { createHash } from 'node:crypto';
import type { AdminOrderQuery, CommerceStore, OrderRow } from '../../core/repositories/commerce-store.js';
import type { InventoryStore } from '../../core/repositories/inventory-store.js';
import type { JsonObject } from '../../core/database/schema/shared.js';
import { DomainError } from '../../core/shared/domain-error.js';
import type { InventoryService } from '../inventory/inventory-service.js';
import type { CheckoutPolicy } from '../checkout/checkout-service.js';

const IDEMPOTENCY_EXPIRY = new Date('9999-12-31T23:59:59.999Z');

export type OrderAction = 'confirm' | 'cancel' | 'start-processing' | 'ship' | 'complete' | 'reconcile-payment';

export interface OrderActionState {
  action: OrderAction;
  allowed: boolean;
  blocker: string | null;
}

function objectValue(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function requestHash(value: unknown): string {
  return createHash('sha256').update(stableJson(value)).digest('hex');
}

function uniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}

function fail(status: number, code: string, title: string, message: string): never {
  throw new DomainError(status, code, title, message);
}

function customer(order: OrderRow) {
  const contact = objectValue(order.contactInfo) ?? {};
  return {
    recipientName: stringValue(contact.recipientName),
    phone: stringValue(contact.phone),
    email: stringValue(contact.email),
  };
}

function snapshotProductName(snapshot: JsonObject): string | null {
  return stringValue(objectValue(snapshot.product)?.name);
}

function snapshotVariant(snapshot: JsonObject): Record<string, unknown> {
  return objectValue(snapshot.variant) ?? {};
}

function customerSnapshot(snapshot: JsonObject): JsonObject {
  const product = objectValue(snapshot.product) ?? {};
  const productType = objectValue(product.productType) ?? {};
  const variant = objectValue(snapshot.variant) ?? {};
  const sale = objectValue(snapshot.sale) ?? {};
  const optionLabels = Array.isArray(variant.optionLabels)
    ? variant.optionLabels.flatMap((value) => {
        const option = objectValue(value);
        const code = stringValue(option?.code);
        const label = stringValue(option?.label);
        const valueText = stringValue(option?.value);
        return code && label && valueText ? [{ code, label, value: valueText }] : [];
      })
    : [];
  return {
    schemaVersion: typeof snapshot.schemaVersion === 'number' ? snapshot.schemaVersion : 1,
    product: {
      ...(stringValue(product.id) ? { id: stringValue(product.id)! } : {}),
      ...(stringValue(product.name) ? { name: stringValue(product.name)! } : {}),
      ...(stringValue(product.slug) ? { slug: stringValue(product.slug)! } : {}),
      productType: { ...(stringValue(productType.name) ? { name: stringValue(productType.name)! } : {}) },
    },
    variant: {
      ...(stringValue(variant.id) ? { id: stringValue(variant.id)! } : {}),
      ...(stringValue(variant.sku) ? { sku: stringValue(variant.sku)! } : {}),
      optionLabels,
    },
    publicThumbnailMediaId: stringValue(snapshot.publicThumbnailMediaId),
    publicThumbnailUrl: stringValue(snapshot.publicThumbnailUrl),
    sale: {
      currency: stringValue(sale.currency) ?? 'VND',
      unitPrice: stringValue(sale.unitPrice) ?? '0.00',
      quantity: typeof sale.quantity === 'number' ? sale.quantity : 0,
      lineTotal: stringValue(sale.lineTotal) ?? '0.00',
    },
  };
}

function paymentSummary(payment: { id: string; method: string; provider: string | null; providerReference: string | null; status: string; amount: string; currency: string; paidAt: Date | null }) {
  return {
    id: payment.id,
    method: payment.method,
    provider: payment.provider,
    status: payment.status,
    amount: payment.amount,
    currency: payment.currency.trim(),
    transactionReference: payment.providerReference,
    paidAt: payment.paidAt?.toISOString() ?? null,
  };
}

function commandResult(order: OrderRow) {
  return { id: order.id, orderNumber: order.orderNumber, status: order.status };
}

export class OrderService {
  constructor(
    private readonly store: CommerceStore,
    private readonly inventory: InventoryService,
    private readonly policy: CheckoutPolicy,
  ) {}

  async listAdmin(query: AdminOrderQuery, includeContact = true) {
    const page = await this.store.listOrders(query);
    const orderIds = page.items.map(({ id }) => id);
    const [lineItems, payments] = await Promise.all([
      this.store.listOrderItems(orderIds),
      this.store.listPayments(orderIds),
    ]);
    const itemsByOrder = new Map<string, typeof lineItems>();
    for (const item of lineItems) {
      const current = itemsByOrder.get(item.orderId) ?? [];
      current.push(item);
      itemsByOrder.set(item.orderId, current);
    }
    const paymentsByOrder = new Map<string, typeof payments>();
    for (const payment of payments) {
      const current = paymentsByOrder.get(payment.orderId) ?? [];
      current.push(payment);
      paymentsByOrder.set(payment.orderId, current);
    }
    return {
      data: page.items.map((order) => {
        const lines = itemsByOrder.get(order.id) ?? [];
        const productNames = [...new Set(lines.map(({ productSnapshot }) => snapshotProductName(productSnapshot)).filter((name): name is string => name !== null))];
        const latestPayment = paymentsByOrder.get(order.id)?.[0];
        return {
          id: order.id,
          orderNumber: order.orderNumber,
          customer: includeContact ? customer(order) : { recipientName: null, phone: null, email: null },
          productSummary: productNames.length > 2 ? `${productNames.slice(0, 2).join(', ')} +${productNames.length - 2}` : productNames.join(', '),
          itemCount: lines.reduce((total, line) => total + line.quantity, 0),
          currency: order.currency.trim(),
          totalAmount: order.totalAmount,
          paymentMethod: latestPayment?.method ?? null,
          paymentStatus: latestPayment?.status ?? 'NOT_CREATED',
          status: order.status,
          createdAt: order.createdAt.toISOString(),
        };
      }),
      meta: { page: query.page, pageSize: query.pageSize, total: page.total, totalPages: Math.ceil(page.total / query.pageSize) },
    };
  }

  async getAdminDetail(id: string, permissions: string[], includeContact = true) {
    const order = await this.store.getOrder(id);
    if (!order) fail(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');
    const [items, payments, reservations, history] = await Promise.all([
      this.store.listOrderItems([order.id]),
      this.store.listPayments([order.id]),
      this.store.listReservations(order.id),
      this.store.listAuditHistory(order.id),
    ]);
    const itemById = new Map(items.map((item) => [item.id, item]));
    const reservedByInventory = new Map<string, {
      inventoryItemId: string;
      code: string | null;
      name: string | null;
      unit: string | null;
      specifications: unknown;
      totalQuantity: number;
      heldQuantity: number;
      releasedQuantity: number;
      consumedQuantity: number;
    }>();
    for (const reservation of reservations) {
      const orderItem = itemById.get(reservation.orderItemId);
      const variant = orderItem ? snapshotVariant(orderItem.productSnapshot) : {};
      const current = reservedByInventory.get(reservation.inventoryItemId) ?? {
        inventoryItemId: reservation.inventoryItemId,
        code: stringValue(variant.inventoryItemCode),
        name: stringValue(variant.inventoryItemName),
        unit: stringValue(variant.inventoryUnit),
        specifications: variant.inventorySpecifications ?? {},
        totalQuantity: 0,
        heldQuantity: 0,
        releasedQuantity: 0,
        consumedQuantity: 0,
      };
      current.totalQuantity += reservation.quantity;
      if (reservation.status === 'HELD') current.heldQuantity += reservation.quantity;
      if (reservation.status === 'RELEASED') current.releasedQuantity += reservation.quantity;
      if (reservation.status === 'CONSUMED') current.consumedQuantity += reservation.quantity;
      reservedByInventory.set(reservation.inventoryItemId, current);
    }
    const latestPayment = payments[0] ?? null;
    const actionStates = this.actionStates(order, latestPayment, reservations, permissions);
    return {
      data: {
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        customer: includeContact ? customer(order) : { recipientName: null, phone: null, email: null },
        shippingAddress: includeContact ? order.shippingAddress : {},
        pricing: {
          currency: order.currency.trim(),
          subtotalAmount: order.subtotalAmount,
          discountAmount: order.discountAmount,
          shippingFee: order.shippingFee,
          taxAmount: order.taxAmount,
          totalAmount: order.totalAmount,
        },
        items: items.map((item) => ({
          id: item.id,
          productSnapshot: item.productSnapshot,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineTotal: item.lineTotal,
          reservation: reservations.find((reservation) => reservation.orderItemId === item.id)
            ? (() => {
                const reservation = reservations.find((row) => row.orderItemId === item.id);
                return reservation ? { id: reservation.id, status: reservation.status, quantity: reservation.quantity } : null;
              })()
            : null,
        })),
        payments: payments.map(paymentSummary),
        reservationsByInventory: [...reservedByInventory.values()],
        history: history.map(({ log, actor }) => ({
          id: log.id,
          action: log.action,
          at: log.createdAt.toISOString(),
          actor: actor ? { id: actor.id, displayName: actor.displayName, email: actor.email } : null,
          details: log.details,
        })),
        allowedActions: actionStates.filter(({ allowed }) => allowed).map(({ action }) => action),
        actionStates,
        createdAt: order.createdAt.toISOString(),
        updatedAt: order.updatedAt.toISOString(),
      },
    };
  }

  async getGuestOrderByNumber(orderNumber: string, tokenHash: string) {
    const order = await this.store.getOrderByNumberForGuest(orderNumber, tokenHash);
    if (!order) fail(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');
    const [items, payments] = await Promise.all([
      this.store.listOrderItems([order.id]),
      this.store.listPayments([order.id]),
    ]);
    return {
      data: {
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        contact: customer(order),
        shippingAddress: order.shippingAddress,
        pricing: {
          currency: order.currency.trim(),
          subtotalAmount: order.subtotalAmount,
          discountAmount: order.discountAmount,
          shippingFee: order.shippingFee,
          taxAmount: order.taxAmount,
          totalAmount: order.totalAmount,
        },
        items: items.map((item) => ({
          productSnapshot: customerSnapshot(item.productSnapshot),
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineTotal: item.lineTotal,
        })),
        payments: payments.map(paymentSummary),
        createdAt: order.createdAt.toISOString(),
      },
    };
  }

  async getAdminHistory(id: string) {
    const order = await this.store.getOrder(id);
    if (!order) fail(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');
    const history = await this.store.listAuditHistory(order.id);
    return {
      data: history.map(({ log, actor }) => ({
        id: log.id,
        action: log.action,
        at: log.createdAt.toISOString(),
        actor: actor ? { id: actor.id, displayName: actor.displayName, email: actor.email } : null,
        details: log.details,
      })),
    };
  }

  async confirmCodOrder(orderId: string, actorId: string, idempotencyKey: string, requestId: string) {
    if (!this.policy.codEnabled) fail(409, 'ORDER_CONFIRMATION_POLICY_UNCONFIGURED', 'Conflict', 'COD order confirmation is not enabled by the current server policy.');
    return this.runCommand(orderId, 'confirm', actorId, idempotencyKey, {}, async ({ commerce, order }) => {
      if (order.status !== 'PENDING') fail(409, 'INVALID_ORDER_TRANSITION', 'Conflict', 'Only a pending order can be confirmed.');
      const payments = await commerce.listPayments([order.id]);
      const codPayment = payments.find(({ method }) => method === 'COD');
      if (!codPayment || codPayment.status !== 'PENDING') fail(409, 'COD_PAYMENT_REQUIRED', 'Conflict', 'A pending COD payment record is required to confirm this order.');
      const confirmedAt = new Date();
      const updated = await commerce.transitionOrder(order.id, { status: 'CONFIRMED', confirmedAt });
      if (!updated) fail(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');
      await commerce.createAuditLog({
        actorUserId: actorId, action: 'order.confirmed', resourceType: 'order', resourceId: order.id, requestId,
        details: { from: order.status, to: 'CONFIRMED', paymentStatus: codPayment.status, confirmedAt: confirmedAt.toISOString() },
      });
      return updated;
    });
  }

  async cancelOrder(orderId: string, actorId: string, reason: string, idempotencyKey: string, requestId: string) {
    if (!this.policy.cancellationEnabled) fail(409, 'ORDER_CANCELLATION_POLICY_UNCONFIGURED', 'Conflict', 'Order cancellation is not enabled by the current server policy.');
    return this.runCommand(orderId, 'cancel', actorId, idempotencyKey, { reason }, async ({ commerce, inventory, order }) => {
      if (order.status !== 'PENDING' && order.status !== 'CONFIRMED') fail(409, 'INVALID_ORDER_TRANSITION', 'Conflict', 'Only pending or confirmed orders can be cancelled.');
      const [payments, reservations] = await Promise.all([
        commerce.listPayments([order.id]),
        commerce.listReservations(order.id, true),
      ]);
      if (payments.some(({ status }) => status === 'SUCCEEDED')) fail(409, 'PAYMENT_REVERSAL_REQUIRED', 'Conflict', 'A successful payment requires an approved refund or reconciliation workflow.');
      if (reservations.some(({ status }) => status === 'CONSUMED')) fail(409, 'PRODUCTION_ALREADY_STARTED', 'Conflict', 'Consumed stock cannot be restored by cancelling an order.');
      for (const reservation of reservations) {
        if (reservation.status === 'HELD') await this.inventory.releaseReservationInTransaction(inventory, reservation.id);
      }
      const cancelledAt = new Date();
      const updated = await commerce.transitionOrder(order.id, {
        status: 'CANCELLED', cancelledAt, cancellationReason: reason,
      });
      if (!updated) fail(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');
      await commerce.createAuditLog({
        actorUserId: actorId, action: 'order.cancelled', resourceType: 'order', resourceId: order.id, requestId,
        details: { from: order.status, to: 'CANCELLED', reason, releasedReservationIds: reservations.filter(({ status }) => status === 'HELD').map(({ id }) => id) },
      });
      return updated;
    });
  }

  async unavailableTransition(action: 'start-processing' | 'ship' | 'complete'): Promise<never> {
    if (action === 'start-processing') fail(409, 'PRODUCTION_WORKFLOW_UNAVAILABLE', 'Conflict', 'Production approval and job-start workflow are not implemented.');
    if (action === 'ship') fail(409, 'SHIPPING_WORKFLOW_UNAVAILABLE', 'Conflict', 'Shipping provider and shipment confirmation are not configured.');
    fail(409, 'DELIVERY_CONFIRMATION_UNAVAILABLE', 'Conflict', 'Delivery confirmation policy is not configured.');
  }

  private actionStates(
    order: OrderRow,
    payment: { method: string; status: string } | null,
    reservations: Array<{ status: string }>,
    permissions: string[],
  ): OrderActionState[] {
    const states: OrderActionState[] = [];
    const hasPermission = (permission: string): boolean => permissions.includes(permission);
    const consumed = reservations.some(({ status }) => status === 'CONSUMED');
    const paid = payment?.status === 'SUCCEEDED';
    const confirmBlocker = !hasPermission('order:confirm') ? 'PERMISSION_REQUIRED'
      : !this.policy.codEnabled ? 'ORDER_CONFIRMATION_POLICY_UNCONFIGURED'
        : order.status !== 'PENDING' ? 'INVALID_ORDER_TRANSITION'
          : payment?.method !== 'COD' || payment.status !== 'PENDING' ? 'COD_PAYMENT_REQUIRED'
            : null;
    states.push({ action: 'confirm', allowed: confirmBlocker === null, blocker: confirmBlocker });
    const cancelBlocker = !hasPermission('order:cancel') ? 'PERMISSION_REQUIRED'
      : !this.policy.cancellationEnabled ? 'ORDER_CANCELLATION_POLICY_UNCONFIGURED'
        : order.status !== 'PENDING' && order.status !== 'CONFIRMED' ? 'INVALID_ORDER_TRANSITION'
          : consumed ? 'PRODUCTION_ALREADY_STARTED'
            : paid ? 'PAYMENT_REVERSAL_REQUIRED'
              : null;
    states.push({ action: 'cancel', allowed: cancelBlocker === null, blocker: cancelBlocker });
    states.push({ action: 'start-processing', allowed: false, blocker: hasPermission('order:fulfill') ? 'PRODUCTION_WORKFLOW_UNAVAILABLE' : 'PERMISSION_REQUIRED' });
    states.push({ action: 'ship', allowed: false, blocker: hasPermission('order:fulfill') ? 'SHIPPING_WORKFLOW_UNAVAILABLE' : 'PERMISSION_REQUIRED' });
    states.push({ action: 'complete', allowed: false, blocker: hasPermission('order:fulfill') ? 'DELIVERY_CONFIRMATION_UNAVAILABLE' : 'PERMISSION_REQUIRED' });
    states.push({ action: 'reconcile-payment', allowed: false, blocker: hasPermission('order:payment:reconcile') ? 'PAYMENT_RECONCILIATION_UNAVAILABLE' : 'PERMISSION_REQUIRED' });
    return states;
  }

  private async runCommand(
    orderId: string,
    action: 'confirm' | 'cancel',
    actorId: string,
    idempotencyKey: string,
    payload: JsonObject,
    apply: (transaction: { commerce: CommerceStore; inventory: InventoryStore; order: OrderRow }) => Promise<OrderRow>,
  ) {
    if (!/^[A-Za-z0-9._:-]{8,160}$/.test(idempotencyKey)) fail(400, 'IDEMPOTENCY_KEY_INVALID', 'Bad Request', 'Idempotency-Key must be 8 to 160 safe characters.');
    const scope = `admin-order:${action}:${orderId}:${actorId}`;
    const bodyHash = requestHash({ orderId, action, actorId, payload });
    try {
      return await this.store.transaction(async ({ commerce, inventory }) => {
        const previous = await commerce.findIdempotencyRecord(scope, idempotencyKey, true);
        if (previous) return this.replayCommand(commerce, previous, bodyHash);
        await commerce.createIdempotencyRecord({
          scope, key: idempotencyKey, requestHash: bodyHash, status: 'PROCESSING',
          responseStatus: null, responseBody: null, expiresAt: IDEMPOTENCY_EXPIRY,
        });
        const order = await commerce.getOrder(orderId, true);
        if (!order) fail(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');
        const updated = await apply({ commerce, inventory, order });
        await commerce.completeIdempotencyRecord(scope, idempotencyKey, 200, { orderId: updated.id, action, status: updated.status });
        return commandResult(updated);
      });
    } catch (error) {
      if (!uniqueViolation(error)) throw error;
      const previous = await this.store.findIdempotencyRecord(scope, idempotencyKey);
      if (!previous) fail(409, 'ORDER_COMMAND_CONFLICT', 'Conflict', 'The order changed while processing the command. Refresh the order and retry.');
      return this.replayCommand(this.store, previous, bodyHash);
    }
  }

  private async replayCommand(
    commerce: CommerceStore,
    previous: NonNullable<Awaited<ReturnType<CommerceStore['findIdempotencyRecord']>>>,
    bodyHash: string,
  ) {
    if (previous.requestHash !== bodyHash) fail(409, 'IDEMPOTENCY_KEY_REUSED', 'Conflict', 'Idempotency-Key was already used for a different order command.');
    if (previous.status !== 'COMPLETED') fail(409, 'IDEMPOTENCY_IN_PROGRESS', 'Conflict', 'The order command is still being processed. Retry with the same key shortly.');
    const response = objectValue(previous.responseBody);
    const orderId = response?.orderId;
    if (typeof orderId !== 'string') throw new Error('Completed order command record has no order reference.');
    const order = await commerce.getOrder(orderId);
    if (!order) fail(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');
    const replayStatus = typeof response?.status === 'string' ? response.status : order.status;
    return { id: order.id, orderNumber: order.orderNumber, status: replayStatus };
  }
}
