# Supabase fresh database initialization assessment

**Reviewed:** 2026-12-18
**Owner-confirmed target:** A new Supabase Free PostgreSQL project, Singapore if eligible. Supabase is database hosting only.
**Readiness:** Project ref `onthsnzokuzripifahpx` was verified through its Singapore Shared Session Pooler at PostgreSQL 17.12. Migrations `0000`–`0003`, Admin/RBAC bootstrap and restricted `pod_runtime` setup are verified. Aiven data transfer is **NOT REQUIRED** and is out of scope. The pooler-to-PostgreSQL TLS leg reports unencrypted. The exact project SSL-enforcement and Data API Dashboard settings were not independently verified, and neither was changed.

## Owner update and superseded assessment

The 2026-12-18 owner decision replaces the earlier Aiven-to-Supabase data-cutover plan. Dev does not need to retain Aiven data. Do not run `pg_dump`, `pg_restore`, logical replication, data reconciliation, an Aiven restore, or an Aiven reset. Aiven remains intact and its current DNS connectivity is not a prerequisite for initializing Supabase.

Historical Aiven observations remain useful only as records of the old environment. The 2026-12-17 DBX inventory attempt failed at DNS before connecting. Historical setup notes report PostgreSQL 18.7. A later acceptance report left live Aiven migration `0003` unverified. These facts do not block the fresh Supabase schema. The target has applied checked-in migrations `0000`–`0003` unchanged, with matching ledger hashes and timestamps. Future fresh targets must apply the same migrations without editing them.

## Application schema compatibility

The repository contains four versioned Drizzle SQL migrations and matching journal snapshots. Source uses ordinary PostgreSQL schemas, tables, indexes, foreign keys, checks, `JSONB`, `NUMERIC`, timestamps and text types. Checked-in application migrations contain no `CREATE EXTENSION` statement. On 2026-12-18, all four applied successfully to the confirmed PostgreSQL 17.12 target without modifying the migration files. Ledger hashes and timestamps matched the journal. The 31 application table and column sets matched `applicationTables` in source.

For future target initialization, confirm the project's exact PostgreSQL version and compare it with the SQL and snapshots in `backend/core/database/migrations/`. Do not infer the Supabase target version from historical Aiven data, and do not edit old migration files just to adapt the new database. If a migration fails on the exact target, stop and prepare a reviewed new migration or documented compatibility fix. Never use `drizzle-kit push`.

### Constraints declared `NOT VALID` in migration `0001`

`0001_media_path_configuration.sql` adds nullable target columns to `media_assets`, then declares four new constraints as `NOT VALID`. The migration does not record why. PostgreSQL skips checking existing rows when adding a `NOT VALID` constraint, while enforcing it for new or changed rows. A common reason is to defer the initial validation scan, but the repository does not confirm that this was the author's intent. Later `VALIDATE CONSTRAINT` scans existing rows and fails if any violate the rule. See the [PostgreSQL 17 `ALTER TABLE` reference](https://www.postgresql.org/docs/17/sql-altertable.html).

| Constraint | Rule and effect | Supabase target result |
|---|---|---|
| `media_assets_designed_target_ck` | Rows with `media_purpose = 'designed'` require `target_product_id`. New and updated rows are checked even before validation. | Validated successfully. |
| `media_assets_target_product_id_products_id_fk` | A non-null `target_product_id` must reference `products.id`. `ON DELETE RESTRICT` prevents deleting a referenced product. | Validated successfully. |
| `media_assets_target_variant_id_product_variants_id_fk` | A non-null `target_variant_id` must reference `product_variants.id`. `ON DELETE RESTRICT` prevents deleting a referenced variant. | Validated successfully. |
| `media_assets_target_variant_product_ck` | A non-null `target_variant_id` requires a non-null `target_product_id`. | Validated successfully. |

Before validation, the affected tables (`media_assets`, `products` and `product_variants`) contained zero rows. The seeded Admin/RBAC rows were outside the scope of these constraints. All four validations passed, and all four now report `convalidated=true`. No Catalog, Product, Inventory, Cart or Order data remains. The migration file remains unchanged and still declares `NOT VALID`, so another database initialized from these migrations needs the same post-migration validation step. No Aiven connection or check was performed, so its existing rows and validation outcome remain unknown.

The current application schema is in `public`. The `pg-boss` adapter is a separate worker foundation. It has no business handler registrations and is not required for this Dev phase. Do not provision the `pgboss` schema or a queue login now.

## Supabase Free constraints checked 2026-12-18

| Item | Published Free-plan behavior | Dev implication |
|---|---|---|
| Database quota | 500 MB database size per project | The target begins with schema only. Add product or demo records only when a test needs them. |
| Compute | Shared CPU and 500 MB RAM are listed for Free | Keep connection use small and observe latency during acceptance. |
| Egress | 5 GB uncached and 5 GB cached egress on current pricing | The Fastify API is the only application database client. Product images stay on Cloudinary. |
| Pausing | A Free project with low activity can pause after a week | Accept project wake-up as a Dev condition. Do not add artificial database traffic. |
| Backups | No automatic backups on Free | This phase does not copy old Aiven data. Before relying on new Dev records, agree whether they are disposable or need an owner-run export. |
| Region | Singapore appears in current region options | Confirm availability and immutable region selection before creating the project. |

Sources checked on 2026-12-18 include [Supabase pricing](https://supabase.com/pricing), [Free project pausing](https://supabase.com/docs/guides/platform/free-project-pausing), [free-plan backups](https://supabase.com/kb/faqs/platform/free-plan-backups), [regions](https://supabase.com/docs/guides/platform/regions), and [database-size limits](https://supabase.com/docs/guides/platform/database-size). The project's exact PostgreSQL version is verified below. Account eligibility and plan remain unverified.

## Connection mode and Backend settings

Keep Drizzle ORM, Drizzle Kit, `node-postgres`, `pg.Pool`, repository implementations, and transaction boundaries. Supabase Shared Session Pooler on port `5432` is the preferred Render runtime connection when IPv6 direct access is unverified. It accepts IPv4 and preserves session semantics for a persistent pool. Copy the complete host, port, database and username from the project Connect dialog. For a custom login through the shared pooler, the username includes the project reference.

Supabase documents the direct endpoint as IPv6-only on Free unless an IPv4 add-on is enabled. The shared Session Pooler is IPv4. Its current [connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) describes the different modes and endpoints. Do not compose the pooler hostname or username by hand.

The Backend requires strict TLS, CA validation, hostname matching and TLS 1.2. The operator and `pod_runtime` connections passed certificate and hostname verification with the exact project CA. Their negotiated client-to-pooler TLS was TLS 1.3. PostgreSQL `pg_stat_ssl` reported the pooler-to-PostgreSQL session as unencrypted. Supabase's [troubleshooting note](https://supabase.com/kb/troubleshooting/pg_stat_ssl-shows-ssl-false-when-connecting-via-the-connection-pooler-59edc3) explains that this occurs when project SSL enforcement is not enabled. For the shared pooler, [Postgres SSL enforcement](https://supabase.com/docs/guides/platform/ssl-enforcement) applies to both legs and toggling it disconnects pooler clients. The setting was not changed because this task did not authorize a cloud setting change. `DATABASE_SSL_CA_BASE64` is supported for the ephemeral Render container. The Aiven certificate path remains unchanged. Never disable certificate verification.

`PG_POOL_MAX` accepts 1–10 and currently defaults to 4. Use `3` as the initial Render Dev value. Measure actual pool wait and connection use before changing it. Keep the current connection and transaction timeouts unless measurements justify a reviewed adjustment.

`drizzle.config.ts` reuses `DATABASE_URL`. Do not add `DATABASE_MIGRATION_URL` or `DATABASE_DIRECT_URL` for this phase. Provide the `postgres` URL only to a controlled operator process for migration/bootstrap/seed. Render receives the `pod_runtime` URL only.

## Two-login-role model for this phase

Supabase's existing `postgres` login is the operator account for project setup, schema migrations, Admin bootstrap, permission seed, role provisioning and database administration. Never place its connection in Render's runtime environment, application logs, Worker bindings or client code.

Create one custom login, `pod_runtime`, for the Fastify API. Required grants should be restricted to the application database/schema and actual app tables:

- `LOGIN` and database `CONNECT`.
- Application schema `USAGE`, without schema `CREATE`.
- Required table `SELECT`, `INSERT`, `UPDATE` and `DELETE`.
- Sequence `USAGE`/`SELECT` only where the actual schema needs it.
- Default privileges for future application objects created by `postgres`.

Do not grant `SUPERUSER`, `CREATEDB`, `CREATEROLE`, unnecessary schema creation or privileges on unrelated Supabase-managed schemas. Preserve the existing Backend role safety guard. Verify the guard with `pod_runtime` because it disables Admin writes for elevated roles and when role inspection fails. Do not create `pod_migrator` or `pod_queue` in this phase.

If reviewed SQL is needed for `pod_runtime`, scope it only to `public` and the target database. Verify Supabase project defaults first. Avoid broad revokes in provider-managed schemas. The runtime role does not need ownership of Drizzle's migration ledger.

## Supabase Data API boundary

The application connects to PostgreSQL through Fastify. It does not use Supabase Auth, Supabase SDK, Storage, Realtime, Edge Functions or direct frontend database access. The Data API project setting was not independently checked. The unnecessary `anon`, `authenticated` and `service_role` table grants were revoked from the 31 current application tables and from future `public` tables created by `postgres`. Verification found no CRUD table privileges for those three roles and no matching default table grants. Their `public` schema `USAGE` remains, with no schema `CREATE`. RLS remains disabled on application tables, so keep the grants revoked unless Data API access is explicitly designed and secured. No provider-managed schema was changed. See [Securing the Data API](https://supabase.com/docs/guides/api/securing-your-api) and the [automatic-exposure change for new projects](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically).

## Fresh initialization sequence

1. Owner confirms the new Dev project, account Free eligibility, region and project identity in Supabase Dashboard. Keep Aiven untouched.
2. Record the target PostgreSQL version from project settings and confirm every checked-in Drizzle migration `0000`–`0003` supports it. No Aiven connection is needed.
3. Turn off the Supabase Data API and automatic application-table exposure if they are unused. Confirm the project's CA certificate and exact Session Pooler connection details.
4. Store the target CA using `DATABASE_SSL_CA_BASE64` for the Render container. Keep strict certificate and hostname verification enabled.
5. Use the existing `postgres` account only in a controlled operator environment. Run `pnpm --filter @pod/backend db:migrate` with target `DATABASE_URL` set to the new project's admin connection. Apply the versioned migrations in order. Do not run `drizzle-kit push`.
6. Verify Drizzle ledger entries `0000`–`0003`, expected tables, indexes, primary/foreign keys and constraints using the existing inspection tools and Supabase Dashboard. Save a safe summary without credentials or customer PII.
7. Inspect current `public` table grants. If the Data API is unused or its setting is unverified, revoke `anon`, `authenticated` and `service_role` privileges from current application tables and future tables created by `postgres`. Keep the revokes scoped to application tables.
8. Bootstrap the initial Admin account with `pnpm --filter @pod/backend admin:bootstrap` using `ADMIN_BOOTSTRAP_CONFIRM=CREATE_OR_UPDATE_ADMIN`, `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD` and current secret-handling rules.
9. Run `pnpm --filter @pod/backend admin:permissions:seed` with `ADMIN_PERMISSION_SEED_CONFIRM=SYNC_ADMIN_ROLE_PERMISSIONS` and a non-production operator `NODE_ENV`. The existing seed is idempotent. Do not run demo catalog seed unless a test requires it.
10. Create only `pod_runtime`, grant required application access and set default privileges for future app tables created by `postgres`. Do not expose the `postgres` secret to Render.
11. Set Render's `DATABASE_URL` to the `pod_runtime` Session Pooler connection, `PG_POOL_MAX=3`, and the exact TLS CA. Verify `current_user`, TLS, table access, Backend role safety guard and `/api/v1/health/ready`.
12. Run catalog/inventory/order reads, auth/RBAC checks and PostgreSQL transaction tests only against an explicitly permitted fresh Dev/test target. Add demo records only when needed. Record results and clean up only records created by that test.

The sequence uses existing scripts and current configuration. No additional migration credential or database-management abstraction is required.

## Readiness matrix

| Area | Current evidence | Required next proof | Status |
|---|---|---|---|
| Fresh application schema | PostgreSQL 17.12. Migrations `0000`–`0003` applied unchanged; ledger hashes and timestamps match. 31 tables and columns match source. 107 indexes, 31 primary keys, 48 foreign keys, 1 unique constraint and 44 check constraints. The four media constraints are validated. Only Admin/RBAC bootstrap rows remain. | Render runtime uses restricted `pod_runtime`. Current health/readiness are verified. | INITIALIZED AND VERIFIED |
| Aiven data migration | Owner confirmed no old Dev data is needed | None for target setup. Keep Aiven intact and do not export/reset it. | NOT REQUIRED |
| Aiven connectivity / historical `0003` | Prior DBX read-only attempt failed DNS before connection. Historical live ledger is unknown. | No action for fresh initialization. Preserve this as historical evidence only. | NOT A BLOCKER |
| Supabase project/account/version/region | Owner confirmed project ref `onthsnzokuzripifahpx`. The URI and TLS hostname identify the Singapore Session Pooler on port 5432. PostgreSQL 17.12 and fresh pre-migration state were confirmed with the exact CA. | Free-plan eligibility and the Data API exposure setting were not independently checked. | PROJECT AND DATABASE VERIFIED |
| Shared Session Pooler | Render runtime connects through the Singapore Session Pooler on port 5432. Application-to-pooler strict TLS and hostname verification pass. | Preserve the verified target configuration and monitor connection health. | RUNTIME VERIFIED |
| Runtime role | `pod_runtime` connects through the Session Pooler. Strict CA and hostname verification pass. Database CONNECT, schema USAGE and CRUD on all 31 application tables are present. It lacks schema CREATE, sequence grants and elevated role attributes. Future-table CRUD defaults are set for `postgres`-owned `public` tables. | Render deployment `dep-dcioe7qfngtc73eb8m40` uses this role; health/readiness passed. | VERIFIED |
| Supabase Data API and default grants | Fastify is the only application database client. `anon`, `authenticated` and `service_role` have no current application-table privileges and no matching future-table defaults. Application RLS remains disabled. | Keep the targeted revokes. Data API setting was not independently checked. | RESTRICTED |
| Bootstrap, permission seed and Admin credential recovery | One Admin account, one active Admin role, 17 permissions and 17 Admin role-permission links are present. On 2026-12-18, the owner-approved operator recovery updated the Admin password hash with Argon2id and revoked all five previously active refresh tokens; a read-only post-check found zero unrevoked refresh tokens. No ecommerce seed data remains. Stateless access JWTs may remain valid for up to 15 minutes. No credential values are recorded here. | Deployed login, refresh and logout passed browser verification. | BOOTSTRAPPED AND RECOVERED |
| TLS and pool settings | Runtime `db:check`, `db:app-check` and production-mode readiness passed with `PG_POOL_MAX=3`. Client-to-pooler TLS 1.3 is encrypted and verified. `pg_stat_ssl=false` reports an unencrypted pooler-to-PostgreSQL session. | Review project SSL enforcement separately. No cloud setting change was made. | RUNTIME VERIFIED, UPSTREAM TLS OPEN |
| Migration writes | The exact `pnpm --filter @pod/backend db:migrate` command applied all four migrations after the ephemeral operator URL explicitly required `sslmode=verify-full`. | No further migration is needed for this initialization. | APPLIED AND VERIFIED |

The operational sequence is in [the execution runbook](06-execution-and-cutover-runbook.md). Overall provider readiness remains in [the final readiness report](08-final-readiness-report.md).
