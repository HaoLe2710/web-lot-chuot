import { randomBytes } from 'node:crypto';
import type {
  MockPaymentEventInput,
  NormalizedPaymentEvent,
  PaymentProvider,
  PaymentTransaction,
} from './payment-provider.js';
import { MOCK_PAYMENT_PROVIDER } from './payment-provider.js';

export class MockPaymentProvider implements PaymentProvider {
  async createTransaction(): Promise<PaymentTransaction> {
    return {
      provider: MOCK_PAYMENT_PROVIDER,
      providerReference: `mockpay_${randomBytes(16).toString('hex')}`,
    };
  }

  normalizeEvent(input: MockPaymentEventInput): NormalizedPaymentEvent {
    const occurredAt = new Date(input.occurredAt);
    if (!Number.isFinite(occurredAt.getTime())) throw new RangeError('Payment event time is invalid.');
    return {
      provider: MOCK_PAYMENT_PROVIDER,
      providerEventId: input.eventId,
      transactionReference: input.transactionReference,
      type: input.type,
      occurredAt,
      amountMinorUnits: input.amountMinorUnits,
      currency: input.currency,
      failureReason: input.failureReason ?? null,
    };
  }
}
