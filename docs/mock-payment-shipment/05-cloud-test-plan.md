# Cloud test plan

## Status and prerequisites

This is a future test plan. No cloud mutation test was run. Runtime acceptance is `PENDING_CLOUD_VERIFICATION`.

### Phase 4B read-only preflight — 2026-12-19

- Supabase Dev project `onthsnzokuzripifahpx` was verified through the existing `pod_runtime` connection. PostgreSQL reports version 17.12 and strict client TLS/hostname verification passed.
- Public-schema inspection found no effects from migration `0004`. The Phase 4 tables and added payment columns are absent, and the existing payment method constraint does not include `MOCK_PAYMENT`. The restricted role cannot read the Drizzle ledger (`SQLSTATE 42501`), so the exact ledger entry still requires an operator check.
- The active `ADMIN` role has 17 permissions. `payment:mock` and `shipment:mock` are absent. No migration, grant, permission seed, checkout mutation, payment event, or shipment request was executed.
- Render health and readiness returned HTTP 200. Checkout options returned `checkoutAvailable=false` with no payment methods. Environment variable values were not inspected or changed.
- The Supabase `postgres` operator connection is unavailable in this environment. Use the controlled operator procedure in [the infrastructure runbook](../deployment/infrastructure-migration/06-execution-and-cutover-runbook.md). Keep both mock providers disabled until migration, grants, and the Admin permission seed are verified.

Before enabling flags, an authorized operator must apply migration `0004` to the intended Dev Supabase database, verify `pod_runtime` access to the new schema, and seed the new Admin permissions. These actions were not performed here. Keep both mock flags false until those checks complete. Set the explicit Render environment variable `DEPLOYMENT_ENVIRONMENT=dev` before either mock flag can be enabled. Mock Payment also requires explicitly approved shipping and tax amounts.

The existing repository does not yet create approved completed production jobs or consume reservations through a production workflow. Shipment creation should return `PRODUCTION_WORKFLOW_UNAVAILABLE` or `PRODUCTION_NOT_COMPLETE` until valid records are produced by an approved workflow. Do not create them manually as a test shortcut.

## Read-only checks

```powershell
$Api = 'https://web-lot-chuot-api-dev.onrender.com'
Invoke-RestMethod -Method Get -Uri "$Api/api/v1/health"
Invoke-RestMethod -Method Get -Uri "$Api/api/v1/health/ready"
Invoke-RestMethod -Method Get -Uri "$Api/api/v1/checkout/options"
```

With both flags false, checkout options must omit Mock Payment. Health checks do not verify the new migration or table grants.

## Admin authentication and permissions

Use an operator-provisioned short-lived Admin access token in an environment variable. Do not save real credentials in this document or shell history.

```powershell
$AdminToken = '<short-lived-admin-access-token>'
$Headers = @{ Authorization = "Bearer $AdminToken" }
Invoke-RestMethod -Method Get -Uri "$Api/api/v1/admin/orders?page=1&pageSize=10" -Headers $Headers
```

Verify that a user without `payment:mock` or `shipment:mock` receives `403`. Verify that mock routes are unavailable when flags are false and outside `DEPLOYMENT_ENVIRONMENT=dev`.

## Guest checkout and Mock Payment

Use a clearly identified Dev fixture with an active product, linked variant, available inventory, and the existing guest-cart flow. Preserve the guest cookie and exact Origin. Fetch checkout options, create/validate the cart, fetch a quote, then submit checkout with `paymentMethod` set to `MOCK_PAYMENT` and a stable `Idempotency-Key`. Repeat the exact request with the same key to verify replay without a second order or reservation.

Read the payment `id`, `transactionReference`, amount, and currency from the checkout response. Do not substitute client-calculated values.

```powershell
$PaymentId = '<payment-id-from-checkout>'
$PaymentEvent = @{
  eventId = 'payment-event-cloud-0001'
  transactionReference = '<transaction-reference-from-checkout>'
  type = 'SUCCEEDED'
  occurredAt = (Get-Date).ToUniversalTime().ToString('o')
  amountMinorUnits = '<whole-VND-amount-from-order-snapshot>'
  currency = 'VND'
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$Api/api/v1/admin/payments/$PaymentId/mock-events" -Headers $Headers -ContentType 'application/json' -Body $PaymentEvent
```

Verify the payment becomes `SUCCEEDED`, the order remains `PENDING`, and reservations are unchanged. The existing Admin confirmation command only confirms COD orders. Replay the identical event and verify the stored result. Repeat with a new fixture for `FAILED` and `EXPIRED`. Use mismatched amount, currency, and transaction reference only on a disposable test fixture. Verify rejection history is recorded and the API returns `409`.

## Shipment

Wait for a supported production workflow to create approved `COMPLETED` jobs and matching consumed reservations. Shipment creation is expected to remain blocked until then.

```powershell
$OrderId = '<eligible-confirmed-order-id>'
$Shipment = Invoke-RestMethod -Method Post -Uri "$Api/api/v1/admin/orders/$OrderId/shipments" -Headers ($Headers + @{ 'Idempotency-Key' = 'shipment-create-cloud-0001' }) -ContentType 'application/json' -Body '{}'
$ShipmentId = $Shipment.data.id
```

Submit the shipment events in order using `POST /api/v1/admin/shipments/{shipmentId}/mock-events`. Verify that `PICKED_UP` changes the order to `SHIPPED`, and `DELIVERED` changes it to `COMPLETED` only after `OUT_FOR_DELIVERY`. Verify a direct delivery event from `CREATED` is rejected and recorded. Verify `DELIVERY_FAILED` is terminal until a redelivery policy is approved.

Use the guest session credential belonging to the test order to request `/api/v1/orders/{id}/payments`, `/shipment`, and `/tracking`. Confirm another order's guest credential receives `404`.

## Cleanup

Use only the approved cleanup operation for the identified disposable fixture. Do not delete shared customer data, rewrite payment history, reverse inventory manually, or apply ad hoc SQL. Preserve audit and rejected-event history. Confirm database consistency with an approved read-only operator procedure.
