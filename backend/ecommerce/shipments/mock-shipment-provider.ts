import { randomBytes } from 'node:crypto';
import type {
  MockShipmentEventInput,
  NormalizedShipmentEvent,
  ShipmentLabel,
  ShipmentProvider,
  ShipmentStatus,
} from './shipment-provider.js';
import { MOCK_SHIPMENT_PROVIDER } from './shipment-provider.js';

const statusDescriptions: Record<ShipmentStatus, string> = {
  CREATED: 'Mock shipment created.',
  WAITING_PICKUP: 'Mock shipment is waiting for pickup.',
  PICKED_UP: 'Mock shipment was picked up.',
  IN_TRANSIT: 'Mock shipment is in transit.',
  OUT_FOR_DELIVERY: 'Mock shipment is out for delivery.',
  DELIVERED: 'Mock shipment was delivered.',
  DELIVERY_FAILED: 'Mock delivery attempt failed.',
};

export class MockShipmentProvider implements ShipmentProvider {
  async createShipment(): Promise<ShipmentLabel> {
    return {
      provider: MOCK_SHIPMENT_PROVIDER,
      trackingNumber: `MOCKSHIP-${randomBytes(12).toString('hex').toUpperCase()}`,
    };
  }

  normalizeEvent(input: MockShipmentEventInput): NormalizedShipmentEvent {
    const occurredAt = new Date(input.occurredAt);
    if (!Number.isFinite(occurredAt.getTime())) throw new RangeError('Shipment event time is invalid.');
    return {
      provider: MOCK_SHIPMENT_PROVIDER,
      providerEventId: input.eventId,
      status: input.status,
      occurredAt,
      description: statusDescriptions[input.status],
      location: input.location ?? null,
    };
  }
}
