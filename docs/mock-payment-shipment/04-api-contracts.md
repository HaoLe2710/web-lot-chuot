# Mock Payment and Shipment API contracts

All routes are defined by Fastify TypeBox schemas and included in generated OpenAPI. Success responses use the existing `{ "data": ... }` envelope. Errors use the existing RFC 9457 Problem Details response. Admin routes require a bearer access token.

## Customer routes

| Method and path | Access and behavior |
|---|---|
| `GET /api/v1/checkout/options` | Returns Mock Payment only when `MOCK_PAYMENT_ENABLED=true`, `DEPLOYMENT_ENVIRONMENT=dev` is explicitly set, and explicit shipping/tax configuration is present. |
| `POST /api/v1/checkout` | Existing guest checkout accepts `paymentMethod: "MOCK_PAYMENT"` only when enabled and present in the current quote. Requires the guest session and `Idempotency-Key`. |
| `GET /api/v1/orders/{id}/payments` | Guest token ownership required. Returns payment summaries without exposing internal failure payloads. |
| `GET /api/v1/orders/{id}/shipment` | Guest token ownership required. Returns the Mock Shipment summary or `null`. Requires shipment flag enabled. |
| `GET /api/v1/orders/{id}/tracking` | Guest token ownership required. Returns persisted applied tracking events. Requires shipment flag enabled. |

No Customer endpoint can submit payment or shipment events. No payment retry endpoint is provided.

## Admin routes

| Method and path | Permission and behavior |
|---|---|
| `GET /api/v1/admin/orders/{id}/payments` | `order:read`. Lists existing payment attempts. |
| `GET /api/v1/admin/payments/{id}/events` | `order:read` and Mock Payment enabled. Lists payment event history. |
| `POST /api/v1/admin/payments/{id}/mock-events` | `payment:mock`, Mock Payment enabled, Dev deployment. Validates the event and records applied or rejected outcomes. The `eventId` provides event idempotency. |
| `POST /api/v1/admin/orders/{id}/shipments` | `order:fulfill`, Mock Shipment enabled, Dev deployment. Requires `Idempotency-Key` and completed approved production records with consumed reservations. |
| `GET /api/v1/admin/orders/{id}/shipments` | `order:read` and Mock Shipment enabled. Returns the shipment or `null`. |
| `GET /api/v1/admin/shipments/{id}/events` | `order:read` and Mock Shipment enabled. Lists applied and rejected event history. |
| `POST /api/v1/admin/shipments/{id}/mock-events` | `shipment:mock`, Mock Shipment enabled, Dev deployment. Validates transitions and persists event outcomes. The `eventId` provides event idempotency. |

Mock event POST operations return `200` for an applied event. A policy-rejected event is stored, then returned as `409` with the existing Problem Details format. Replaying the same event ID and payload returns the original result. Reusing the event ID with different data is rejected.

## Mock Payment event payload

```json
{
  "eventId": "payment-event-0001",
  "transactionReference": "mockpay_reference_from_checkout",
  "type": "SUCCEEDED",
  "occurredAt": "2026-12-20T12:00:00.000Z",
  "amountMinorUnits": "125000",
  "currency": "VND"
}
```

For `FAILED`, provide `failureReason` as `MOCK_DECLINED` or `MOCK_PROVIDER_ERROR`. `EXPIRED` is an explicit Admin simulation only. The event must match the payment amount, currency, and transaction reference. Amounts are strings containing whole VND đồng.

## Mock Shipment event payload

```json
{
  "eventId": "shipment-event-0001",
  "status": "WAITING_PICKUP",
  "occurredAt": "2026-12-20T12:00:00.000Z",
  "location": "MOCK: Fulfillment center"
}
```

Allowed event statuses are `WAITING_PICKUP`, `PICKED_UP`, `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED`, and `DELIVERY_FAILED`. Event location must identify mock data. The route does not let callers choose the generated description.
