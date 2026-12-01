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

The first full Backend unit run found the migration-count assertion and it was updated for migration 0003. An intermediate run had one startup-test timeout while multiple checks ran concurrently; the serial full-suite rerun above passed.

## PostgreSQL and browser gates

- `backend/test/cart-checkout-orders.integration.ts` covers shared-inventory rejection, atomic order/reservation creation, checkout idempotency, cancellation/release, stale-price rejection, rollback after a reservation and concurrent checkout. The suite was invoked with `COMMERCE_TEST_DATABASE_URL` unset and reported 4 skipped tests. A local PostgreSQL instance was unavailable (Docker daemon unavailable; no local PostgreSQL client/server binaries), so the tests are **NOT RUN**. No Aiven or other remote database was contacted. The migration was not applied.
- Admin UI tests are Vitest component tests. **Admin browser E2E: NOT RUN**. No screenshot or runtime pass is claimed.
- CI, DEV deploy and production deploy were not run.
