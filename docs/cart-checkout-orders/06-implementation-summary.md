# Implementation summary

## Delivered in source

- Guest Cart domain/API with token-hash ownership, locked mutations, current server prices, availability issues and shared Inventory aggregation. Cart edits do not reserve stock.
- Feature-gated COD and Dev-only Mock Payment quote/checkout with exact decimal arithmetic, server snapshots, atomic order/payment/cart/reservation writes and request idempotency.
- Admin order list/detail/history APIs, contact-search and contact-read permissions, COD confirmation and pre-production cancellation with reservation release and audit history.
- Responsive Admin order list/detail screens using generated OpenAPI types and the existing Admin visual system. Admin BFF forwards command idempotency keys.
- Customer API handoff, domain/state rules, database notes, Admin workflow and test result docs.

## API inventory

Customer/guest: `GET /cart`; `POST /cart/items`; `PATCH /cart/items/{id}`; `DELETE /cart/items/{id}`; `DELETE /cart/items`; `POST /cart/validate`; `GET /checkout/options`; `POST /checkout/quote`; `POST /checkout`; `POST /orders/lookup`.

Admin: `GET /admin/orders`; `GET /admin/orders/{id}`; `GET /admin/orders/{id}/history`; `POST /admin/orders/{id}/confirm`; `POST /admin/orders/{id}/cancel`; `POST /admin/orders/{id}/start-processing`; `POST /admin/orders/{id}/ship`; `POST /admin/orders/{id}/complete`. Processing/shipping/completion routes return an explicit unavailable error until approved workflows are implemented.

## Database and operational handoff

Migration `0003_slippery_madame_hydra.sql` adds the guest order token-hash column and index. It has not been applied anywhere. Apply it only to a disposable test database for the new integration suite; obtain the normal migration approval before any shared database. Do not seed permissions on Aiven/production without explicit authorization.

Checkout remains unavailable until a supported payment method and explicit shipping/tax configuration are supplied; cancellation is also off by default. Mock Payment and Shipment source APIs are documented in [the Phase 4 summary](../mock-payment-shipment/06-implementation-summary.md). Their cloud migration and runtime acceptance are separate prerequisites. Customer account cart ownership/merge, customer-authenticated order history, custom artwork checkout, reservation expiry, production consumption, real payment reconciliation, carrier integration, and production workflow remain follow-up work. These boundaries and the BFF contract are detailed in [CUSTOMER_API_INTEGRATION.md](CUSTOMER_API_INTEGRATION.md).

## Git and scope

Feature branch: `feature/cart-checkout-order-management`. Commit `2df513d` was pushed fast-forward to `origin/dev` at the user's explicit request. No migration application or permission seed was performed. The user reported deploying Hostless and Netlify; API-only Hostless verification is recorded in [07-acceptance-review.md](07-acceptance-review.md). `frontend/customer/**` was not edited.
