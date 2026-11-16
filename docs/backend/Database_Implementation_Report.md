# Database Implementation Phase 01

**Trạng thái:** `DATABASE SETUP COMPLETE — PARTIAL` (Aiven Development, 2026-11-16)

Phase này khai báo đúng 31 bảng theo `Database_Physical_Design_v1.md`. Migration đã được apply và kiểm tra trên Aiven Development PostgreSQL 18.7. Không bổ sung business CRUD, API hoặc UI. Các PostgreSQL integration tests dùng fixture IDs duy nhất và xác nhận cleanup. Phần vận hành DB đã đạt; trạng thái tổng thể là PARTIAL vì credential đang cấu hình có quyền `CREATE DATABASE` và `CREATE ROLE` không cần cho runtime, còn browser console/hydration chưa được xác minh trực tiếp.

## 1. Schema đã triển khai

| Nhóm | Số bảng | Bảng |
|---|---:|---|
| Product Catalog | 4 | `product_types`, `product_metadata`, `products`, `product_variants` |
| Categories | 2 | `categories`, `product_categories` |
| Media | 2 | `media_assets`, `product_media` |
| Cart & Order | 4 | `carts`, `cart_items`, `orders`, `order_items` |
| Inventory | 3 | `inventory_items`, `stock_reservations`, `stock_movements` |
| Payment | 1 | `payments` |
| Production | 1 | `production_jobs` |
| Identity & RBAC | 9 | `users`, `user_credentials`, `user_auth_providers`, `refresh_tokens`, `auth_action_tokens`, `roles`, `permissions`, `user_roles`, `role_permissions` |
| Blog | 2 | `blog_categories`, `blog_posts` |
| System | 3 | `audit_logs`, `idempotency_records`, `integration_events` |
| **Tổng** | **31** | |

## 2. Schema files và migration

- [tables.ts](../../backend/core/database/schema/tables.ts): 31 PostgreSQL table definitions, native types, defaults, FKs, unique constraints/indexes, partial indexes, and checks.
- [relations.ts](../../backend/core/database/schema/relations.ts): Drizzle relation metadata for relational queries. Foreign keys remain explicit in `tables.ts` and SQL.
- [index.ts](../../backend/core/database/schema/index.ts): schema exports and the explicit 31-table allowlist used by schema-scope tests; Drizzle Kit discovers the exported table definitions.
- [shared.ts](../../backend/core/database/schema/shared.ts): recursive TypeBox JSONB validation and `timestamptz` timestamp helpers.
- [entity-id.ts](../../backend/core/ids/entity-id.ts): Core allowlist of 27 entity prefixes and CSPRNG Base58 suffix generation (18 characters).
- [variant-key.ts](../../backend/core/shared/variant-key.ts): canonical JSON key ordering and SHA-256 Variant-key generation.
- [0000_silky_vanisher.sql](../../backend/core/database/migrations/0000_silky_vanisher.sql): initial generated PostgreSQL migration.
- [0000_snapshot.json](../../backend/core/database/migrations/meta/0000_snapshot.json) and [_journal.json](../../backend/core/database/migrations/meta/_journal.json): Drizzle migration metadata.
- [database-schema.test.ts](../../backend/test/database-schema.test.ts): ID, JSONB, Variant-key, schema-integrity, and generated-migration checks.
- [database.integration.ts](../../backend/test/database.integration.ts): live PostgreSQL catalog, constraints, transactions, concurrency, snapshot, event idempotency, approval-field, and cleanup checks.
- [check-pgboss.ts](../../backend/scripts/check-pgboss.ts): official pg-boss startup, worker, retry/idempotency, and unique queue/job cleanup check.
- [check-app-db.ts](../../backend/scripts/check-app-db.ts): live Fastify health/readiness, Swagger/OpenAPI, pool, and graceful-shutdown check.
- [inspect-db.ts](../../backend/scripts/inspect-db.ts): read-only database catalog and migration-history inspection.
- [vitest.config.ts](../../backend/vitest.config.ts) and [package.json](../../backend/package.json): backend tests are scoped to TypeScript source tests so a production build's `dist` output is not discovered as a duplicate suite.
- [Database_Physical_Design_v1.md](Database_Physical_Design_v1.md): status records the applied and verified Development migration.
- [Bootstrap_Setup.md](Bootstrap_Setup.md): TLS, migration, pg-boss, and runtime verification workflow/status.

Generated DDL reconciles to:

- 31 `CREATE TABLE` statements.
- 45 actual PostgreSQL foreign keys, including the composite `(product_id, variant_id)` to `(product_id, id)` Product/Variant media constraint.
- 72 `CREATE INDEX` statements, including partial unique indexes for active carts, primary categories/media, default variants, and successful payments.
- 42 PostgreSQL `CHECK` constraints.
- 0 `DROP TABLE`, `DROP INDEX`, or `DROP SCHEMA` statements.

The Product/Variant composite FK references a named inline `UNIQUE(product_id, id)` constraint. This is present in the table definition before Drizzle adds foreign keys, avoiding a missing referenced-key error on a clean database.

## 3. Integrity decisions and remaining service rules

- IDs are generated in Core with a controlled entity-prefix allowlist. Pure link tables use composite primary keys; `user_credentials` uses `user_id` as its primary key.
- Money columns use `numeric(18,2)` in string mode. All persisted timestamps use PostgreSQL `timestamptz`; creation/update timestamps default to `now()` where present.
- Product metadata, options, print configuration, customizations, and order snapshots use JSONB. The shared TypeBox validator rejects non-JSON values and non-object roots for object-backed fields. Product metadata code/value semantics remain a Core/use-case validation responsibility because the JSONB structures deliberately have no FK.
- The optional `UNIQUE(user_id, provider)` on `user_auth_providers` was not added. The approved design labels it optional; keeping only the required unique provider subject avoids imposing a one-account-per-provider rule.
- `categories` has an FK and a check against direct self-parenting. Longer hierarchy cycles cannot be guaranteed by a row-local CHECK; the category write service must prevent them with a recursive check in its transaction ([PostgreSQL constraint rules](https://www.postgresql.org/docs/current/ddl-constraints.html)).
- Inventory row checks enforce `0 <= reserved_qty <= on_hand_qty`. Database integration tests exercised guarded reserve/release/consume SQL with rollback and separate-connection contention. The application inventory service and its business lifecycle are not implemented here.
- Order items keep price, media references, customization, and a product/variant/configuration JSON snapshot. The snapshot has no FK to mutable product metadata. Order/payment/reservation/media history references use restrictive delete behavior.
- Production jobs require `approved_by` and `approved_at` before `READY`, `IN_PROGRESS`, or `COMPLETED`. Authorization and the human approval workflow remain service responsibilities.

## 4. Verification

| Check | Result | Evidence |
|---|---|---|
| `pnpm lint` | PASS | Root ESLint command completed. |
| `pnpm typecheck` | PASS | Backend and all frontend workspace typechecks completed. |
| `pnpm test` | PASS | 22 source tests passed: 19 backend and 3 shared frontend tests. |
| `pnpm build` | PASS | Backend TypeScript build and Customer/Admin Next.js production builds completed. |
| `pnpm db:generate` | PASS | Drizzle Kit reports no schema changes after the initial migration. |
| `pnpm db:migrate` | PASS | Migration applied and rerun; one journal row and one copy of each application table remain. |
| `pnpm db:check` | PASS | `SELECT 1`; PostgreSQL 18.7; strict Aiven CA/hostname TLS verified; role elevation flags are reported without identity or secrets. |
| Live catalog verification | PASS | 31 application tables, 45 validated FKs, 72 migration indexes, 42 validated checks, 32 PK/unique constraints, one migration journal row. |
| `pnpm db:test` | PASS | Three live PostgreSQL integration tests cover constraints, transactions, snapshots, event idempotency, approval fields, two-session inventory concurrency, and fixture cleanup. |
| `pnpm pgboss:check` | PASS | pg-boss created 13 internal tables, retried and completed a job, accepted duplicate enqueue idempotently, and removed the smoke queue/job. |
| `pnpm db:app-check` | PASS | Live liveness/readiness, Swagger UI, and OpenAPI returned 200; the DB pool closed on graceful shutdown. |
| Customer/Admin browser smoke | PASS for render/API; hydration FAIL in native Edge, clean-browser status NOT VERIFIED | Isolated browser rendered both apps and showed live backend status. Native Edge logged a React hydration mismatch alongside extension-added attributes (`bis_skin_checked`, `bis_register`). Isolated browser console events were unavailable. |
| Test-count reconciliation | PASS with note | Current `pnpm test` reproducibly runs 22 source tests (19 backend, 3 shared frontend). The earlier 21/24 totals are not reproducible from this checkout; test discovery excludes compiled `dist` output, and no source tests were removed for this task. The exact cause of the historical count drift cannot be established from the current uncommitted repository. |

The live catalog confirms a dedicated `pgboss` schema with library-managed internal tables. Cloudinary credentials are absent, so Cloudinary remains **NOT CONFIGURED**; this does not affect database setup or builds. `db:inspect` preserves the Aiven-managed `_avnadmin_monitor` schema; the migration added no unexpected public tables or destructive DDL. Customer and Admin were opened in an isolated browser using `localhost`, which matches the CORS allowlist; both displayed the live backend status. Native Edge logged a hydration mismatch with extension-added DOM attributes. Clean-browser hydration and console status remain **NOT VERIFIED**.

## 5. Review gate and blockers

The migration and pg-boss initialization are applied to the configured Aiven Development database, not Production. The Drizzle runner uses strict TLS credentials that preserve the CA and hostname checks. Drizzle Kit's `url` credential branch had ignored the separate `ssl` object; its config now passes parsed connection fields and the strict SSL object.

Operational database setup is **PASS**, but the overall result is **PARTIAL**. `pnpm db:check` found the configured role is not a superuser but has `CREATE DATABASE=true` and `CREATE ROLE=true`; those privileges are unnecessary for the application runtime. No privileges or credentials were changed because there is no separate least-privilege runtime credential configured, and changing the active Aiven role could disrupt the setup. Provision and rotate a runtime credential with only required database/schema rights before claiming full least-privilege completion.

The original TLS failure was caused by the Aiven CA certificate missing from the configured `backend/certs/aiven-ca.pem` location. In addition, Drizzle Kit 0.31.11's `url` credential path ignored the separately supplied `ssl` object; `backend/drizzle.config.ts` now supplies parsed connection fields and the same strict TLS options as runtime. The shared TLS helper verifies the CA chain and hostname with `rejectUnauthorized: true`; no bypass is used.

Production-approval authorization, payment gateway integration, catalog/checkout workflows, and multi-row Category-cycle prevention remain service-level work. The reservation/release/consumption checks exercise database transaction primitives, not a business service. Browser render/API checks passed; hydration failed in the extension-contaminated native Edge profile, and clean-browser hydration/console status remains **NOT VERIFIED**. Cloudinary is **NOT CONFIGURED**. No Production database was touched. See [Database Setup Final Report](Database_Setup_Final_Report.md) for the command log and handover.
