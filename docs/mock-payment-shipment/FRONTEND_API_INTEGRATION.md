# Frontend API integration handoff

This handoff covers the Phase 4 API source only. Admin and Customer UI changes are out of scope. Generated types come from `frontend/global/src/api/schema.d.ts` after `pnpm api:types`.

## Customer flow

1. Preserve the existing guest-cart cookie and exact configured Origin when calling the Backend.
2. Read `GET /api/v1/checkout/options`. The `MOCK_PAYMENT` option appears only when the Backend is explicitly configured for Dev and the payment flag is enabled.
3. Fetch a current quote, show the returned total and available methods, then submit the exact current `quoteVersion` and `paymentMethod: "MOCK_PAYMENT"` with a stable `Idempotency-Key`.
4. Do not calculate or submit payment amount independently. Checkout returns the payment ID, provider, transaction reference, amount, currency, and `PENDING` status from the server-side order snapshot.
5. Read payment state from `GET /api/v1/orders/{orderId}/payments` using the guest credential that owns the order. Preserve `Cache-Control: no-store` behavior.
6. Read shipment summary and tracking from `GET /api/v1/orders/{orderId}/shipment` and `/tracking` only when the shipment feature is enabled. Tracking entries are persisted Mock Shipment events and include an `isMockData` marker.

Customer routes cannot submit payment results, create shipments, or change tracking status. Retry of checkout after an uncertain network response must reuse the same idempotency key and exact body.

## Admin flow

- Payment history is available from `GET /api/v1/admin/orders/{orderId}/payments` with `order:read`.
- Mock event history uses `GET /api/v1/admin/payments/{paymentId}/events` with `order:read` while Mock Payment is enabled.
- Applying a mock payment result uses `POST /api/v1/admin/payments/{paymentId}/mock-events` with `payment:mock`.
- Shipment creation uses `POST /api/v1/admin/orders/{orderId}/shipments` with `order:fulfill` and an `Idempotency-Key`. It remains blocked unless approved completed production jobs and consumed reservations exist for each item.
- Shipment history uses `GET /api/v1/admin/orders/{orderId}/shipments` and `GET /api/v1/admin/shipments/{shipmentId}/events` with `order:read` while Mock Shipment is enabled.
- Shipment events use `POST /api/v1/admin/shipments/{shipmentId}/mock-events` with `shipment:mock`.

The event ID is stable across retries and acts as event idempotency. A rejected business event is recorded and returned as `409` Problem Details. Display its safe `code` and refresh history. Do not treat a network failure as business rejection.

## State and display guidance

- A successful payment is `SUCCEEDED`. It does not automatically confirm the order or start production.
- The existing Admin confirmation command accepts COD only. A successful Mock Payment order remains `PENDING` until a separate confirmation policy is approved.
- Payment `FAILED` and `EXPIRED` do not release inventory reservations.
- COD confirmation still leaves its payment `PENDING`.
- Shipment tracking is mock data. Locations start with `MOCK: ` and summaries have `isMockData: true`.
- Shipment `DELIVERY_FAILED` is terminal until a redelivery policy is approved.
- Do not present Mock Payment or Mock Shipment as a real gateway or carrier.

Before UI work, fetch the currently deployed OpenAPI document only after the Backend deployment and migration have been verified. Use the generated shared contract and do not hand-maintain duplicate API DTOs.
