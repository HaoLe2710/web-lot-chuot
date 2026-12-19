import { describe, expect, it, vi } from 'vitest';
import type {
  CommerceStore,
  CommerceTransaction,
  OrderItemRow,
  OrderRow,
  PaymentEventRow,
  PaymentRow,
  ReservationRow,
  ShipmentEventRow,
  ShipmentRow,
} from '../core/repositories/commerce-store.js';
import type { InventoryStore } from '../core/repositories/inventory-store.js';
import { MockPaymentProvider } from '../ecommerce/payments/mock-payment-provider.js';
import { PaymentService } from '../ecommerce/payments/payment-service.js';
import type { MockPaymentEventInput } from '../ecommerce/payments/payment-provider.js';
import { MockShipmentProvider } from '../ecommerce/shipments/mock-shipment-provider.js';
import { ShipmentService } from '../ecommerce/shipments/shipment-service.js';
import type { MockShipmentEventInput } from '../ecommerce/shipments/shipment-provider.js';

const createdAt = new Date('2026-12-01T08:00:00.000Z');

function paymentRow(overrides: Partial<PaymentRow> = {}): PaymentRow {
  return {
    id: 'pay_test', orderId: 'ord_test', method: 'MOCK_PAYMENT', provider: 'mock-payment', status: 'PENDING',
    amount: '5251.00', currency: 'VND', providerReference: 'mockpay_test_reference', idempotencyKey: 'checkout-key-1',
    amountMinorUnits: '5251', failureReason: null, confirmedBy: null, paidAt: null, expiresAt: null,
    createdAt, updatedAt: createdAt, ...overrides,
  } as PaymentRow;
}

function orderRow(overrides: Partial<OrderRow> = {}): OrderRow {
  return {
    id: 'ord_test', orderNumber: 'ORD-TEST', userId: null, guestAccessTokenHash: 'a'.repeat(64), status: 'PENDING',
    contactInfo: {}, shippingAddress: {}, currency: 'VND', subtotalAmount: '5251.00', discountAmount: '0.00',
    shippingFee: '0.00', taxAmount: '0.00', totalAmount: '5251.00', paymentDueAt: null, confirmedAt: null,
    shippedAt: null, completedAt: null, cancelledAt: null, cancellationReason: null, createdAt, updatedAt: createdAt,
    ...overrides,
  } as OrderRow;
}

function makePaymentHarness(options: { payment?: PaymentRow; order?: OrderRow; enabled?: boolean; failAudit?: boolean } = {}) {
  let payment = options.payment ?? paymentRow();
  const order = options.order ?? orderRow();
  const events = new Map<string, PaymentEventRow>();
  const eventKey = (provider: string, eventId: string) => `${provider}:${eventId}`;
  let nextEventId = 1;
  let transactionTail = Promise.resolve();
  const commerceReference: { current: CommerceStore } = { current: {} as CommerceStore };
  const commerce = {
    transaction: vi.fn(async <T>(work: (transaction: CommerceTransaction) => Promise<T>) => {
      const previous = transactionTail;
      let release = () => {};
      const gate = new Promise<void>((resolve) => { release = resolve; });
      transactionTail = previous.then(() => gate);
      await previous;
      const paymentBefore = payment;
      const eventsBefore = new Map(events);
      const nextEventIdBefore = nextEventId;
      try {
        return await work({ commerce: commerceReference.current, inventory: {} as InventoryStore });
      } catch (error) {
        payment = paymentBefore;
        events.clear();
        for (const [key, value] of eventsBefore) events.set(key, value);
        nextEventId = nextEventIdBefore;
        throw error;
      } finally {
        release();
      }
    }),
    getPayment: vi.fn(async () => payment),
    getOrder: vi.fn(async () => order),
    getOrderForGuest: vi.fn(async (orderId: string, tokenHash: string) => orderId === order.id && tokenHash === order.guestAccessTokenHash ? order : null),
    listPayments: vi.fn(async (orderIds: string[]) => orderIds.includes(order.id) ? [{
      id: payment.id, orderId: payment.orderId, method: payment.method, provider: payment.provider, status: payment.status,
      amount: payment.amount, currency: payment.currency, providerReference: payment.providerReference, confirmedBy: null,
      paidAt: payment.paidAt, expiresAt: payment.expiresAt, createdAt: payment.createdAt, updatedAt: payment.updatedAt,
    }] : []),
    getPaymentEvent: vi.fn(async (provider: string, eventId: string) => events.get(eventKey(provider, eventId)) ?? null),
    updatePayment: vi.fn(async (_id: string, input: Pick<PaymentRow, 'status' | 'paidAt' | 'failureReason'>) => {
      payment = { ...payment, ...input, updatedAt: new Date() };
      return payment;
    }),
    createPaymentEvent: vi.fn(async (input: Omit<PaymentEventRow, 'id' | 'createdAt'>) => {
      const row = { ...input, id: `pev_test${nextEventId++}`, createdAt: new Date() } as PaymentEventRow;
      events.set(eventKey(input.provider, input.providerEventId), row);
      return row;
    }),
    createAuditLog: vi.fn(async () => {
      if (options.failAudit) throw new Error('mock audit write failed');
      return {};
    }),
  } as unknown as CommerceStore;
  commerceReference.current = commerce;
  return {
    service: new PaymentService(commerce, new MockPaymentProvider(), options.enabled ?? true),
    commerce,
    events,
    get payment() { return payment; },
  };
}

function paymentEvent(overrides: Partial<MockPaymentEventInput> = {}): MockPaymentEventInput {
  return {
    eventId: 'event-0001', transactionReference: 'mockpay_test_reference', type: 'SUCCEEDED',
    occurredAt: '2026-12-01T08:01:00.000Z', amountMinorUnits: '5251', currency: 'VND', ...overrides,
  };
}

function orderItem(): OrderItemRow {
  return { id: 'oit_test', orderId: 'ord_test', variantId: 'var_test', quantity: 2 } as OrderItemRow;
}

function consumedReservation(): ReservationRow {
  return { id: 'res_test', orderItemId: 'oit_test', inventoryItemId: 'inv_test', quantity: 2, status: 'CONSUMED' } as ReservationRow;
}

function makeShipmentHarness(options: { productionReady?: boolean; order?: OrderRow; enabled?: boolean; failAudit?: boolean } = {}) {
  let order = options.order ?? orderRow({ status: 'CONFIRMED' });
  let shipment: ShipmentRow | null = null;
  const items = [orderItem()];
  const jobs = options.productionReady === false ? [] : [{
    id: 'pjob_test', orderItemId: 'oit_test', quantity: 2, status: 'COMPLETED', approvedBy: 'usr_admin', approvedAt: createdAt,
  }];
  const reservations = options.productionReady === false ? [] : [consumedReservation()];
  const idempotency = new Map<string, Record<string, unknown>>();
  const events = new Map<string, ShipmentEventRow>();
  const audits: Array<Record<string, unknown>> = [];
  const eventKey = (provider: string, eventId: string) => `${provider}:${eventId}`;
  let nextEventId = 1;
  const commerceReference: { current: CommerceStore } = { current: {} as CommerceStore };
  const commerce = {
    transaction: vi.fn(async <T>(work: (transaction: CommerceTransaction) => Promise<T>) => {
      const orderBefore = order;
      const shipmentBefore = shipment;
      const eventsBefore = new Map(events);
      const idempotencyBefore = new Map([...idempotency].map(([key, value]) => [key, { ...value }]));
      const auditsBefore = audits.length;
      const nextEventIdBefore = nextEventId;
      try {
        return await work({ commerce: commerceReference.current, inventory: {} as InventoryStore });
      } catch (error) {
        order = orderBefore;
        shipment = shipmentBefore;
        events.clear();
        for (const [key, value] of eventsBefore) events.set(key, value);
        idempotency.clear();
        for (const [key, value] of idempotencyBefore) idempotency.set(key, value);
        audits.splice(auditsBefore);
        nextEventId = nextEventIdBefore;
        throw error;
      }
    }),
    findIdempotencyRecord: vi.fn(async (scope: string, key: string) => (idempotency.get(`${scope}:${key}`) ?? null) as never),
    createIdempotencyRecord: vi.fn(async (input: { scope: string; key: string; requestHash: string; status: string; responseStatus: number | null; responseBody: unknown; expiresAt: Date }) => {
      const row = { ...input, id: `idm_test${idempotency.size + 1}`, updatedAt: new Date(), createdAt: new Date() };
      idempotency.set(`${input.scope}:${input.key}`, row);
      return row as never;
    }),
    completeIdempotencyRecord: vi.fn(async (scope: string, key: string, responseStatus: number, responseBody: Record<string, unknown>) => {
      const row = idempotency.get(`${scope}:${key}`);
      if (row) Object.assign(row, { status: 'COMPLETED', responseStatus, responseBody });
    }),
    getOrder: vi.fn(async () => order),
    getOrderForGuest: vi.fn(async () => null),
    getShipmentByOrderId: vi.fn(async () => shipment),
    getShipment: vi.fn(async (shipmentId: string) => shipment?.id === shipmentId ? shipment : null),
    listOrderItems: vi.fn(async () => items),
    listProductionJobs: vi.fn(async () => jobs),
    listReservations: vi.fn(async () => reservations),
    createShipment: vi.fn(async (input: { orderId: string; provider: string; trackingNumber: string; status: string }) => {
      shipment = {
        id: 'shp_test', ...input, failureReason: null, pickedUpAt: null, deliveredAt: null,
        createdAt: new Date(), updatedAt: new Date(),
      } as ShipmentRow;
      return shipment;
    }),
    updateShipment: vi.fn(async (id: string, input: Pick<ShipmentRow, 'status' | 'failureReason' | 'pickedUpAt' | 'deliveredAt'>) => {
      if (!shipment || shipment.id !== id) return null;
      shipment = { ...shipment, ...input, updatedAt: new Date() };
      return shipment;
    }),
    createShipmentEvent: vi.fn(async (input: Omit<ShipmentEventRow, 'id' | 'createdAt'>) => {
      const row = { ...input, id: `sev_test${nextEventId++}`, createdAt: new Date() } as ShipmentEventRow;
      events.set(eventKey(input.provider, input.providerEventId), row);
      return row;
    }),
    getShipmentEvent: vi.fn(async (provider: string, eventId: string) => events.get(eventKey(provider, eventId)) ?? null),
    listShipmentEvents: vi.fn(async (shipmentId: string, appliedOnly = false) => [...events.values()]
      .filter((event) => event.shipmentId === shipmentId && (!appliedOnly || event.processingResult === 'APPLIED'))),
    transitionOrder: vi.fn(async (_id: string, input: Partial<OrderRow>) => {
      order = { ...order, ...input, updatedAt: new Date() };
      return order;
    }),
    createAuditLog: vi.fn(async (input: Record<string, unknown>) => {
      if (options.failAudit) throw new Error('mock audit write failed');
      audits.push(input);
      return {};
    }),
  } as unknown as CommerceStore;
  commerceReference.current = commerce;
  return {
    service: new ShipmentService(commerce, new MockShipmentProvider(), options.enabled ?? true),
    commerce,
    events,
    audits,
    idempotency,
    get order() { return order; },
    get shipment() { return shipment; },
  };
}

function shipmentEvent(status: MockShipmentEventInput['status'], index: number, occurredAt: Date): MockShipmentEventInput {
  return { eventId: `shipment-event-${index}`, status, occurredAt: occurredAt.toISOString(), location: 'MOCK: Test depot' };
}

describe('Mock Payment event processing', () => {
  it('applies success once and treats an exact duplicate as an idempotent replay', async () => {
    const harness = makePaymentHarness();
    const first = await harness.service.handleMockEvent('pay_test', paymentEvent(), 'usr_admin', 'req_1');
    const replay = await harness.service.handleMockEvent('pay_test', paymentEvent(), 'usr_admin', 'req_2');

    expect(first).toMatchObject({ processingResult: 'APPLIED', previousStatus: 'PENDING', newStatus: 'SUCCEEDED' });
    expect(replay.id).toBe(first.id);
    expect(harness.payment.status).toBe('SUCCEEDED');
    expect(harness.commerce.createPaymentEvent).toHaveBeenCalledOnce();
    expect(harness.commerce.updatePayment).toHaveBeenCalledOnce();
  });

  it('serializes concurrent duplicate successes and rolls back the payment if audit persistence fails', async () => {
    const concurrent = makePaymentHarness();
    const [first, second] = await Promise.all([
      concurrent.service.handleMockEvent('pay_test', paymentEvent(), 'usr_admin', 'req_concurrent_1'),
      concurrent.service.handleMockEvent('pay_test', paymentEvent(), 'usr_admin', 'req_concurrent_2'),
    ]);
    expect(first.id).toBe(second.id);
    expect(concurrent.commerce.createPaymentEvent).toHaveBeenCalledOnce();
    expect(concurrent.commerce.updatePayment).toHaveBeenCalledOnce();

    const rollback = makePaymentHarness({ failAudit: true });
    await expect(rollback.service.handleMockEvent('pay_test', paymentEvent(), 'usr_admin', 'req_rollback'))
      .rejects.toThrow('mock audit write failed');
    expect(rollback.payment.status).toBe('PENDING');
    expect(rollback.events.size).toBe(0);
  });

  it('records failed and expired outcomes without changing order or reservation state', async () => {
    const failed = makePaymentHarness();
    const failure = await failed.service.handleMockEvent('pay_test', paymentEvent({
      eventId: 'event-failed-1', type: 'FAILED', failureReason: 'MOCK_DECLINED',
    }), 'usr_admin', 'req_2');
    expect(failure).toMatchObject({ processingResult: 'APPLIED', newStatus: 'FAILED' });
    expect(failed.payment.failureReason).toBe('MOCK_DECLINED');

    const expired = makePaymentHarness();
    const expiry = await expired.service.handleMockEvent('pay_test', paymentEvent({
      eventId: 'event-expired-1', type: 'EXPIRED',
    }), 'usr_admin', 'req_3');
    expect(expiry).toMatchObject({ processingResult: 'APPLIED', newStatus: 'EXPIRED' });
    expect(expired.payment.status).toBe('EXPIRED');
    expect(expired.commerce.createAuditLog).toHaveBeenCalledOnce();
  });

  it.each([
    ['amount', { amountMinorUnits: '5252' }, 'PAYMENT_AMOUNT_MISMATCH'],
    ['currency', { currency: 'USD' }, 'PAYMENT_CURRENCY_MISMATCH'],
    ['transaction reference', { transactionReference: 'mockpay_other_reference' }, 'TRANSACTION_REFERENCE_MISMATCH'],
    ['event time', { occurredAt: '2026-12-01T07:59:00.000Z' }, 'PAYMENT_EVENT_OUT_OF_ORDER'],
  ] as const)('rejects a mismatched %s while preserving the pending payment', async (_label, overrides, code) => {
    const harness = makePaymentHarness();
    const result = await harness.service.handleMockEvent(
      'pay_test', paymentEvent({ eventId: `event-${code.toLowerCase().replaceAll('_', '-')}`, ...overrides }), 'usr_admin', 'req_4',
    );
    expect(result).toMatchObject({ processingResult: 'REJECTED', resultCode: code, newStatus: null });
    expect(harness.payment.status).toBe('PENDING');
    expect(harness.commerce.updatePayment).not.toHaveBeenCalled();
  });

  it('rejects an event ID reused with different data and blocks events when disabled', async () => {
    const harness = makePaymentHarness();
    await harness.service.handleMockEvent('pay_test', paymentEvent(), 'usr_admin', 'req_5');
    await expect(harness.service.handleMockEvent('pay_test', paymentEvent({ type: 'FAILED', failureReason: 'MOCK_DECLINED' }), 'usr_admin', 'req_6'))
      .rejects.toMatchObject({ code: 'PAYMENT_EVENT_ID_REUSED' });

    const disabled = makePaymentHarness({ enabled: false });
    await expect(disabled.service.handleMockEvent('pay_test', paymentEvent(), 'usr_admin', 'req_7'))
      .rejects.toMatchObject({ code: 'MOCK_PAYMENT_DISABLED' });
    expect(disabled.commerce.transaction).not.toHaveBeenCalled();
  });

  it('rejects payment events for cancelled orders and hides unowned guest payments', async () => {
    const cancelled = makePaymentHarness({ order: orderRow({ status: 'CANCELLED' }) });
    const result = await cancelled.service.handleMockEvent('pay_test', paymentEvent(), 'usr_admin', 'req_8');
    expect(result).toMatchObject({ processingResult: 'REJECTED', resultCode: 'ORDER_CANCELLED' });
    await expect(cancelled.service.listCustomerPayments('ord_other', 'b'.repeat(64)))
      .rejects.toMatchObject({ code: 'ORDER_NOT_FOUND' });
  });
});

describe('Mock Shipment fulfillment and tracking', () => {
  it('requires approved completed production and consumed reservations before creating a shipment', async () => {
    const blocked = makeShipmentHarness({ productionReady: false });
    await expect(blocked.service.createForOrder('ord_test', 'usr_admin', 'shipment-key-001', 'req_1'))
      .rejects.toMatchObject({ code: 'PRODUCTION_WORKFLOW_UNAVAILABLE' });
    expect(blocked.commerce.createShipment).not.toHaveBeenCalled();
  });

  it('creates one shipment idempotently and persists the initial tracking event', async () => {
    const harness = makeShipmentHarness();
    const first = await harness.service.createForOrder('ord_test', 'usr_admin', 'shipment-key-002', 'req_2');
    const replay = await harness.service.createForOrder('ord_test', 'usr_admin', 'shipment-key-002', 'req_3');

    expect(first).toMatchObject({ status: 'CREATED', isMockData: true, provider: 'mock-shipment' });
    expect(replay.id).toBe(first.id);
    expect(harness.commerce.createShipment).toHaveBeenCalledOnce();
    expect(harness.events.size).toBe(1);
  });

  it('enforces sequential transitions, updates Order history, and completes only after shipment delivery', async () => {
    const harness = makeShipmentHarness();
    await harness.service.createForOrder('ord_test', 'usr_admin', 'shipment-key-003', 'req_4');
    const t0 = new Date((harness.shipment?.createdAt.getTime() ?? Date.now()) + 1000);
    const waiting = await harness.service.handleMockEvent('shp_test', shipmentEvent('WAITING_PICKUP', 1, t0), 'usr_admin', 'req_5');
    const replay = await harness.service.handleMockEvent('shp_test', shipmentEvent('WAITING_PICKUP', 1, t0), 'usr_admin', 'req_5_replay');
    expect(replay.id).toBe(waiting.id);
    await expect(harness.service.handleMockEvent('shp_test', shipmentEvent('IN_TRANSIT', 1, t0), 'usr_admin', 'req_5_reused'))
      .rejects.toMatchObject({ code: 'SHIPMENT_EVENT_ID_REUSED' });
    const outOfOrder = await harness.service.handleMockEvent('shp_test', shipmentEvent('PICKED_UP', 2, new Date(t0.getTime() - 1000)), 'usr_admin', 'req_5_out_of_order');
    expect(outOfOrder).toMatchObject({ processingResult: 'REJECTED', resultCode: 'SHIPMENT_EVENT_OUT_OF_ORDER' });
    const skipped = await harness.service.handleMockEvent('shp_test', shipmentEvent('DELIVERED', 3, new Date(t0.getTime() + 1000)), 'usr_admin', 'req_6');
    expect(waiting.processingResult).toBe('APPLIED');
    expect(skipped).toMatchObject({ processingResult: 'REJECTED', resultCode: 'INVALID_SHIPMENT_TRANSITION' });

    const pickup = await harness.service.handleMockEvent('shp_test', shipmentEvent('PICKED_UP', 4, new Date(t0.getTime() + 2000)), 'usr_admin', 'req_7');
    expect(pickup.processingResult).toBe('APPLIED');
    expect(harness.order.status).toBe('SHIPPED');
    await harness.service.handleMockEvent('shp_test', shipmentEvent('IN_TRANSIT', 5, new Date(t0.getTime() + 3000)), 'usr_admin', 'req_8');
    await harness.service.handleMockEvent('shp_test', shipmentEvent('OUT_FOR_DELIVERY', 6, new Date(t0.getTime() + 4000)), 'usr_admin', 'req_9');
    const delivered = await harness.service.handleMockEvent('shp_test', shipmentEvent('DELIVERED', 7, new Date(t0.getTime() + 5000)), 'usr_admin', 'req_10');
    expect(delivered).toMatchObject({ processingResult: 'APPLIED', newStatus: 'DELIVERED', isMockData: true });
    expect(harness.order.status).toBe('COMPLETED');
    expect(harness.audits.map(({ action }) => action)).toContain('order.shipped');
    expect(harness.audits.map(({ action }) => action)).toContain('order.completed');
  });

  it('keeps delivery failure terminal and rejects tracking access without guest ownership', async () => {
    const harness = makeShipmentHarness();
    await harness.service.createForOrder('ord_test', 'usr_admin', 'shipment-key-004', 'req_11');
    const firstAt = new Date((harness.shipment?.createdAt.getTime() ?? Date.now()) + 1000);
    const statuses: MockShipmentEventInput['status'][] = ['WAITING_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERY_FAILED'];
    let at = firstAt;
    let index = 10;
    for (const status of statuses) {
      const result = await harness.service.handleMockEvent('shp_test', shipmentEvent(status, index++, at), 'usr_admin', `req_${index}`);
      expect(result.processingResult).toBe('APPLIED');
      at = new Date(at.getTime() + 1000);
    }
    const retry = await harness.service.handleMockEvent('shp_test', shipmentEvent('OUT_FOR_DELIVERY', index, at), 'usr_admin', 'req_20');
    expect(retry).toMatchObject({ processingResult: 'REJECTED', resultCode: 'INVALID_SHIPMENT_TRANSITION' });
    await expect(harness.service.getCustomerByOrder('ord_test', 'b'.repeat(64)))
      .rejects.toMatchObject({ code: 'ORDER_NOT_FOUND' });
    await expect(harness.service.listCustomerTracking('ord_test', 'b'.repeat(64)))
      .rejects.toMatchObject({ code: 'ORDER_NOT_FOUND' });
  });

  it('rejects shipment events while the Mock Provider is disabled', async () => {
    const harness = makeShipmentHarness({ enabled: false });
    await expect(harness.service.handleMockEvent('shp_test', shipmentEvent('WAITING_PICKUP', 21, createdAt), 'usr_admin', 'req_21'))
      .rejects.toMatchObject({ code: 'MOCK_SHIPMENT_DISABLED' });
    expect(harness.commerce.transaction).not.toHaveBeenCalled();
  });

  it('rolls back a shipment, initial tracking event, and idempotency result when audit persistence fails', async () => {
    const harness = makeShipmentHarness({ failAudit: true });
    await expect(harness.service.createForOrder('ord_test', 'usr_admin', 'shipment-key-rollback', 'req_22'))
      .rejects.toThrow('mock audit write failed');
    expect(harness.shipment).toBeNull();
    expect(harness.events.size).toBe(0);
    expect(harness.idempotency.size).toBe(0);
  });
});
