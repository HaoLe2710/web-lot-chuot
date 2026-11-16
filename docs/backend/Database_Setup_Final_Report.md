# Database Setup Final Report

**Date:** 2026-11-16  
**Environment:** Aiven PostgreSQL Development  
**Overall status:** `DATABASE SETUP COMPLETE — PARTIAL`

Operational database setup is complete and verified. The overall status remains PARTIAL because the configured database role has unnecessary `CREATE DATABASE` and `CREATE ROLE` privileges. Both apps rendered and reached the backend in an isolated browser; native Edge logged a hydration mismatch alongside extension-injected DOM attributes, and clean-browser console events were not available.

## A. Database Status

| Item | Result |
|---|---|
| Provider / environment | Aiven PostgreSQL, configured Development service |
| Server version | PostgreSQL 18.7 |
| Connectivity | PASS: `SELECT 1` succeeded |
| TLS | PASS: Aiven CA chain and server hostname verified; `rejectUnauthorized: true`; TLS 1.2 minimum |
| Migration | PASS: `0000_silky_vanisher.sql` applied and safely rerun |
| Application tables | Exactly 31 in `public` |
| Drizzle history | One migration journal row; no schema diff from `pnpm db:generate` |
| Overall | PARTIAL due to the role privilege finding and unobserved browser console/hydration |

The migration journal hash is `e6c20c1166cd91a0a9242df74144fc220e32b12b43c714eeb94e50d0771884ee`. The Aiven-managed `_avnadmin_monitor` schema was preserved. The migration added no unexpected public tables and contained no destructive `DROP` statements.

### TLS cause and final configuration

The reported `SELF_SIGNED_CERT_IN_CHAIN` failure occurred because the CA certificate was not available at the configured `backend/certs/aiven-ca.pem` path. The Aiven CA is now present there and validated as a CA certificate. A separate migration hazard was fixed at the same time: Drizzle Kit 0.31.11's `url` credential branch builds a `pg.Pool` from `connectionString` and ignores the separately supplied `ssl` object. `backend/drizzle.config.ts` now passes decoded connection fields together with the shared SSL options.

`DATABASE_SSL_CA_PATH=./certs/aiven-ca.pem` resolves from the backend package root from either workspace root or backend commands. Runtime PostgreSQL, Drizzle Kit, and database check scripts all use `backend/core/database/tls.ts`. The helper removes conflicting SSL query options only from the internal URI copy; the original value in the ignored `.env` is unchanged. TLS uses the Aiven CA, `rejectUnauthorized: true`, URI hostname as `servername`, Node's hostname verification, and TLS 1.2 minimum. No TLS bypass is present.

## B. Schema Verification

The live catalog reports 31 application tables, 45 valid foreign keys, 72 expected migration index names, 42 valid check constraints, and 32 primary/unique constraints. IDs, JSONB, `numeric(18,2)`, and `timestamptz` types were checked against the database. Drizzle history contains one applied migration.

| Group | Tables |
|---|---|
| Catalog (4) | `product_types`, `product_metadata`, `products`, `product_variants` |
| Categories (2) | `categories`, `product_categories` |
| Media (2) | `media_assets`, `product_media` |
| Cart and Order (4) | `carts`, `cart_items`, `orders`, `order_items` |
| Inventory (3) | `inventory_items`, `stock_reservations`, `stock_movements` |
| Payment (1) | `payments` |
| Production (1) | `production_jobs` |
| Identity and RBAC (9) | `users`, `user_credentials`, `user_auth_providers`, `refresh_tokens`, `auth_action_tokens`, `roles`, `permissions`, `user_roles`, `role_permissions` |
| Blog (2) | `blog_categories`, `blog_posts` |
| System (3) | `audit_logs`, `idempotency_records`, `integration_events` |
| **Total (31)** | |

The `drizzle` migration journal and `pgboss` internal tables are separate from the 31 business tables.

## C. pg-boss

`pg-boss` 12.38.2 started on Aiven Development and initialized its `pgboss` schema and 13 library-managed internal tables. The live check verified schema write permissions, created a uniquely named test queue, enqueued a job, registered a worker, processed a deliberate first-attempt failure and successful retry (`retryCount` 0 then 1), and accepted a duplicate enqueue idempotently. It deleted only its test queue/job, confirmed there were no test leftovers, and stopped both pg-boss instances and their pools. No extension or superuser setup was needed.

## D. Integration Tests

`pnpm db:test` passed three live PostgreSQL integration test cases. They used unique fixture identifiers and explicit cleanup.

- Catalog checks verified the exact table set, live FK/index/check/unique counts, types, and migration journal.
- Constraint checks exercised unique keys, composite foreign keys, invalid references, JSONB values, and stock/order quantity checks.
- Order snapshot tests retained product, variant, media, customization, and purchase data after fixture product changes.
- Payment provider-event uniqueness and production approval fields were verified. Reviewer authorization remains business-service work.
- Reservation, release, consumption, rollback, movement idempotency, and reserved-quantity bounds were checked using PostgreSQL transactions.
- Two actual PostgreSQL connections contended for inventory under row locking; only one competing reservation succeeded. A deliberate transaction failure rolled back its reservation and left the balance unchanged.
- `afterAll` cleanup removed only fixture rows and confirmed zero remaining fixture records.

These tests verify schema and database transaction primitives, not a production checkout or inventory business service. The default `pnpm test` run passed 22 source tests (19 backend, 3 shared frontend). Earlier reported totals of 21 and 24 are not reproducible from this checkout. Test discovery now excludes compiled `dist` output, and no source tests were removed for this task; the exact cause of historical count drift cannot be established from the current uncommitted repository.

## E. Commands Executed

| Command | Result |
|---|---|
| `pnpm install --frozen-lockfile` | PASS |
| `pnpm lint` | PASS |
| `pnpm typecheck` | PASS |
| `pnpm test` | PASS: 22 source tests |
| `pnpm build` | PASS: backend, Customer, and Admin |
| `pnpm db:check` | PASS: `SELECT 1`, PostgreSQL 18.7, verified TLS, pool closed; reported role flags |
| `pnpm db:inspect` | PASS: read-only pre/post catalog inspection; 31 tables, one journal row; no test fixture leftovers |
| `pnpm db:generate` | PASS: no schema changes |
| `pnpm db:migrate` | PASS: applied and rerun without duplicate objects |
| `pnpm db:test` | PASS: live constraints, transaction, concurrency, and cleanup tests |
| `pnpm pgboss:check` | PASS: start, worker, retry, idempotency, cleanup, shutdown |
| `pnpm db:app-check` | PASS: Fastify liveness/readiness, Swagger UI, OpenAPI JSON; pool closed on shutdown |
| `pnpm dev` + isolated browser smoke | PASS for render/API status: Customer and Admin both rendered at configured `localhost` origins and displayed “Backend đã phản hồi” |
| Native Edge hydration observation | FAIL in the extension-contaminated profile: Next.js logged a React hydration mismatch with extension-added attributes such as `bis_skin_checked` and `bis_register`; clean-browser hydration status remains NOT VERIFIED |

The live readiness endpoint returned 200 with PostgreSQL available. The unavailable-database 503 behavior is covered by a failing-database test; a live Aiven outage was not induced. Swagger UI and OpenAPI JSON returned 200; OpenAPI reported version 3.0.3.

## F. Files Changed

- Database/TLS: `backend/core/database/client.ts`, `backend/core/database/tls.ts`, `backend/drizzle.config.ts`.
- Queue port/adapter: `backend/core/contracts/queue.ts`, `backend/core/infrastructure/queue/pg-boss-adapter.ts`.
- Scripts: `backend/scripts/check-db.ts`, `backend/scripts/check-pgboss.ts`, `backend/scripts/check-app-db.ts`.
- Tests/configuration: `backend/test/database.integration.ts`, `backend/vitest.config.ts`, `backend/vitest.integration.config.ts`.
- Scripts: root `package.json` and `backend/package.json`.
- Documentation: `docs/backend/Bootstrap_Setup.md`, `docs/backend/Database_Physical_Design_v1.md`, `docs/backend/Database_Implementation_Report.md`, and this report.

`backend/.env` and `backend/certs/aiven-ca.pem` are ignored by Git. No database URI, password, token, or CA material was added to source, documentation, or command output. The initial migration file was applied but did not require modification.

The initial Git status showed the workspace files as untracked and the repository has no commit baseline. The list above records the files changed/added during this task from the working history; an exact before/after Git diff is unavailable. No files were staged, reset, or deleted.

## G. Remaining Issues

1. **Least privilege — unresolved.** `pnpm db:check` found the configured role is not a superuser, but has `CREATE DATABASE=true` and `CREATE ROLE=true`. Those privileges are not required by the application runtime. No role change was made because no replacement least-privilege credential is configured, and changing the active Aiven role or connection settings could disrupt the working setup. Provision and rotate a scoped runtime credential before claiming full security acceptance.
2. **Browser hydration/console — PARTIAL.** The isolated browser confirmed both apps render and call the backend. Native Edge logged a hydration mismatch alongside DOM attributes injected by extensions. The isolated browser did not expose console events, so a clean-profile hydration and console result remains unverified. An initial `127.0.0.1` request failed CORS because the app allowlist is configured for `localhost`; the successful smoke check used `localhost`.
3. **Cloudinary — NOT CONFIGURED.** Provider credentials are absent; this does not affect the database setup or builds.
4. **Business behavior — out of scope.** Checkout, payment gateway integration, inventory service lifecycle, production approval authorization, Category cycle prevention, authentication, and Shopify remain unimplemented. Database primitives do not prove those workflows.

No Production database was accessed. No business fixture rows remain. No tables were dropped or reset.

## H. Handover

On a new PostgreSQL development environment:

1. Install Node.js 22.18 or compatible Node 22, enable Corepack, then run `pnpm install --frozen-lockfile`.
2. Copy `backend/.env.example` to ignored `backend/.env`; set `DATABASE_URL` and `DATABASE_SSL_CA_PATH`. For a PostgreSQL provider with a private CA, place its CA at the configured path. Do not commit `.env` or CA material.
3. Run `pnpm db:check` and `pnpm db:inspect`. Verify the target/environment, server version, schema contents, permissions, and migration history before applying DDL.
4. Run `pnpm db:generate`, review the generated SQL, then run `pnpm db:migrate`. Do not use `drizzle-kit push` as the migration workflow.
5. Run `pnpm db:inspect`, `pnpm db:test`, `pnpm pgboss:check`, and `pnpm db:app-check`. Integration tests use scoped unique fixtures; scripts clean only their own smoke data.
6. Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build`.
7. Before application deployment, configure a least-privilege runtime role and rotate the connection secret. Do not use a migration/admin role as the long-running application credential.

The setup uses PostgreSQL protocol, Drizzle migrations, node-postgres TLS, and pg-boss library migrations; it does not require Aiven-specific APIs. For providers whose certificates chain to a public CA, set the appropriate trusted CA path rather than disabling certificate verification.
