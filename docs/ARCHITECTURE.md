# POD Commerce architecture

**Last reviewed:** 2026-12-18
**Evidence baseline:** reviewed Backend TLS inspection, Admin BFF/configuration and knowledge updates are published to `feature/cart-checkout-order-management`, based on `origin/dev` at `44d4e5de510cc1aecf11934a36095306b929dd53`. No merge or push to `dev` has occurred.
**Status:** AS-IS deployments remain separate from the confirmed Dev target. Supabase schema, Admin/RBAC bootstrap, runtime-role provisioning and local Backend checks are verified. Render configuration is prepared locally. Render service creation and Worker deployment remain pending.

## System shape

The repository is a pnpm monorepo. Its Backend is a Core-Centric Modular Monolith with separate HTTP API and potential worker entrypoints. Admin and Customer are separate Next.js App Router applications. Shared API types are generated from the Backend's TypeBox/OpenAPI contracts.

```mermaid
flowchart TB
  subgraph repo[GitHub repository and pnpm workspace]
    api[Fastify API and Core]
    admin[Next.js Admin]
    customer[Next.js Customer]
    shared[Generated OpenAPI types]
    worker[Separate pg-boss worker entrypoint]
    api --> shared
    admin --> shared
    customer --> shared
  end
  subgraph current[Current Dev providers, last evidenced deployments]
    gh[GitHub Actions]
    netlify[Netlify Admin and Customer]
    hostless[Hostless API]
    aiven[Aiven PostgreSQL]
    cloudinary[Cloudinary]
    gh --> netlify
    gh --> hostless
    netlify --> hostless
    hostless --> aiven
    hostless --> cloudinary
  end
  subgraph target[Owner-confirmed Dev target, Supabase schema initialized]
    gha[GitHub Actions]
    cfadmin[Cloudflare Workers Admin]
    cfcustomer[Cloudflare Workers Customer]
    render[Render Free Docker Web Service]
    supa[Supabase Free PostgreSQL]
    cfadmin --> render
    cfcustomer --> render
    render --> supa
    render --> cloudinary2[Cloudinary retained]
    gha --> cfadmin
    gha --> cfcustomer
    gha --> render
  end
```

## Backend module boundaries

| Concern | Ownership and evidence | Key limits |
|---|---|---|
| Core | PostgreSQL schemas, repositories, transactions, identifier generation, infrastructure contracts and adapters under `backend/core`. | Core does not own commerce use cases. Business modules do not import Drizzle, `pg`, Cloudinary SDK, or pg-boss internals. |
| Identity and access | `backend/identity` owns credentials, JWT and refresh-token flows, RBAC and permission enforcement. | Customer Auth end-to-end acceptance is not complete. JWT signing remains application-owned. |
| Catalog | `backend/ecommerce/catalog` owns metadata, Product Types, categories, products, variants and Product Media use cases. | Public contracts derive from TypeBox routes. Print-production output is outside current capability. |
| Inventory | `backend/ecommerce/inventory` owns inventory items, stock movements, reservations, aggregate validation and concurrency rules. | Reservation expiry policy and worker are absent. Real PostgreSQL concurrency tests remain required. |
| Media | `backend/media-storage` and Core storage adapter use Cloudinary. | Public product assets and private customer originals have different access requirements. No artwork renderer is established. |
| Cart, checkout, orders | `backend/ecommerce/cart`, `checkout`, `orders`, and `cart-checkout-orders` coordinate guest cart, checkout quote, order transitions, idempotency and inventory use cases. | Checkout is currently fail-closed in the latest acceptance report. No payment success or shipment is implied by order creation. |
| Queue | Core `pg-boss` adapter, event manager, and `backend/src/worker.ts`. | Queue foundation exists. Worker business registrations are empty, so no expiry/notification/production handler is operational. |
| Admin | `frontend/admin` contains the task-focused UI and same-origin `/api/v1` proxy. | BFF exposes the existing public readiness check, uses separate configurable request/readiness timeouts, retries readiness a bounded number of times on Admin entry, and preserves cookies on temporary refresh failures. Local browser/auth acceptance remains separate. |
| Customer | `frontend/customer` is the public storefront. It performs server-side catalog fetches and contains active product presentation work. | There is no Customer API BFF route in the checked-out source. Customer owner controls its implementation. Guest cart/order integration requirements are in [CUSTOMER_API_INTEGRATION.md](cart-checkout-orders/CUSTOMER_API_INTEGRATION.md). |
| Shared API contract | `backend/openapi.json` and `frontend/global/src/api/schema.d.ts` provide generated contract types. | Do not hand-author a duplicate DTO or point a frontend at the database. |

## Request and data flow

### Current AS-IS request flow

1. Admin checks `/api/v1/health/ready` through its same-origin BFF before session verification. The BFF calls the existing Fastify readiness route with `ADMIN_BFF_READINESS_TIMEOUT_MS`. The Admin retries only this GET up to six times with a two-second delay. Other requests use `ADMIN_BFF_UPSTREAM_TIMEOUT_MS`, default 10 seconds. Both settings are server-side and no-store is preserved.
2. Normal Admin API requests pass through the same-origin BFF. It validates Origin/CSRF, forwards only approved headers, preserves the original request body and relevant `Idempotency-Key`, and relays safe response headers. It does not automatically retry a mutation after a network timeout.
3. Customer pages fetch catalog data server-side using `NEXT_PUBLIC_API_BASE_URL`. Customer source remains with its active owner. Define server runtime binding behavior during a future Cloudflare spike.
4. Fastify authenticates customer/Admin requests, enforces RBAC/ownership and business policy, and accesses PostgreSQL through Core `pg`/Drizzle repositories.
5. Fastify uses Cloudinary through the Core storage adapter. Frontend image references point to configured remote image hosts.
6. TypeBox routes generate OpenAPI. The shared frontend package carries generated types.

### Proposed target flow

Admin and Customer Workers are planned to route API work to the Render Fastify service over HTTPS. Admin keeps its BFF boundary. Customer API integration remains a handoff to its active owner. The confirmed Supabase project ref `onthsnzokuzripifahpx` reports PostgreSQL 17.12 through the Singapore Session Pooler. Migrations `0000`–`0003` are applied, and the verified 31-table/column schema matches Backend source. The application-to-pooler connection passed strict CA and hostname verification. Admin/RBAC bootstrap and `pod_runtime` are verified. Render and Workers remain pending. No Aiven data is copied. Fastify remains the authority for auth, RBAC, data ownership, checkout, inventory, orders and media authorization. Cloudinary remains unchanged.

The target diagram is a proposal and does not confirm provider resources, hostnames, DNS, bindings, grants, or successful network paths.

## Infrastructure state

| Environment concern | AS-IS, source and latest dated evidence | Confirmed target | Status |
|---|---|---|---|
| Backend | Hostless Docker service. Last recorded exact deployment was 2026-12-01 at `2df513db6a48f7fdc57142e9548abc8744a917f0`. | Reviewed source and local `render.yaml` draft are on `feature/cart-checkout-order-management`. The proposed Render Free Web Service uses repository-root Docker context, `backend/Dockerfile`, auto-deploy off and `/api/v1/health` liveness, preferably Singapore if available. | **FEATURE BRANCH PUBLISHED; DASHBOARD SETUP PENDING**. Free/Singapore eligibility, service inventory and Dashboard/API access remain unverified. |
| Database | Aiven PostgreSQL Dev remains the current provider. Its live `0003` state is unknown. | Owner-confirmed Supabase project ref `onthsnzokuzripifahpx`, Singapore Session Pooler. PostgreSQL 17.12. All four source migrations are applied. | **SCHEMA AND RUNTIME VERIFIED**. Ledger hashes/timestamps and source table/column sets match. Admin/RBAC rows are present. No ecommerce demo data remains. `pod_runtime` uses strict client TLS and has least-privilege table access. `pg_stat_ssl` reports the pooler's upstream session as unencrypted. No project SSL setting was changed. Aiven data is not required. |
| Admin/Customer | Netlify. GitHub run 49851918111 records exact `44d4e5d...` deployments on 2026-12-16. | Separate Cloudflare Workers. | **PENDING MIGRATION**, compatibility proof required |
| Media | Cloudinary | Cloudinary | Current and target provider |
| CI/CD | GitHub Actions with Hostless and Netlify selection, exact-SHA verification | GitHub Actions deploying exact commit to Render and two Workers | Workflow change pending |

For current deployment details and limitations, see [current-state assessment](deployment/infrastructure-migration/01-current-state-assessment.md). For each target decision and evidence, see [ADR-001](decisions/ADR-001-dev-infrastructure-migration.md).

## Data boundaries and roles

- Application tables are in PostgreSQL `public` per checked-in migrations. Supabase verification found 31 source-matching tables, 107 indexes, 31 primary keys, 48 foreign keys, 1 unique constraint and 44 check constraints. The `drizzle.__drizzle_migrations` ledger has matching entries for all four migrations. The Admin/RBAC bootstrap is the only retained application data. Catalog, Product, Inventory, Cart and Order test fixtures were removed. All four media constraints are validated on this target.
- Dev database logins are Supabase `postgres` for operator setup/migrations/bootstrap/permission seed/role provisioning and restricted `pod_runtime` for Fastify. `pod_runtime` is not superuser and lacks `CREATEDB`, `CREATEROLE`, schema `CREATE` and role memberships. The Backend role safety check and production-mode startup passed with this role.
- Current source reads `DATABASE_URL`, `QUEUE_DATABASE_URL`, `PG_POOL_MAX`, `DATABASE_SSL_CA_PATH`, and `DATABASE_SSL_CA_BASE64`. Current Drizzle configuration uses `DATABASE_URL` for migrations. The ignored local `backend/.env` now selects the Supabase `pod_runtime` Session Pooler URL, the exact project CA path and `PG_POOL_MAX=3`. Separate operator-only values remain local. Do not print or copy them to Render. The database inspection verifies the application's TLS socket and separately reports PostgreSQL's `pg_stat_ssl` view, which reflects the pooler's upstream leg. Client-to-pooler TLS passed strict CA and hostname verification. The pooler-to-PostgreSQL leg reports unencrypted. The cloud SSL enforcement setting was not changed. Use the `postgres` URL only for authorized operator-run migration/bootstrap/seed commands, and set Render's `DATABASE_URL` only to `pod_runtime`. No `pod_migrator` or `pod_queue` is needed for this phase. `DATABASE_DIRECT_URL` remains unused by source.
- The Supabase API roles `anon`, `authenticated` and `service_role` have no CRUD access to the 31 current public application tables and no matching future-table defaults for `postgres`-owned public tables. They retain schema `USAGE` and lack schema `CREATE`. The application uses Fastify and the Data API setting is unverified. RLS remains disabled on application tables, so keep the targeted grants revoked unless Data API access is explicitly designed and secured. Do not revoke privileges in provider-managed schemas or add Supabase Auth, SDK data access, Storage, Realtime, Edge Functions, Workers Backend, D1, R2, or Hono in this phase.
- Apply checked-in migration files `0000` through `0003` in order without editing them or using `drizzle-kit push`. No Aiven rows or backup/restore workflow is part of fresh initialization. Do not reset or delete Aiven.
- Start with `PG_POOL_MAX=3` for the single Render API instance, subject to observed pool wait and connection usage. Source default remains 4 and accepts values from 1 to 10.

## Availability, cache and security boundaries

- Render Free sleeps after 15 minutes without inbound traffic, takes about one minute to wake, can restart, has ephemeral local storage, 0.1 CPU and 512 MB RAM. This sleep is accepted for Dev. Admin uses bounded on-demand readiness retries, with no persistent keep-alive traffic. Preserve Cloudinary as persistent media storage.
- Supabase Free can pause after a week of low activity, has 500 MB DB storage, shared CPU and no automatic backups. Use a verified operator backup and monitor quota. It does not provide Production SLA.
- Cloudflare Workers Free limits CPU to 10 ms/request and shared account traffic to 100,000 requests/day. Next.js rendering, authentication, remote API fetch behavior and images need per-app compatibility checks.
- Do not cache authenticated Admin responses or guest-specific cart/order responses in shared caches. Preserve `no-store`, cookie scope, Origin/CSRF and idempotency behavior.
- Workers Free is not an appropriate place for a continuously running pg-boss worker. No business handlers exist today. Defer worker deployment until handlers and a funded/approved always-on runtime exist.
- An independent Cloudflare Cron Trigger for liveness is optional and inactive. Consider it only after cold-start measurement and a current policy/quota/instance-hours/cost review, with explicit owner approval. It may call only a public lightweight liveness endpoint and must not create data or business mutations.

## Source-to-implementation anchors

- Workspace and versions: `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`.
- Backend runtime and lifecycle: `backend/src/main.ts`, `backend/src/app.ts`, `backend/src/worker.ts`, `backend/Dockerfile`.
- Database transport: `backend/src/config.ts`, `backend/core/database/client.ts`, `backend/core/database/tls.ts`, `backend/drizzle.config.ts`.
- Database schema and migration journal: `backend/core/database/schema/tables.ts`, `backend/core/database/migrations/`.
- API contract: `backend/openapi.json`, `frontend/global/src/api/schema.d.ts`.
- Admin BFF: `frontend/admin/src/app/api/v1/[...path]/route.ts`.
- Admin readiness retry: `frontend/admin/src/lib/backend-readiness.ts`.
- Customer catalog fetch: `frontend/customer/src/lib/catalog.ts`.
- Deployment policy: `.github/workflows/ci.yml`, `.github/scripts/`.

Admin BFF readiness/session recovery and provider-neutral TLS diagnostics are published on the feature branch. The Supabase Dev database was initialized and its runtime access verified. The local Render Blueprint draft was not synced by this operator. No Render or Worker resource was created by this operator, and no provider cutover was verified. Render Dashboard access was unavailable, so an automatic deployment triggered by the feature-branch push cannot be ruled out. The remote `dev` branch remains unchanged. See [project status](PROJECT_STATUS.md) and [roadmap](ROADMAP.md) for verification state and sequencing.
