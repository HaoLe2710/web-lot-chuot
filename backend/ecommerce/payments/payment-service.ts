import { createHash } from 'node:crypto';
import type {
  CommerceStore,
  PaymentEventRow,
  PaymentSummaryRow,
} from '../../core/repositories/commerce-store.js';
import { DomainError } from '../../core/shared/domain-error.js';
import type { MockPaymentEventInput, PaymentProvider } from './payment-provider.js';
import { MOCK_PAYMENT_PROVIDER } from './payment-provider.js';

const MOCK_PAYMENT_METHOD = 'MOCK_PAYMENT';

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

function summary(payment: PaymentSummaryRow) {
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

function eventView(event: PaymentEventRow) {
  return {
    id: event.id,
    paymentId: event.paymentId,
    provider: event.provider,
    eventId: event.providerEventId,
    eventType: event.eventType,
    occurredAt: event.eventAt.toISOString(),
    previousStatus: event.previousStatus,
    newStatus: event.newStatus,
    processingResult: event.processingResult,
    resultCode: event.resultCode,
    source: event.source,
    amountMinorUnits: event.amountMinorUnits,
    currency: event.currency.trim(),
    transactionReference: event.transactionReference,
    failureReason: event.failureReason,
    createdAt: event.createdAt.toISOString(),
  };
}

export class PaymentService {
  constructor(
    private readonly store: CommerceStore,
    private readonly provider: PaymentProvider,
    private readonly enabled: boolean,
  ) {}

  async listCustomerPayments(orderId: string, guestTokenHash: string) {
    const order = await this.store.getOrderForGuest(orderId, guestTokenHash);
    if (!order) fail(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');
    return { data: (await this.store.listPayments([order.id])).map(summary) };
  }

  async listAdminPayments(orderId: string) {
    const order = await this.store.getOrder(orderId);
    if (!order) fail(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');
    return { data: (await this.store.listPayments([order.id])).map(summary) };
  }

  async listAdminEvents(paymentId: string) {
    this.requireEnabled();
    const payment = await this.store.getPayment(paymentId);
    if (!payment) fail(404, 'PAYMENT_NOT_FOUND', 'Not Found', 'The payment was not found.');
    return { data: (await this.store.listPaymentEvents(payment.id)).map(eventView) };
  }

  async handleMockEvent(paymentId: string, input: MockPaymentEventInput, actorUserId: string, requestId: string) {
    this.requireEnabled();
    const event = this.provider.normalizeEvent(input);
    const payloadHash = hash({ ...event, occurredAt: event.occurredAt.toISOString() });

    try {
      const savedEvent = await this.store.transaction(async ({ commerce }) => {
        const payment = await commerce.getPayment(paymentId, true);
        if (!payment) fail(404, 'PAYMENT_NOT_FOUND', 'Not Found', 'The payment was not found.');
        const order = await commerce.getOrder(payment.orderId, true);
        if (!order) fail(404, 'ORDER_NOT_FOUND', 'Not Found', 'The order was not found.');

        if (payment.provider !== MOCK_PAYMENT_PROVIDER || payment.method !== MOCK_PAYMENT_METHOD) {
          fail(409, 'PAYMENT_PROVIDER_MISMATCH', 'Conflict', 'Mock events can only be applied to Mock Payment transactions.');
        }

        const previousEvent = await commerce.getPaymentEvent(event.provider, event.providerEventId);
        if (previousEvent) {
          if (previousEvent.paymentId !== payment.id || previousEvent.payloadHash !== payloadHash) {
            fail(409, 'PAYMENT_EVENT_ID_REUSED', 'Conflict', 'This provider event ID was already used for different event data.');
          }
          return previousEvent;
        }

        const previousStatus = payment.status;
        let newStatus: string | null = null;
        let processingResult: 'APPLIED' | 'REJECTED' = 'REJECTED';
        let resultCode: string | null = null;

        if (payment.providerReference !== event.transactionReference) {
          resultCode = 'TRANSACTION_REFERENCE_MISMATCH';
        } else if (payment.currency.trim() !== event.currency) {
          resultCode = 'PAYMENT_CURRENCY_MISMATCH';
        } else if (payment.amountMinorUnits !== event.amountMinorUnits) {
          resultCode = 'PAYMENT_AMOUNT_MISMATCH';
        } else if (order.status === 'CANCELLED') {
          resultCode = 'ORDER_CANCELLED';
        } else if (event.occurredAt < payment.createdAt || (payment.expiresAt && event.occurredAt < payment.expiresAt)) {
          resultCode = 'PAYMENT_EVENT_OUT_OF_ORDER';
        } else if (previousStatus !== 'PENDING') {
          resultCode = previousStatus === 'SUCCEEDED' ? 'PAYMENT_ALREADY_SUCCEEDED' : 'PAYMENT_EVENT_OUT_OF_ORDER';
        } else if (event.type === 'FAILED' && !event.failureReason) {
          resultCode = 'PAYMENT_FAILURE_REASON_REQUIRED';
        } else if (event.type !== 'FAILED' && event.failureReason) {
          resultCode = 'PAYMENT_EVENT_PAYLOAD_INVALID';
        } else if (event.type === 'SUCCEEDED' && (await commerce.listPayments([order.id])).some(
          (candidate) => candidate.id !== payment.id && candidate.status === 'SUCCEEDED',
        )) {
          resultCode = 'ORDER_PAYMENT_ALREADY_SUCCEEDED';
        } else {
          newStatus = event.type;
          processingResult = 'APPLIED';
          const updated = await commerce.updatePayment(payment.id, {
            status: event.type,
            paidAt: event.type === 'SUCCEEDED' ? event.occurredAt : null,
            failureReason: event.type === 'FAILED' ? event.failureReason : null,
          });
          if (!updated) fail(404, 'PAYMENT_NOT_FOUND', 'Not Found', 'The payment was not found.');
        }

        const savedEvent = await commerce.createPaymentEvent({
          paymentId: payment.id,
          provider: MOCK_PAYMENT_PROVIDER,
          providerEventId: event.providerEventId,
          eventType: event.type,
          eventAt: event.occurredAt,
          previousStatus,
          newStatus,
          processingResult,
          resultCode,
          actorUserId,
          source: 'ADMIN_MOCK',
          amountMinorUnits: event.amountMinorUnits,
          currency: event.currency,
          transactionReference: event.transactionReference,
          failureReason: event.failureReason,
          payloadHash,
        });
        await commerce.createAuditLog({
          actorUserId,
          action: processingResult === 'APPLIED' ? 'payment.mock_event_applied' : 'payment.mock_event_rejected',
          resourceType: 'payment',
          resourceId: payment.id,
          requestId,
          details: {
            eventId: event.providerEventId,
            eventType: event.type,
            previousStatus,
            newStatus,
            processingResult,
            resultCode,
          },
        });
        return savedEvent;
      });
      return eventView(savedEvent);
    } catch (error) {
      if (uniqueViolation(error)) {
        const existing = await this.store.getPaymentEvent(event.provider, event.providerEventId);
        if (existing) {
          if (existing.paymentId === paymentId && existing.payloadHash === payloadHash) return eventView(existing);
          fail(409, 'PAYMENT_EVENT_ID_REUSED', 'Conflict', 'This provider event ID was already used for different event data.');
        }
      }
      throw error;
    }
  }

  private requireEnabled(): void {
    if (!this.enabled) fail(503, 'MOCK_PAYMENT_DISABLED', 'Service Unavailable', 'Mock Payment is disabled for this deployment.');
  }
}
