# Mock Payment and Shipment current-state assessment

## Evidence scope

This assessment is based on the merged Cart, Checkout, and Order source at `dev` commit `c637ac7` and the Phase 4 source changes in this worktree. It records repository behavior. It does not claim cloud deployment or runtime acceptance for the Phase 4 changes.

## Order and checkout

- Orders use `PENDING`, `CONFIRMED`, `PROCESSING`, `SHIPPED`, `COMPLETED`, and `CANCELLED`.
- Guest orders are accessed using the guest token hash created for the guest cart. Customer routes return the same not-found response when the token does not own the order.
- Checkout recomputes product and inventory state on the backend. It creates the order snapshot, held stock reservations, payment attempt, cart status, audit entries, and idempotency result in one PostgreSQL transaction.
- COD checkout is separately gated. COD confirmation changes the order to `CONFIRMED` while leaving payment `PENDING`.
- Cancellation is feature-gated and releases only eligible held reservations. It does not restock consumed reservations.
- No API currently starts production or creates approved production job records.

## Payment

The existing `payments` table already held payment method, provider, status, exact decimal amount, currency, provider reference, paid time, expiry time, and the constraint allowing at most one successful payment per order. Its existing statuses are `PENDING`, `SUCCEEDED`, `FAILED`, `EXPIRED`, and `CANCELLED`.

Phase 4 adds the Mock Payment method, an exact integer VND amount, a checkout idempotency key, failure reason, and append-only event history. The mock provider creates a local transaction reference. An authorized Admin event moves a pending payment to `SUCCEEDED`, `FAILED`, or `EXPIRED` after reference, amount, currency, order, timestamp, and status checks. It does not confirm the order, consume inventory, release a reservation, or refund money.

No card data or full untrusted provider payload is stored. Event history retains normalized fields and a SHA-256 payload digest.

The existing Admin confirmation command is COD-only. A successful Mock Payment remains on a `PENDING` order because Phase 4 does not introduce a new order-confirmation policy or command. Such orders cannot advance into the current shipment gate through existing APIs.

## Shipment and inventory

No shipment table or tracking API existed. Phase 4 adds one shipment per order and persisted shipment event history. Shipment creation requires a confirmed order, one completed and approved production job for each order item, and a matching consumed reservation for each item.

The repository currently has no Production Management workflow that creates those production records. Shipment creation therefore remains blocked for current orders. The source intentionally does not bypass that gate.

## Known business limits

- Payment retries, partial payments, payment cancellation, refunds, and reservation expiry are not implemented.
- COD remains a pending payment after order confirmation.
- Shipment redelivery, return, cancellation, split packages, and external carrier APIs are not implemented.
- Production approval, consumption timing, and fulfillment policy remain outside this phase.
- Shipping fee and tax values remain explicit configuration. This work does not approve their values or formulas.
