# Admin order workflows

## Order list

`/orders` adds an order-management entry under Admin's operations navigation. It supports server-side order-number search, separate customer-contact search, order status, payment status and payment method filters, pagination, retry/error states and responsive desktop/mobile layouts. Contact search is permission-gated; list and detail responses redact contact/address fields unless `order:read_contact` is present.

## Order detail

`/orders/{id}` presents the immutable purchase snapshot and price breakdown, customer/address when permitted, payment state, reservations grouped by shared Inventory Item, and audit history. Disabled actions show a human-readable blocker. Admin mutations use a stable Idempotency-Key on retry and require a reason for cancellation.

## Actions and permissions

- `order:read`: order list, detail and history.
- `order:read_contact`: contact/address visibility.
- `order:search_contact`: search by name, email or phone.
- `order:confirm`: eligible COD confirmation; does not change payment state.
- `order:cancel`: eligible cancellation with reason; HELD reservations release atomically.
- `order:fulfill`: the new Dev Mock Shipment creation route requires this permission and completed approved production jobs with consumed reservations. Current source has no production workflow that creates those records, so shipment creation remains blocked.
- `payment:mock` and `shipment:mock`: Dev-only permissions for Mock Provider event routes. Definitions are in source and still require the approved shared permission seed before cloud use.
- `order:payment:reconcile`: remains a permission definition for a future evidence-based real payment reconciliation workflow. Phase 4 does not implement that workflow.

Mock Payment and Shipment routes and their exact transition rules are documented in [the Phase 4 API handoff](../mock-payment-shipment/04-api-contracts.md). Admin UI integration is not included in Phase 4.

Writes also fail closed when the Backend database write-safety setting is disabled. No permission seed was run. The current controlled permission seed includes these definitions on the existing ADMIN role; it does not add them to every Staff role.

## Screenshot evidence

No screenshot is attached: Admin browser E2E was not run because no authorized local disposable PostgreSQL/API session was available, and this change was not deployed. Component tests cover rendering and cancellation request construction. Do not treat them as browser verification.
