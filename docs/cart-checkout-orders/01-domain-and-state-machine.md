# Cart, checkout and order rules

## Current implementation boundary

- Cart ownership currently supports guests only. A 256-bit random token is sent in the `pod_guest_cart` cookie; only its SHA-256 hash is stored. Customer account authentication is not available in the current Backend identity module, so authenticated cart ownership, merge, account order history and customer tracking remain unavailable.
- An active cart is unique per guest token hash. Cart IDs are references, never credentials. Guest order lookup checks both the order number and the same guest-token hash.
- Cart mutations do not change on-hand or reserved stock and create neither reservations nor movements. Cart view aggregates demand by shared Inventory Item and marks every affected line when combined demand exceeds available stock.
- Only active Product, active Product Type, active Variant, active Inventory Item, VND price and a valid inventory mapping can be added or checked out. Existing cart lines remain visible as unavailable when catalog state changes.
- Checkout accepts no client price, product snapshot, stock count, user ID, customization JSON or media ID. It recomputes current sale data on the server. Customized cart rows are retained in schema but checkout rejects them until an approved customizer ownership/production flow exists.

## Cart and order states

```text
Cart:  ACTIVE ──successful checkout──> CHECKED_OUT
       ACTIVE ──abandonment policy TBD──> ABANDONED (not automated)

Order: PENDING ──Admin confirms eligible COD──> CONFIRMED
       PENDING ──eligible Admin cancellation──> CANCELLED
       CONFIRMED ──eligible Admin cancellation──> CANCELLED
       CONFIRMED ──production / shipping / delivery──> blocked until workflows are approved

Payment: COD PENDING ──eligible COD confirmation──> remains PENDING
Payment: MOCK_PAYMENT PENDING ──authorized Dev event──> SUCCEEDED | FAILED | EXPIRED

Reservation: HELD ──eligible cancellation──> RELEASED
             HELD ──approved production start──> CONSUMED (existing Inventory service boundary; no Order production workflow)
```

COD confirmation changes only Order status. Payment remains `PENDING`; the service does not fabricate a successful payment. Cancellation rejects successful payments and consumed reservations. It releases each HELD reservation and updates the Order in one transaction; it never returns consumed stock.

## Policy gates and open decisions

Checkout is closed by default. To expose COD checkout, the deployment must explicitly set `CHECKOUT_COD_ENABLED=true`, `CHECKOUT_FLAT_SHIPPING_FEE_VND` and `CHECKOUT_TAX_AMOUNT_VND`. These variables are gates/configured amounts, not approval of a shipping or tax policy. A zero amount must be explicitly configured. The implementation applies a flat amount per order because the approved fee/tax formula is still TBD.

Admin cancellation is closed by default and requires `ORDER_CANCELLATION_ENABLED=true`. COD confirmation is gated by the COD setting. Mock Payment events are separately gated by `MOCK_PAYMENT_ENABLED=true` and an explicit `DEPLOYMENT_ENVIRONMENT=dev`. They do not confirm an order or change a reservation. No payment expiry deadline is assigned, and an explicit mock expiration event does not release stock. Mock shipment creation is gated on approved completed production jobs and consumed reservations. The current source does not implement a production workflow that creates those records. Customer authentication, guest-cart expiry, retry/refund policy, bank/online payments, discounts, tax formula, real shipping provider, redelivery, return, and shipment cancellation remain TBD or not implemented.
