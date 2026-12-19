export const MOCK_PAYMENT_PROVIDER = 'mock-payment' as const;

export type MockPaymentEventType = 'SUCCEEDED' | 'FAILED' | 'EXPIRED';

export interface CreatePaymentTransactionInput {
  orderId: string;
  amountMinorUnits: string;
  currency: 'VND';
  idempotencyKey: string;
}

export interface PaymentTransaction {
  provider: typeof MOCK_PAYMENT_PROVIDER;
  providerReference: string;
}

export interface MockPaymentEventInput {
  eventId: string;
  transactionReference: string;
  type: MockPaymentEventType;
  occurredAt: string;
  amountMinorUnits: string;
  currency: string;
  failureReason?: 'MOCK_DECLINED' | 'MOCK_PROVIDER_ERROR';
}

export interface NormalizedPaymentEvent {
  provider: typeof MOCK_PAYMENT_PROVIDER;
  providerEventId: string;
  transactionReference: string;
  type: MockPaymentEventType;
  occurredAt: Date;
  amountMinorUnits: string;
  currency: string;
  failureReason: 'MOCK_DECLINED' | 'MOCK_PROVIDER_ERROR' | null;
}

export interface PaymentProvider {
  createTransaction(input: CreatePaymentTransactionInput): Promise<PaymentTransaction>;
  normalizeEvent(input: MockPaymentEventInput): NormalizedPaymentEvent;
}
