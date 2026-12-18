# Project status

**Last reviewed:** 2026-12-18
**Evidence baseline:** `feature/cart-checkout-order-management` is the reviewed feature branch, based on `origin/dev` at `44d4e5de510cc1aecf11934a36095306b929dd53`. The reviewed changes are published to the feature branch only. No merge or push to `dev` has occurred. Render deployment remains pending Dashboard setup and exact-SHA verification.
**Status:** Source evidence, local implementation checks and dated deployment observations. This is not a full infrastructure or business acceptance certificate.

## Executive status

- POD commerce foundations and several commerce modules exist in source. Their tests and deployment evidence vary by feature.
- The last verified deployed Dev providers are Aiven PostgreSQL, Hostless API, Netlify Admin/Customer, Cloudinary, and GitHub Actions. The confirmed Supabase Dev database received the checked-in application schema, Admin/RBAC bootstrap, and restricted `pod_runtime` role on 2026-12-18. Runtime checks passed. The ignored local `backend/.env` now selects Supabase `pod_runtime`. A Render Blueprint draft is published on the feature branch. No Render deploy was manually initiated or verified. The Dashboard was unavailable, so a deployment triggered by pushing the feature branch to any pre-existing Render service cannot be ruled out.
- The owner-confirmed Dev direction remains Render Free, fresh Supabase PostgreSQL, and separate Cloudflare Workers for Admin and Customer, retaining Cloudinary and GitHub Actions. Supabase project `onthsnzokuzripifahpx` was verified through the Singapore Session Pooler at PostgreSQL 17.12. Migrations `0000`–`0003` are applied and verified. No Aiven data was copied.
- No Production infrastructure decision is included here. The root/backend documents' existing future VPS direction remains separate from this Dev target.
- Pre-existing untracked `.agents/`, `docs/reviews/`, and `skills-lock.json` were kept out of the feature-branch commits.

## Module status

| Module | Source status | Evidence and verification status | Known limits |
|---|---|---|---|
| Core and Backend API | **SOURCE IMPLEMENTED** | TypeBox routes, Fastify lifecycle, Drizzle repositories, TLS config and `/api/v1/health` plus `/api/v1/health/ready` are in source. Hostless last recorded deployment was ready on 2026-12-01 at `2df513db6a48f7fdc57142e9548abc8744a917f0`. | Current Hostless runtime and database readiness were not queried on 2026-12-17. |
| Identity and RBAC | **SOURCE IMPLEMENTED** | `backend/identity`, JWT/refresh-token code, permissions and Backend acceptance documents exist. | Full customer login, OAuth and role lifecycle acceptance is not established by this infrastructure review. |
| Catalog, Metadata, Product Types, Categories | **SOURCE IMPLEMENTED** | `backend/ecommerce/catalog`, schemas/routes and generated OpenAPI/types. The Catalog/Inventory V2 report records local checks and migration `0002` applied to Aiven Dev after approval. | Full current browser workflow and current live migration state were not rechecked. Product configuration completion remains feature-specific. |
| Inventory V2, Stock Movements and Reservations | **SOURCE IMPLEMENTED** | `backend/ecommerce/inventory` and database entities/migration `0002`. Historical report records partial acceptance. | Real PostgreSQL transaction/concurrency tests and full Admin/Customer acceptance remain incomplete. HELD stock expiry/worker is absent. |
| Product Media | **SOURCE IMPLEMENTED** | Core Cloudinary storage adapter, media API and reports under `docs/media/`. | Real uploads, private-original access and production artwork rendering are not established as accepted. |
| Guest Cart | **SOURCE IMPLEMENTED** | `backend/ecommerce/cart` and cart routes/tests/docs. | Customer BFF/API integration remains with the Customer owner. Guest expiry, authenticated cart merge and lost-cookie recovery are unresolved. |
| Checkout | **SOURCE IMPLEMENTED, CLOSED BY POLICY** | Quote/checkout source, idempotency and transaction code exist. Latest acceptance report documents `checkoutAvailable=false` and no payment methods. | COD/shipping/tax values, payment, cancellation and reservation-expiry policy need approval. Concurrent transaction behavior still requires real PostgreSQL testing. |
| Order Management | **SOURCE IMPLEMENTED** | Admin order routes, state transitions and ownership/permission rules exist in source and `docs/cart-checkout-orders/`. | Payment success/reconciliation, fulfillment, production, and complete browser/database acceptance are not established. Aiven's live `0003` state remains unknown. |
| Admin UI | **SOURCE IMPLEMENTED** | `frontend/admin` source includes a same-origin readiness route, bounded Admin-entry checks, configurable BFF timeouts and session-preserving transient error handling. GitHub run `49851918111` records a successful Netlify deployment of the prior base SHA on 2026-12-16. Local Admin tests/build and the unavailable-Backend browser state passed on 2026-12-18. | The browser check used an unavailable Backend. Full authentication and business-flow browser acceptance remains open. |
| Customer storefront | **SOURCE IMPLEMENTED, ACTIVE DEVELOPMENT** | `frontend/customer` source. GitHub run `49851918111` records a successful Netlify deployment of exact HEAD on 2026-12-16. | Customer code was not changed. There is no Customer BFF in the checked-out source. Current UI/API behavior is not independently browser verified here. |
| OpenAPI and shared frontend contracts | **SOURCE IMPLEMENTED** | Backend TypeBox/OpenAPI and `frontend/global` generated declarations. | Contract generation was not run during this task. |
| Queue foundation | **SOURCE IMPLEMENTED, NO BUSINESS HANDLERS** | `pg-boss` adapter and separate worker entrypoint exist. Worker emits a warning when registrations are empty. | Reservation expiry, order notifications, production jobs and continuous worker operation are not implemented. |

`docs/cart-checkout-orders/07-acceptance-review.md` records **NO-GO** for full checkout stabilization acceptance. Its PostgreSQL integration and broad business-flow browser checks remain **NOT RUN**. The 2026-12-18 local Admin readiness-state check is limited to the new unavailable/retry behavior and does not change that acceptance status.

## Current provider observations

| Provider | Most recent evidence observed | Current status |
|---|---|---|
| Netlify Admin | GitHub Actions run `49851918111`, attempt 4, exact SHA `44d4e5de510cc1aecf11934a36095306b929dd53`, published and ready on 2026-12-16. | **DEPLOYED at that date**. Current browser runtime is not independently verified. |
| Netlify Customer | Same workflow run and SHA, published and ready on 2026-12-16. | **DEPLOYED at that date**. Current browser runtime is not independently verified. |
| Hostless API | Run `46680959901` recorded service readiness at `2df513db6a48f7fdc57142e9548abc8744a917f0` on 2026-12-01. | Last-known deployment only. Current availability is **NOT VERIFIED**. |
| Render Dev API | `render.yaml` and reviewed source are on `feature/cart-checkout-order-management`. The proposed service uses Free Docker, Singapore, root context, `backend/Dockerfile`, auto-deploy off and `/api/v1/health` liveness. | **FEATURE BRANCH PUBLISHED; DASHBOARD SETUP PENDING**. No Render API credential/service ID or Dashboard inventory is available. Free/Singapore eligibility and service absence are unverified. Docker image build and provider checks remain NOT RUN. |
| Aiven Dev PostgreSQL | Latest historical version report identified PostgreSQL 18.7. Catalog report documents migration `0002` applied. | Live version, size, extensions, grants and migration ledger remain **NOT VERIFIED**. A prior read-only DBX listing failed DNS resolution before connecting. Aiven stays unchanged. Its live `0003` state is not required for fresh Supabase initialization. |
| Supabase Dev PostgreSQL | Confirmed project ref `onthsnzokuzripifahpx`, Singapore Session Pooler, port 5432, database `postgres`. Strict CA and hostname verification succeeded with TLS 1.3 from the operator and runtime clients. PostgreSQL is 17.12. Migrations `0000`–`0003` are applied. | Schema has 31 application tables, 107 indexes, 31 primary keys, 48 foreign keys, 1 unique constraint and 44 check constraints. Source table/column sets match. All four media constraints are validated. API-role table grants and their `postgres` future-table defaults were revoked. Admin/RBAC bootstrap contains one Admin, 17 permissions and 17 role-permission links. `pod_runtime` has CRUD on application tables and no elevated attributes or schema CREATE. No Catalog, Product, Inventory, Cart or Order records remain. `pg_stat_ssl` reports the Pooler-to-PostgreSQL session as unencrypted. Project SSL enforcement and Data API settings were not changed or independently verified. |
| Cloudinary | Configured in Backend env template and Core adapter. | Provider choice current. No upload test was run in this task. |
| GitHub Actions | Current `ci.yml` uses quality checks, per-provider deploy target policies, concurrency controls, exact-SHA verification and deploy readiness checks. | Workflow code is current in source. Future Render/Cloudflare jobs do not exist yet. |

The latest GitHub run links and full evidence trail are in [current-state assessment](deployment/infrastructure-migration/01-current-state-assessment.md).

## Local verification in this review

Local verification for the 2026-12-18 source changes passed as follows:

- Admin: all 39 Vitest tests passed; TypeScript typecheck and ESLint passed; `next build` passed on Next.js 16.4.6 with Turbopack.
- Backend: 103 unit tests across 18 files passed; TypeScript typecheck and ESLint passed. Supabase `db:check` and `db:app-check` passed as `pod_runtime` with `PG_POOL_MAX=3`. Readiness and liveness returned 200, OpenAPI and Swagger checks passed, and graceful shutdown closed the pool. A production-mode startup check returned ready and confirmed checkout options were unavailable with no payment methods. Checkout and cancellation policy flags remained false.
- PostgreSQL business integration: Catalog 1/1, Inventory 2/2, and Cart/Checkout/Orders 4/4 tests passed against Supabase with `pod_runtime` and strict TLS. Temporary fixtures were cleaned. The separate `database.integration.ts` suite was not run because it is Aiven-specific, expects PostgreSQL 18 and a pre-created pg-boss schema, and Aiven access was explicitly out of scope.
- Local browser: Admin displayed the unavailable-API state without a login redirect, exposed a retry action, completed six bounded readiness checks, and returned to the unavailable state. React inspection showed the expected error state. Axe reported zero violations, and the browser/Next.js error checks were empty. The local Backend was intentionally not running, so successful API connection and real authentication were not tested.
- Next.js `/_next/mcp` reported no compilation issues and listed the expected Admin routes.

The Supabase URI and CA were handled without printing secret values. The four migration hashes and journal timestamps match the remote Drizzle ledger. The 31 database tables and their columns match `applicationTables` in source. Admin bootstrap created one Admin account, and the existing permission seed synchronized 17 permissions and their role links. No Product, Inventory, Cart or Order data remains. The Catalog, Inventory and Commerce test fixtures were cleaned. `anon`, `authenticated` and `service_role` have no privileges on application tables and no default table grants for future `postgres`-owned public tables. All four constraints from migration `0001_media_path_configuration.sql` were manually validated on this empty target without editing the migration. Aiven was not contacted.

The local Backend build, lint, typecheck and all 103 unit tests passed. Supabase `db:check` and `db:app-check` passed as `pod_runtime` with `PG_POOL_MAX=3`. A compiled production-mode startup/readiness check and the 7 PostgreSQL business integration tests passed. A local instrumented process took about 4.5 seconds to listen, warm readiness was about 40 ms and RSS was about 226 MB. These are local-only observations, not Render measurements. The Docker image build was not run because the local Docker daemon was unavailable. No Render service, build log, liveness/readiness endpoint, authentication flow, cold-start, restart or recovery was tested.

## Known limitations and blockers

1. The project-level SSL enforcement setting and Data API exposure setting remain unverified and unchanged. The application-to-pooler leg uses strict CA and hostname verification. `pg_stat_ssl=false` shows that the Pooler-to-PostgreSQL leg is unencrypted. Review any enforcement change separately because it is a cloud setting and disconnects pooler clients when toggled. The API roles currently have no application-table privileges even though RLS is disabled.
2. Aiven's live `0003` ledger, size, extensions and data remain unverified. They do not block a fresh target because application data will not be copied. Do not alter or reset Aiven.
3. Supabase Free includes a 500 MB database-size quota, shared compute, no automatic backups and possible pausing after low activity. This Dev target starts empty. Agree on an appropriate way to recover its new Dev data before relying on it.
4. Current Drizzle configuration uses `DATABASE_URL` for both runtime and migration commands. Keep it simple by supplying the Supabase `postgres` URL only to an operator-run migration/bootstrap/seed process, then use `pod_runtime` in Render. A separate migration URL is not implemented.
5. The BFF now has independent, configurable request and readiness timeouts. Admin checks readiness on entry and retries only the read-only endpoint within a fixed limit. A backend timeout must preserve session cookies and must not cause automatic mutation retries.
6. Render Free sleep is accepted for Dev. No keep-alive traffic or paid Cron is planned. A Cloudflare scheduled liveness Worker is optional and requires measured benefit, current quota/cost review and explicit owner approval.
7. Cloudflare Workers Free has 10 ms CPU/request and 100,000 requests/day. Next.js `16.4.6` adapter compatibility, image behavior and runtime limits still need a controlled spike. Customer remains active parallel work and its source is unchanged.
8. Business gates remain open for checkout enablement, payment, shipping/tax, order cancellation, reservation expiry, production and fulfillment.

## Current priorities

Follow [the roadmap](ROADMAP.md). Local Supabase schema, Admin/RBAC bootstrap, role grants and Backend checks are complete. The reviewed source and Render configuration are published to `feature/cart-checkout-order-management`. Render service creation and deployment remain pending Dashboard inventory, Free/Singapore confirmation, service setup and provider-side exact-SHA verification. Keep Aiven untouched. Customer, CI/CD and payment work remain outside this phase.
