import { createHash } from 'node:crypto';
import type {
  CommerceStore,
  OrderItemRow,
  ShipmentEventRow,
  ShipmentRow,
} from '../../core/repositories/commerce-store.js';
import type { JsonObject } from '../../core/database/schema/shared.js';
import { DomainError } from '../../core/shared/domain-error.js';
import type { MockShipmentEventInput, ShipmentProvider, ShipmentStatus } from './shipment-provider.js';
import { MOCK_SHIPMENT_PROVIDER } from './shipment-provider.js';

const IDEMPOTENCY_EXPIRY = new Date('9999-12-31T23:59:59.999Z');
const NEXT_SHIPMENT_STATUSES: Record<ShipmentStatus, ShipmentStatus[]> = {
  CREATED: ['WAITING_PICKUP'],
  WAITING_PICKUP: ['PICKED_UP'],
  PICKED_UP: ['IN_TRANSIT'],
  IN_TRANSIT: ['OUT_FOR_DELIVERY'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'DELIVERY_FAILED'],
  DELIVERY_FAILED: [],
  DELIVERED: [],
};

function fail(status: number, code: string, title: string, message: string): never {
  throw new DomainError(status, code, title, message);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function hash(value: unknown): string {
  return createHash('sha256').update(stableJson(value)).digest('hex');
}

function uniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}

function shipmentView(shipment: ShipmentRow) {
  return {
    id: shipment.id,
    orderId: shipment.orderId,
    provider: shipment.provider,
    trackingNumber: shipment.trackingNumber,
    status: shipment.status,
    failureReason: shipment.failureReason,
    pickedUpAt: shipment.pickedUpAt?.toISOString() ?? null,
    deliveredAt: shipment.deliveredAt?.toISOString() ?? null,
    createdAt: shipment.createdAt.toISOString(),
    updatedAt: shipment.updatedAt.toISOString(),
    isMockData: true as const,
  };
}

function eventView(event: ShipmentEventRow) {
  return {
    id: event.id,
    shipmentId: event.shipmentId,
    eventId: event.providerEventId,
    status: event.status,
    occurredAt: event.occurredAt.toISOString(),
    description: event.description,
    location: event.location,
    previousStatus: event.previousStatus,
    newStatus: event.newStatus,
    processingResult: event.processingResult,
    resultCode: event.resultCode,
    source: event.source,
    createdAt: event.createdAt.toISOString(),
    isMockData: true as const,
  };
}

function validIdempotencyKey(value: string): void {
  if (!/^[A-Za-z0-9._:-]{8,160}$/.test(value)) {
    fail(400, 'IDEMPOTENCY_KEY_INVALID', 'Bad Request', 'Idempotency-Key must be 8 to 160 safe characters.');
  }
}

function productionIsComplete(
  items: OrderItemRow[],
  jobs: Awaited<ReturnType<CommerceStore['listProductionJobs']>>,
  reservations: Awaited<ReturnType<CommerceStore['listReservations']>>,
): boolean {
  if (items.length === 0 || jobs.length !== items.length || reservations.length !== items.length) return false;
  const itemsById = new Map(items.map((item) => [item.id, item]));
  const jobItemIds = new Set<string>();
  for (const job of jobs) {
    const item = itemsById.get(job.orderItemId);
    if (!item || jobItemIds.has(job.orderItemId) || job.quantity !== item.quantity || job.status !== 'COMPLETED' || !job.approvedBy || !job.approvedAt) {
      return false;
    }
    jobItemIds.add(job.orderItemId);
  }
  const reservationItemIds = new Set<string>();
  for (const reservation of reservations) {
    const item = itemsById.get(reservation.orderItemId);
    if (!item || reservationItemIds.has(reservation.orderItemId) || reservation.quantity !== item.quantity || reservation.status !== 'CONSUMED') {
      return false;
    }
    reservationItemIds.add(reservation.orderItemId);
  }
  return jobItemIds.size === items.length && reservationItemIds.size === items.length;
}

export class ShipmentService {
  constructor(
    private readonly store: CommerceStore,
    private readonly provider: ShipmentProvider,
    private readonly enabled: boolean,
  ) {}

  async createForOrder(orderId: string, actorUserId: string, idempotencyKey: string, requestId: string) {
    this.requireEnabled();
    validIdempotencyKey(idempotencyKey);
    const scope = `admin-shipment:${orderId}:${actorUserId}`;
    const requestHash = hash({ orderId, actorUserId });

    return this.store.transaction(async ({ commerce }) => {
      const order = await commerce.getOrder(orderId, true);
      if (!order) fail(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');

      const previous = await commerce.findIdempotencyRecord(scope, idempotencyKey, true);
      if (previous) return this.replayCreate(commerce, previous, requestHash);
      await commerce.createIdempotencyRecord({
        scope,
        key: idempotencyKey,
        requestHash,
        status: 'PROCESSING',
        responseStatus: null,
        responseBody: null,
        expiresAt: IDEMPOTENCY_EXPIRY,
      });

      if (order.status === 'CANCELLED') fail(409, 'ORDER_CANCELLED', 'Conflict', 'A shipment cannot be created for a cancelled order.');
      if (order.status !== 'CONFIRMED') fail(409, 'ORDER_NOT_READY_FOR_FULFILLMENT', 'Conflict', 'Confirm the order before starting fulfillment.');

      const existing = await commerce.getShipmentByOrderId(order.id, true);
      if (existing) fail(409, 'SHIPMENT_ALREADY_EXISTS', 'Conflict', 'This order already has a shipment.');

      const [items, jobs, reservations] = await Promise.all([
        commerce.listOrderItems([order.id]),
        commerce.listProductionJobs(order.id, true),
        commerce.listReservations(order.id, true),
      ]);
      if (jobs.length === 0) {
        fail(409, 'PRODUCTION_WORKFLOW_UNAVAILABLE', 'Conflict', 'Shipment creation requires approved, completed production records, and none exist for this order.');
      }
      if (!productionIsComplete(items, jobs, reservations)) {
        fail(409, 'PRODUCTION_NOT_COMPLETE', 'Conflict', 'Shipment creation requires completed, approved production jobs and consumed reservations for every order item.');
      }

      const label = await this.provider.createShipment({ orderId: order.id, idempotencyKey });
      const shipment = await commerce.createShipment({
        orderId: order.id,
        provider: label.provider,
        trackingNumber: label.trackingNumber,
        status: 'CREATED',
      });
      const eventAt = new Date();
      const creationEventId = `created:${shipment.id}`;
      const creationEventHash = hash({ shipmentId: shipment.id, eventId: creationEventId, status: 'CREATED', eventAt: eventAt.toISOString() });
      await commerce.createShipmentEvent({
        shipmentId: shipment.id,
        provider: MOCK_SHIPMENT_PROVIDER,
        providerEventId: creationEventId,
        status: 'CREATED',
        occurredAt: eventAt,
        description: 'Mock shipment created.',
        location: 'MOCK: Shipment origin',
        previousStatus: 'CREATED',
        newStatus: 'CREATED',
        processingResult: 'APPLIED',
        resultCode: null,
        actorUserId,
        source: 'ADMIN_MOCK',
        payloadHash: creationEventHash,
      });
      await commerce.createAuditLog({
        actorUserId,
        action: 'shipment.mock_created',
        resourceType: 'shipment',
        resourceId: shipment.id,
        requestId,
        details: { orderId: order.id, trackingNumber: shipment.trackingNumber, provider: shipment.provider },
      });
      await commerce.completeIdempotencyRecord(scope, idempotencyKey, 201, { shipmentId: shipment.id });
      return shipmentView(shipment);
    });
  }

  async getAdminByOrder(orderId: string) {
    this.requireEnabled();
    const order = await this.store.getOrder(orderId);
    if (!order) fail(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');
    const shipment = await this.store.getShipmentByOrderId(order.id);
    return { data: shipment ? shipmentView(shipment) : null };
  }

  async getCustomerByOrder(orderId: string, guestTokenHash: string) {
    this.requireEnabled();
    const order = await this.store.getOrderForGuest(orderId, guestTokenHash);
    if (!order) fail(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');
    const shipment = await this.store.getShipmentByOrderId(order.id);
    return { data: shipment ? shipmentView(shipment) : null };
  }

  async listCustomerTracking(orderId: string, guestTokenHash: string) {
    this.requireEnabled();
    const order = await this.store.getOrderForGuest(orderId, guestTokenHash);
    if (!order) fail(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');
    const shipment = await this.store.getShipmentByOrderId(order.id);
    if (!shipment) return { data: [] };
    return { data: (await this.store.listShipmentEvents(shipment.id, true)).map(eventView) };
  }

  async listAdminEvents(shipmentId: string) {
    this.requireEnabled();
    const shipment = await this.store.getShipment(shipmentId);
    if (!shipment) fail(404, 'SHIPMENT_NOT_FOUND', 'Not Found', 'The shipment was not found.');
    return { data: (await this.store.listShipmentEvents(shipment.id)).map(eventView) };
  }

  async handleMockEvent(shipmentId: string, input: MockShipmentEventInput, actorUserId: string, requestId: string) {
    this.requireEnabled();
    const event = this.provider.normalizeEvent(input);
    const payloadHash = hash({ ...event, occurredAt: event.occurredAt.toISOString() });

    try {
      return await this.store.transaction(async ({ commerce }) => {
      const shipment = await commerce.getShipment(shipmentId, true);
      if (!shipment) fail(404, 'SHIPMENT_NOT_FOUND', 'Not Found', 'The shipment was not found.');
      const order = await commerce.getOrder(shipment.orderId, true);
      if (!order) fail(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');

      if (shipment.provider !== MOCK_SHIPMENT_PROVIDER) {
        fail(409, 'SHIPMENT_PROVIDER_MISMATCH', 'Conflict', 'Mock events can only be applied to Mock Shipment records.');
      }
      const previousEvent = await commerce.getShipmentEvent(event.provider, event.providerEventId);
      if (previousEvent) {
        if (previousEvent.shipmentId !== shipment.id || previousEvent.payloadHash !== payloadHash) {
          fail(409, 'SHIPMENT_EVENT_ID_REUSED', 'Conflict', 'This provider event ID was already used for different event data.');
        }
        return eventView(previousEvent);
      }

      const previousStatus = shipment.status as ShipmentStatus;
      let processingResult: 'APPLIED' | 'REJECTED' = 'REJECTED';
      let newStatus: string | null = null;
      let resultCode: string | null = null;
      const appliedEvents = (await commerce.listShipmentEvents(shipment.id, true))
        .sort((left, right) => left.occurredAt.getTime() - right.occurredAt.getTime());
      const lastAppliedEvent = appliedEvents[appliedEvents.length - 1];

      if (order.status === 'CANCELLED') {
        resultCode = 'ORDER_CANCELLED';
      } else if (event.occurredAt < shipment.createdAt || (lastAppliedEvent && event.occurredAt < lastAppliedEvent.occurredAt)) {
        resultCode = 'SHIPMENT_EVENT_OUT_OF_ORDER';
      } else if (!NEXT_SHIPMENT_STATUSES[previousStatus]?.includes(event.status)) {
        resultCode = previousStatus === 'DELIVERED' ? 'SHIPMENT_ALREADY_DELIVERED' : 'INVALID_SHIPMENT_TRANSITION';
      } else if (event.status === 'PICKED_UP') {
        const [items, jobs, reservations] = await Promise.all([
          commerce.listOrderItems([order.id]),
          commerce.listProductionJobs(order.id, true),
          commerce.listReservations(order.id, true),
        ]);
        if (order.status !== 'CONFIRMED' || !productionIsComplete(items, jobs, reservations)) {
          resultCode = 'PRODUCTION_FULFILLMENT_GATE_NOT_MET';
        } else {
          const now = new Date();
          const updatedShipment = await commerce.updateShipment(shipment.id, {
            status: event.status,
            failureReason: null,
            pickedUpAt: event.occurredAt,
            deliveredAt: null,
          });
          const updatedOrder = await commerce.transitionOrder(order.id, { status: 'SHIPPED', shippedAt: now });
          if (!updatedShipment || !updatedOrder) fail(409, 'SHIPMENT_TRANSITION_CONFLICT', 'Conflict', 'The shipment or order changed while applying the event.');
          await commerce.createAuditLog({
            actorUserId,
            action: 'order.shipped',
            resourceType: 'order',
            resourceId: order.id,
            requestId,
            details: { shipmentId: shipment.id, trackingNumber: shipment.trackingNumber, source: 'MOCK_SHIPMENT' },
          });
          newStatus = event.status;
          processingResult = 'APPLIED';
        }
      } else if (event.status === 'DELIVERED' && order.status !== 'SHIPPED') {
        resultCode = 'ORDER_NOT_SHIPPED';
      } else {
        const updatedShipment = await commerce.updateShipment(shipment.id, {
          status: event.status,
          failureReason: event.status === 'DELIVERY_FAILED' ? 'MOCK_DELIVERY_FAILED' : null,
          pickedUpAt: shipment.pickedUpAt,
          deliveredAt: event.status === 'DELIVERED' ? event.occurredAt : null,
        });
        if (!updatedShipment) fail(404, 'SHIPMENT_NOT_FOUND', 'Not Found', 'The shipment was not found.');
        if (event.status === 'DELIVERED') {
          const updatedOrder = await commerce.transitionOrder(order.id, { status: 'COMPLETED', completedAt: event.occurredAt });
          if (!updatedOrder) fail(409, 'SHIPMENT_TRANSITION_CONFLICT', 'Conflict', 'The order changed while applying the delivery event.');
          await commerce.createAuditLog({
            actorUserId,
            action: 'order.completed',
            resourceType: 'order',
            resourceId: order.id,
            requestId,
            details: { shipmentId: shipment.id, trackingNumber: shipment.trackingNumber, source: 'MOCK_SHIPMENT' },
          });
        }
        newStatus = event.status;
        processingResult = 'APPLIED';
      }

      const savedEvent = await commerce.createShipmentEvent({
        shipmentId: shipment.id,
        provider: MOCK_SHIPMENT_PROVIDER,
        providerEventId: event.providerEventId,
        status: event.status,
        occurredAt: event.occurredAt,
        description: event.description,
        location: event.location,
        previousStatus,
        newStatus,
        processingResult,
        resultCode,
        actorUserId,
        source: 'ADMIN_MOCK',
        payloadHash,
      });
      await commerce.createAuditLog({
        actorUserId,
        action: processingResult === 'APPLIED' ? 'shipment.mock_event_applied' : 'shipment.mock_event_rejected',
        resourceType: 'shipment',
        resourceId: shipment.id,
        requestId,
        details: {
          eventId: event.providerEventId,
          requestedStatus: event.status,
          previousStatus,
          newStatus,
          processingResult,
          resultCode,
        },
      });
        return eventView(savedEvent);
      });
    } catch (error) {
      if (uniqueViolation(error)) {
        const existing = await this.store.getShipmentEvent(event.provider, event.providerEventId);
        if (existing) {
          if (existing.shipmentId === shipmentId && existing.payloadHash === payloadHash) return eventView(existing);
          fail(409, 'SHIPMENT_EVENT_ID_REUSED', 'Conflict', 'This provider event ID was already used for different event data.');
        }
      }
      throw error;
    }
  }

  private async replayCreate(
    commerce: CommerceStore,
    previous: NonNullable<Awaited<ReturnType<CommerceStore['findIdempotencyRecord']>>>,
    requestHash: string,
  ) {
    if (previous.requestHash !== requestHash) fail(409, 'IDEMPOTENCY_KEY_REUSED', 'Conflict', 'Idempotency-Key was already used for a different shipment command.');
    if (previous.status !== 'COMPLETED') fail(409, 'IDEMPOTENCY_IN_PROGRESS', 'Conflict', 'Shipment creation is still being processed. Retry with the same key shortly.');
    const body = previous.responseBody as JsonObject | null;
    const shipmentId = body?.shipmentId;
    if (typeof shipmentId !== 'string') throw new Error('Completed shipment idempotency record has no shipment reference.');
    const shipment = await commerce.getShipment(shipmentId);
    if (!shipment) fail(404, 'SHIPMENT_NOT_FOUND', 'Not Found', 'The shipment was not found.');
    return shipmentView(shipment);
  }

  private requireEnabled(): void {
    if (!this.enabled) fail(503, 'MOCK_SHIPMENT_DISABLED', 'Service Unavailable', 'Mock Shipment is disabled for this deployment.');
  }
}
