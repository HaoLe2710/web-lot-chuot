# Acceptance review

## Result

**NO-GO for claiming full stabilization acceptance.** The feature commit `2df513d` is already on `origin/dev` at the user's explicit request. Hostless API-only checks passed for the read-only and denied-request paths listed in [05-test-results.md](05-test-results.md). PostgreSQL transaction tests and Admin browser review were not run after the user directed API-only testing without Docker or smoke tests. The local integration suite must not be counted as passing: its four tests were skipped when no disposable database was configured.

## Security and ownership review

This is a source review plus the limited Hostless API checks above, not a penetration test.

| Area | Evidence and finding |
|---|---|
| Guest token | `randomBytes(32)` generates the cookie token; the database receives only a SHA-256 digest. Source and unit tests inspected; no authenticated guest-session runtime test was run. |
| Cookie | `HttpOnly`, `SameSite=Lax`, path `/api/v1`, and `Secure` when `NODE_ENV=production`; no explicit expiry/max-age is set. Guest-cart expiry remains unimplemented. |
| Origin/CSRF | Guest mutations, quote, checkout and order lookup require an exact configured Origin. Hostless requests without Origin returned `403 CSRF_REJECTED` before guest-token or database work. |
| Cross-guest ownership | Cart IDs are not credentials; cart and order reads are scoped by the guest token hash. Guest order lookup requires both order number and the same token hash and returns a common not-found response. Source and unit tests inspected; cross-guest database runtime cases remain unverified. |
| Order recovery | Lookup depends on the original guest cookie. There is no recovery after cookie loss or on another device. A future option is a short-lived, single-use verification code sent to the order's original verified contact, followed by a narrowly scoped recovery token. Generic responses, hashed codes, attempt/rate limits and short expiry would be required to reduce enumeration risk. Delivery channel, provider, consent and expiry policy need approval; nothing was implemented. |
| Idempotency | Guest checkout scope includes cart ID and guest-token hash, hashes the request body, and checks the created order's guest hash on replay. Admin command keys are scoped by action/order/admin. Unit tests cover sequential replay and payload mismatch; concurrent duplicate checkout and replay side-effect counts require real PostgreSQL tests. |
| Admin contact permissions | Contact/address fields are redacted unless `order:read_contact` is present; customer contact search requires `order:search_contact`. Admin order routes require `order:read`, `order:confirm`, or `order:cancel` as applicable. Only the unauthenticated `401` path was checked against Hostless. |
| Role compatibility | Identity authentication currently requires at least one `catalog:*` permission. The new order permissions are seeded only onto the existing `ADMIN` role. A future order-only staff role would be unable to authenticate until this gate supports its approved permission set. |
| Logging and PII | Pino redacts authorization/cookie/token fields; automatic request logging is disabled; the response hook logs route, method and status only. Source reviewed; no production log inspection was performed. |
| Rate limits | Guest GET cart (60/min), add (40/min), quantity update (60/min), validation and quote (30/min), checkout and lookup (12/min) have route limits. Hostless quote responses exposed the configured limit. The two cart DELETE routes, public options route and Admin order routes have no explicit route limit while the app's global limiter is disabled; consider a bounded limit before broader exposure. |
| Admin BFF | The Admin BFF forwards `Idempotency-Key` for order commands. Its API route tests passed 5/5 locally. No browser request was made. The Customer BFF is outside this repository and was not changed or runtime-verified. |

## PostgreSQL verification gate

- Not run, by the user's later direction not to use Docker. No direct database client connection, SQL fixture, migration, permission seed, cart creation, order creation or checkout request was made by this API verification. The Hostless readiness endpoint performed its normal read-only connectivity check against the service's configured PostgreSQL.
- The Hostless readiness endpoint reported PostgreSQL available. This does not establish that migration 0003 is installed or that transaction/lock behavior is correct.
- The current integration suite covers shared-inventory aggregation, competing checkouts, atomic success, a reservation rollback, sequential idempotent replay, stale-price rejection and cancellation/release. It does not yet cover concurrent duplicate checkout or prove cleanup failures cannot leave fixture data: cleanup currently suppresses deletion errors. These remain required PostgreSQL test work.
- Reservation creation passes `expiresAt=null`. HELD stock has no expiry worker or automatic release. A pending order can hold inventory indefinitely until a supported cancellation/reconciliation path releases it; this requires an approved expiry policy and workflow.

## Admin browser and visual review

Not run and no screenshots attached, following the user's instruction to test APIs only and skip smoke tests. Loading, empty, API-error, permission-denied and concurrent-update browser states, responsive layout, keyboard accessibility, confirmation dialog behavior, and post-action stock/history were not verified in a real browser. Component tests and build results are not browser evidence.

## Migration 0003 checklist

Before applying to a shared environment:

1. Confirm the target is the intended non-production database and obtain explicit migration approval; do not use Production.
2. Confirm the normal backup/recovery point for that database and that the current app can tolerate the additive schema.
3. Apply through the repository migration runner (`pnpm --filter @pod/backend db:migrate`) with the approved target configuration; do not use `drizzle-kit push` or manual DDL.
4. Verify `orders.guest_access_token_hash` and `orders_guest_token_created_idx` exist and the migration journal records 0003.
5. Run the real PostgreSQL commerce integration suite against a separately disposable loopback database before enabling checkout.

Migration 0003 is additive: nullable `char(64)` plus an index. It has not been applied by this task. If application rollout must be reversed, keep the additive column/index; reverting code does not require destructive schema rollback. Do not drop the column after any guest orders have been stored.

## Permission seed checklist

1. Point only at the intended non-production database and verify the connection identity and TLS requirement.
2. Review the controlled seed's permission set and confirm it will update the existing `ADMIN` role only.
3. Set `ADMIN_PERMISSION_SEED_CONFIRM=SYNC_ADMIN_ROLE_PERMISSIONS` in the protected process environment and run `pnpm --filter @pod/backend admin:permissions:seed`.
4. Verify the expected `order:*` permissions are associated with `ADMIN`; do not rely on UI visibility as proof.

The seed is idempotent, requires TLS, and was not run. A plain local PostgreSQL container would not satisfy its TLS guard without additional local TLS configuration.

## Rollback and forward-fix strategy

- If checkout must be closed, keep `CHECKOUT_COD_ENABLED=false`; keep `ORDER_CANCELLATION_ENABLED=false` until cancellation policy is approved. Do not infer payment success or release stock outside the order transaction path.
- For an application regression, use the normal Hostless release mechanism to roll back to the previous known-good `dev` commit `42b94cf`. Leave migration 0003 and seeded permissions in place because they are additive and the previous code does not require their removal.
- For a schema or transaction defect, keep checkout disabled, preserve order/reservation/audit records, and ship a reviewed forward fix with a versioned additive migration if needed. Validate with real PostgreSQL concurrency/rollback tests before enabling checkout again.
- No cloud rollback, forward fix, migration, seed or deployment was performed as part of this review.

## Customer integration readiness and open decisions

The Backend contract is published and the handoff is in [CUSTOMER_API_INTEGRATION.md](CUSTOMER_API_INTEGRATION.md). The Customer implementation must forward guest cookies and Origin, relay `Set-Cookie` unchanged, use `Cache-Control: no-store`, and reuse the same `Idempotency-Key` and exact body after an uncertain checkout result. The current Hostless checkout options are fail-closed (`checkoutAvailable=false`, no payment methods).

Authenticated cart ownership, guest-to-user merge, account order history and lost-cookie recovery are unsupported. COD activation, shipping/tax values and formulas, cancellation policy, guest/cart expiry, HELD reservation expiry, payment reconciliation/refund, production and delivery workflows remain unapproved or unimplemented. Browser integration awaits a Customer BFF change in its owning source repository.
