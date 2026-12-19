export const MOCK_SHIPMENT_PROVIDER = 'mock-shipment' as const;

export type ShipmentStatus =
  | 'CREATED'
  | 'WAITING_PICKUP'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'DELIVERY_FAILED';

export interface CreateShipmentInput {
  orderId: string;
  idempotencyKey: string;
}

export interface ShipmentLabel {
  provider: typeof MOCK_SHIPMENT_PROVIDER;
  trackingNumber: string;
}

export interface MockShipmentEventInput {
  eventId: string;
  status: Exclude<ShipmentStatus, 'CREATED'>;
  occurredAt: string;
  location?: string;
}

export interface NormalizedShipmentEvent {
  provider: typeof MOCK_SHIPMENT_PROVIDER;
  providerEventId: string;
  status: Exclude<ShipmentStatus, 'CREATED'>;
  occurredAt: Date;
  description: string;
  location: string | null;
}

export interface ShipmentProvider {
  createShipment(input: CreateShipmentInput): Promise<ShipmentLabel>;
  normalizeEvent(input: MockShipmentEventInput): NormalizedShipmentEvent;
}
