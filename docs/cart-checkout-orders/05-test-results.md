# Test and verification results

Results below describe commands run for this implementation. PostgreSQL integration, browser E2E, CI and deployment are reported separately.

## Local checks

- `pnpm api:types` — PASS; exported OpenAPI and regenerated `frontend/global/src/api/schema.d.ts` include Cart, Checkout, guest Order and Admin Order paths.
- `pnpm --filter @pod/backend typecheck` — PASS.
- `pnpm --filter @pod/admin typecheck` — PASS.
- `pnpm --filter @pod/global typecheck` — PASS.
- `pnpm --filter @pod/backend lint` — PASS.
- `pnpm --filter @pod/admin lint` — PASS.
- `pnpm --filter @pod/backend test` — PASS (17 files, 99 tests).
- `pnpm --filter @pod/admin test` — PASS (8 files, 29 tests).
- `pnpm --filter @pod/global test` — PASS (2 files, 6 tests).
- `pnpm --filter @pod/backend build` — PASS.
- `pnpm --filter @pod/admin build` — PASS; includes `/orders` and `/orders/[id]` routes.
- High-confidence credential-pattern scan — PASS; no matches.
- `git diff --check` — PASS (Git reported only the repository's LF/CRLF normalization warnings).
- `frontend/customer/**` diff — empty.

The first full Backend unit run found the migration-count assertion and it was updated for migration 0003. After the feature was pushed, the default parallel Backend run hit seven 5-second startup timeouts (92/99 passed); rerunning with `--maxWorkers=1 --no-file-parallelism` passed all 99 tests. This is a runner-capacity sensitivity, not a passing result for the first invocation.

## PostgreSQL and browser gates

- `backend/test/cart-checkout-orders.integration.ts` covers shared-inventory rejection, atomic order/reservation creation, checkout idempotency, cancellation/release, stale-price rejection, rollback after a reservation and concurrent checkout. The suite was invoked with `COMMERCE_TEST_DATABASE_URL` unset and reported 4 skipped tests. PostgreSQL integration tests are **NOT RUN** by the user's later direction to skip Docker and test APIs only. The migration and permission seed were not applied.
- Admin UI tests are Vitest component tests. **Admin browser E2E: NOT RUN**. No screenshot or runtime pass is claimed.
- CI and deployment IDs were not independently inspected; the user reported Hostless and Netlify Dev are deployed. This agent did not initiate a manual deploy. Production deployment was not run.

## Hostless Dev API-only verification

After the user supplied `https://web-lot-chuot-api-dev.hostless.app/api/v1`, read-only and negative-path requests were sent directly to Hostless. No cart or order was created, no checkout was attempted, and no database migration or permission seed was run.

- `GET /api/v1/health` — HTTP 200; `status=ok`, `service=pod-api`.
- `GET /api/v1/health/ready` — HTTP 200; PostgreSQL reports `available`. This checks connectivity only; it does **not** prove migration 0003 is applied.
- `GET /api/v1/checkout/options` — HTTP 200; `checkoutAvailable=false`, no payment methods returned (fail-closed policy state).
- `GET /docs/json` — HTTP 200; OpenAPI 3.0.3 includes `/api/v1/cart`, `/api/v1/checkout/options`, `/api/v1/checkout`, `/api/v1/orders/lookup` and `/api/v1/admin/orders`.
- `GET /api/v1/admin/orders` without credentials — HTTP 401, `UNAUTHORIZED`.
- `POST /api/v1/cart/items`, `/api/v1/checkout/quote` and `/api/v1/orders/lookup` without `Origin` — HTTP 403, `CSRF_REJECTED`, `application/problem+json`. These were rejected before guest-token/database access. The quote route exposed a 30-request/minute rate-limit header.

The first probe of the newly added API routes returned 404; later probes returned the results above and the published OpenAPI included the new paths. The route availability changed during this sequence, consistent with deployment propagation, but the exact cause was not independently confirmed. Browser smoke testing was not run, per the user's API-only direction.
