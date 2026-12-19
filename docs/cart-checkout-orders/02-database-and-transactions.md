# Database and transaction notes

## Reused schema

The implementation uses the existing `carts`, `cart_items`, `orders`, `order_items`, `payments`, `stock_reservations`, `stock_movements`, `idempotency_records`, `audit_logs`, `product_variants`, `products`, `inventory_items` and media tables. No duplicate commerce tables were introduced.

Migration `0003_slippery_madame_hydra.sql` adds nullable `orders.guest_access_token_hash char(64)` plus a partial index for guest-token/order-created lookup. It stores only a digest; it does not store the cookie credential. The migration is additive and was generated, but has **not** been applied to any database.

## Transaction boundaries

- Cart create/add/update/remove/clear use a transaction and lock the active Cart row; item rows are locked in stable order. The active-cart unique index resolves concurrent initialization. No inventory transaction is opened for a cart edit.
- Checkout uses one PostgreSQL transaction for idempotency record, Cart and item locks, sorted Product/Variant/Inventory locks, server-side quote validation, Order and snapshot inserts, Inventory reservations, COD `PENDING` payment, Cart `CHECKED_OUT`, audit records and completion of the idempotency record.
- When Mock Payment is enabled in Dev, checkout creates a `MOCK_PAYMENT` `PENDING` attempt from the Order snapshot in that same transaction. Event outcomes are added by migration `0004`; payment events do not release or consume reservations.
- Inventory reservation calls use the existing Inventory service through a transaction-aware store. There is no nested transaction. The Inventory service remains the authority for balances, reservation transitions and stock movements.
- Admin confirm/cancel use one transaction for order lock, idempotency, payment/reservation checks, reservation release where applicable, order transition and audit history.

## Concurrency and idempotency

Checkout groups lines by `inventory_item_id`, locks inventory IDs in sorted order and reserves through the Inventory service. A cart quote is not a stock promise: checkout rechecks current price and availability under locks. Inventory row locks prevent two transactions from reserving more than the shared available quantity.

Checkout idempotency is scoped to the guest cart and token hash; the request body is hashed and a completed result points back to the created Order. Reusing a key with different contact/checkout input returns `IDEMPOTENCY_KEY_REUSED`. Admin commands use an action/order/admin scope and persist the response state. Retrying an uncertain request must reuse its original key and payload.

## Test database

`backend/test/cart-checkout-orders.integration.ts` only accepts `COMMERCE_TEST_DATABASE_URL` with a loopback hostname and requires migration 0003 to be present. It does not run migrations, reset the database or connect to a remote host. Use a disposable local PostgreSQL database, apply migrations there explicitly, then run:

```powershell
$env:COMMERCE_TEST_DATABASE_URL = 'postgres://...@127.0.0.1:5432/pod_commerce_test'
pnpm --filter @pod/backend exec vitest run --config vitest.integration.config.ts test/cart-checkout-orders.integration.ts
```

The test suite cleans only fixture rows keyed by its generated IDs/token hashes. No cloud migration or Aiven test was performed for this change.
