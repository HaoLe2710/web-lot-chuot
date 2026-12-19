# Mock Payment and Shipment state machines

## Payment

The existing payment status vocabulary remains in place.

```text
PENDING ──authorized Mock Payment event──> SUCCEEDED
PENDING ──authorized Mock Payment event──> FAILED
PENDING ──authorized Mock Payment event──> EXPIRED
```

`CANCELLED` remains an existing status for other approved workflows. Phase 4 adds no cancellation or refund transition. `SUCCEEDED`, `FAILED`, and `EXPIRED` are terminal in this implementation. Retrying a failed or expired payment requires a separately designed payment-attempt workflow.

The handler locks the payment and its order in one transaction. It validates the mock provider and method, transaction reference, exact VND minor units, currency, event timestamp, order cancellation state, current payment status, and the one-success-per-order invariant. It updates payment, stores the normalized event outcome, and writes an audit record atomically.

The event ID is the idempotency key for provider events. The same ID and normalized payload returns the stored result. Reusing the ID with different data is rejected. A business-rejected event is retained in history and the API returns `409` after the transaction commits. Duplicate successful delivery does not repeat a payment or inventory transition.

An explicit Admin mock expiration event can expire a pending attempt. No expiry duration is assigned, and no stock reservation is released by that event. Payment success does not confirm an order or start production.

The existing order-confirmation command remains COD-only. A successful Mock Payment order stays `PENDING` until a separate confirmation policy is approved and implemented.

## Shipment

```text
CREATED → WAITING_PICKUP → PICKED_UP → IN_TRANSIT → OUT_FOR_DELIVERY
                                                       ├→ DELIVERED
                                                       └→ DELIVERY_FAILED
```

`DELIVERY_FAILED` and `DELIVERED` are terminal. Redelivery, return, cancellation, and split shipment are intentionally absent while their business policies remain undecided.

Shipment creation requires an order in `CONFIRMED`, exactly one completed and approved production job per order item, and a consumed reservation with matching quantity per item. The current repository has no production workflow that creates these records, so shipment creation is blocked until that workflow exists.

The `PICKED_UP` transition rechecks the production gate and changes the order to `SHIPPED` in the same transaction. `DELIVERED` is accepted only from `OUT_FOR_DELIVERY` while the order is `SHIPPED`, then changes the order to `COMPLETED` in the same transaction. Both order transitions and shipment event outcomes are audited.

Mock tracking locations must start with `MOCK: `. Customer tracking reads only applied events from the database. Admin reads may include rejected event attempts.
