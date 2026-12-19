# POD Commerce architecture

**Last reviewed:** 2026-12-19
**Evidence baseline:** Render deployment `dep-dcioe7qfngtc73eb8m40` is live on source SHA `2a5c54bd5a928f7e0fa5969a4e34b0e454cc4ad0`. Admin deployment `378a9527-ae01-42fc-9a38-feffaf72c354` / version `6cd04059-7ddd-4bbc-83bc-ad6d8b8d0a86` is on SHA `2a5c54bd5a928f7e0fa5969a4e34b0e454cc4ad0`. Customer deployment `2b0e3850-3382-47a6-be42-78fa6bc40ede` / version `3d45f052-c34e-4e1e-bc90-87cc36983ee0` is on SHA `dbf2d5f93a44a339d0c5e0ef15bdfaef4b4d6032`. GitHub Actions verifiers recorded matching source metadata and active 100% traffic.
**Status:** **DEV_READY_WITH_LIMITATIONS.** GitHub Actions run #46 passed Render and Admin deploy jobs, including exact-SHA, health/readiness and active Worker metadata checks, but the overall run failed at the earlier Customer checkout smoke assertion. Run #49 completed successfully for Customer deployment, active-version verification and smoke. A direct read-only smoke on 2026-12-19 also passed Render health/readiness, all 14 Customer routes, preview-only checkout safety and hero image delivery. Exact-origin CORS passed for Admin and Customer, and an untrusted origin received no allow-origin header. Customer authentication, durable guest cart, real order/checkout, product-detail data and full browser commerce acceptance remain incomplete. Current-version Admin browser acceptance and independently verifiable Worker resource-limit telemetry remain open. Extended cold-start optimization is backlog, not a blocker. Hostless, Netlify and Aiven remain intact.

Phase 4 adds Mock Payment and Mock Shipment API source, with generated migration `0004`. The migration and Admin permission seed remain unapplied, the new source has not yet been verified in the current cloud runtime, and both flags default off. Shipment creation retains the Production Management approval and consumed-reservation gate. See [the Phase 4 implementation summary](mock-payment-shipment/06-implementation-summary.md).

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
  subgraph current[Current deployed Dev infrastructure]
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
  subgraph rollback[Legacy providers retained for rollback]
    netlify[Netlify Admin and Customer]
    hostless[Hostless API]
    aiven[Aiven PostgreSQL]
    netlify --> hostless
    hostless --> aiven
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
| Cart, checkout, orders | `backend/ecommerce/cart`, `checkout`, `orders`, and `cart-checkout-orders` coordinate guest cart, checkout quote, order transitions, idempotency and inventory use cases. | The verified cloud checkout remains fail-closed. Source supports feature-gated Mock Payment. A payment success does not confirm an order or release/consume inventory. |
| Payment and shipment | `backend/ecommerce/payments` and `backend/ecommerce/shipments` own Dev Mock Provider contracts, event processing, event history, and shipment transitions. | Migration `0004`, role grants, permission seed, CI and runtime acceptance remain pending. Shipment creation is blocked until existing production evidence and consumed reservations meet the gate. |
| Queue | Core `pg-boss` adapter, event manager, and `backend/src/worker.ts`. | Queue foundation exists. Worker business registrations are empty, so no expiry/notification/production handler is operational. |
| Admin | `frontend/admin` contains the task-focused UI and same-origin `/api/v1` proxy. | BFF exposes the existing public readiness check, uses separate configurable request/readiness timeouts, retries readiness a bounded number of times on Admin entry, and preserves cookies on temporary refresh failures. The login page renders as `POST /login` with controls disabled until React hydration, then uses the existing JSON BFF flow. Three fake-credential regression tests and live Worker checks passed. There is no self-service password recovery handler. The operator recovery utility uses Argon2id and revokes refresh tokens after an approved password change; stateless access tokens may remain valid up to 15 minutes. The Dev Admin password was changed and five refresh tokens revoked. |
| Customer | `frontend/customer` is the public storefront. It performs server-side catalog fetches and contains active product presentation work. | The source uses `NEXT_PUBLIC_API_BASE_URL` for server-side catalog reads and `NEXT_PUBLIC_SITE_URL` for canonical product metadata. Vinext/Cloudflare Worker `web-lot-chuot-customer-dev` is deployed and current HTTP smoke passed. No Customer BFF, guest-cart cookie/session, or real checkout integration exists in source. Cart/account/order content remains preview/localStorage behavior and checkout is fail-closed. Full browser commerce acceptance is open. |
| Shared API contract | `backend/openapi.json` and `frontend/global/src/api/schema.d.ts` provide generated contract types. | Do not hand-author a duplicate DTO or point a frontend at the database. |

## Request and data flow

### Current AS-IS request flow

1. Admin checks `/api/v1/health/ready` through its same-origin BFF before session verification. The BFF calls the existing Fastify readiness route with `ADMIN_BFF_READINESS_TIMEOUT_MS`. The Admin retries only this GET up to six times with a two-second delay. Other requests use `ADMIN_BFF_UPSTREAM_TIMEOUT_MS`, default 10 seconds. Both settings are server-side and no-store is preserved.
2. Normal Admin API requests pass through the same-origin BFF. It validates Origin/CSRF, forwards only approved headers, preserves the original request body and relevant `Idempotency-Key`, and relays safe response headers. It does not automatically retry a mutation after a network timeout.
3. Customer pages fetch catalog data server-side using the deployment-time public variable `NEXT_PUBLIC_API_BASE_URL`. Product canonical metadata uses `NEXT_PUBLIC_SITE_URL`. Both current values target the deployed Render API and Customer Worker origins. Runtime-configurable bindings would require separate implementation work.
4. Fastify authenticates customer/Admin requests, enforces RBAC/ownership and business policy, and accesses PostgreSQL through Core `pg`/Drizzle repositories.
5. Fastify uses Cloudinary through the Core storage adapter. Frontend image references point to configured remote image hosts.
6. TypeBox routes generate OpenAPI. The shared frontend package carries generated types.

### Deployed Dev flow and acceptance limits

Admin and Customer Workers are deployed separately and use the Render Fastify API over HTTPS. Admin Worker `web-lot-chuot-admin-dev` retains its BFF boundary. Earlier Admin browser checks covered readiness, login/session, refresh/logout, RBAC, CSRF, secure cookies, all 14 routes, fixtures and one Render sleep recovery, but apply to an earlier version. Current Admin `/login` and Customer home routes return HTTP 200. Run #46 verified the latest Render and Admin releases; run #49 verified the current Customer version, its 100% active traffic and matching `SOURCE_COMMIT_SHA` binding. Direct Customer smoke and exact-origin CORS checks passed. Supabase project `onthsnzokuzripifahpx` reports PostgreSQL 17.12 through the Singapore Session Pooler. Migrations `0000`–`0003` are applied. Migration `0004` is generated but unapplied, so current cloud schema remains at its previously verified state. Admin/RBAC bootstrap and existing `pod_runtime` grants are verified, while grants for the new tables remain unverified. Fastify remains the authority for auth, RBAC, data ownership, checkout, inventory, orders and media authorization. Customer does not yet implement its backend guest-cart/session or order flow. Cloudinary remains unchanged.

The Render service, Free tier, Singapore region and exact deployed Backend SHA are verified. Liveness/readiness and scoped Admin/business API checks pass. Admin and Customer are deployed to separate Free `workers.dev` Workers. Runs #46 and #49 verified provider deployment metadata and current active versions. Run #49 and a direct HTTP smoke passed Customer smoke, while full browser and commerce acceptance remain incomplete. Hostless and Netlify remain for rollback, and no custom domain or DNS change is implied.

## Infrastructure state

| Environment concern | AS-IS, source and latest dated evidence | Confirmed target | Status |
|---|---|---|---|
| Backend | Hostless Docker is the last historically recorded API path, exact SHA `2df513db6a48f7fdc57142e9548abc8744a917f0` on 2026-12-01. | Render Free Docker in Singapore, root context and `backend/Dockerfile`. Deployment `dep-dcioe7qfngtc73eb8m40`, source SHA `2a5c54bd5a928f7e0fa5969a4e34b0e454cc4ad0`. | **DEPLOYED, DATABASE READY, HEALTH/READINESS PASSED**. Auto-deploy is Off. Checkout/cancellation remain fail-closed. |
| Database | Aiven PostgreSQL remains unchanged and was not accessed during this work. Its live `0003` state is unknown. | Owner-confirmed Supabase project ref `onthsnzokuzripifahpx`, Singapore Session Pooler. PostgreSQL 17.12. All four source migrations are applied. | **SCHEMA AND RUNTIME VERIFIED**. Ledger hashes/timestamps and source table/column sets match. `pod_runtime` has least-privilege table access and strict client TLS. `pg_stat_ssl` reports the pooler's upstream session as unencrypted. No project SSL setting was changed. Render readiness and API reads work through the configured role. |
| Admin/Customer | Admin and Customer are on separate Cloudflare Workers Free services. Earlier Netlify deployments are retained for rollback. | Admin deployment/version `378a9527-ae01-42fc-9a38-feffaf72c354` / `6cd04059-7ddd-4bbc-83bc-ad6d8b8d0a86`, SHA `2a5c54bd5a928f7e0fa5969a4e34b0e454cc4ad0`; Customer deployment/version `2b0e3850-3382-47a6-be42-78fa6bc40ede` / `3d45f052-c34e-4e1e-bc90-87cc36983ee0`, SHA `dbf2d5f93a44a339d0c5e0ef15bdfaef4b4d6032`. | **DEPLOYED; ACTIONS METADATA VERIFICATION PASSED**. Customer HTTP smoke passed. Full Customer browser/commerce acceptance and current-version Admin browser acceptance remain open. |
| Media | Cloudinary | Cloudinary | Current and target provider |
| CI/CD | GitHub Actions with Hostless and Netlify selection, exact-SHA verification | GitHub Actions deploying exact commit to Render and separate Admin/Customer Workers | **PROVIDER WORKFLOW VERIFIED**. Run #46 verified Render and Admin. Run #49 verified Customer and passed its smoke. Feature-branch runs skip watermark persistence. Old Hostless/Netlify watermarks do not establish new deployments. |

For current deployment details and limitations, see [current-state assessment](deployment/infrastructure-migration/01-current-state-assessment.md). For each target decision and evidence, see [ADR-001](decisions/ADR-001-dev-infrastructure-migration.md).

## Data boundaries and roles

- Application tables are in PostgreSQL `public` per checked-in migrations. Supabase verification found 31 source-matching tables, 107 indexes, 31 primary keys, 48 foreign keys, 1 unique constraint and 44 check constraints. The `drizzle.__drizzle_migrations` ledger has matching entries for all four migrations. The Admin/RBAC bootstrap is the only retained application data. Catalog, Product, Inventory, Cart and Order test fixtures were removed. All four media constraints are validated on this target.
- Dev database logins are Supabase `postgres` for operator setup/migrations/bootstrap/permission seed/role provisioning and restricted `pod_runtime` for Fastify. `pod_runtime` is not superuser and lacks `CREATEDB`, `CREATEROLE`, schema `CREATE` and role memberships. The Backend role safety check and production-mode startup passed with this role.
- Current source reads `DATABASE_URL`, `QUEUE_DATABASE_URL`, `PG_POOL_MAX`, `DATABASE_SSL_CA_PATH`, and `DATABASE_SSL_CA_BASE64`. Current Drizzle configuration uses `DATABASE_URL` for migrations. The ignored local `backend/.env` now selects the Supabase `pod_runtime` Session Pooler URL, the exact project CA path and `PG_POOL_MAX=3`. Separate operator-only values remain local. Do not print or copy them to Render. The database inspection verifies the application's TLS socket and separately reports PostgreSQL's `pg_stat_ssl` view, which reflects the pooler's upstream leg. Client-to-pooler TLS passed strict CA and hostname verification. The pooler-to-PostgreSQL leg reports unencrypted. The cloud SSL enforcement setting was not changed. Use the `postgres` URL only for authorized operator-run migration/bootstrap/seed commands, and set Render's `DATABASE_URL` only to `pod_runtime`. No `pod_migrator` or `pod_queue` is needed for this phase. `DATABASE_DIRECT_URL` remains unused by source.
- The Supabase API roles `anon`, `authenticated` and `service_role` have no CRUD access to the 31 current public application tables and no matching future-table defaults for `postgres`-owned public tables. They retain schema `USAGE` and lack schema `CREATE`. The application uses Fastify and the Data API setting is unverified. RLS remains disabled on application tables, so keep the targeted grants revoked unless Data API access is explicitly designed and secured. Do not revoke privileges in provider-managed schemas or add Supabase Auth, SDK data access, Storage, Realtime, Edge Functions, Workers Backend, D1, R2, or Hono in this phase.
- Apply checked-in migration files `0000` through `0003` in order without editing them or using `drizzle-kit push`. No Aiven rows or backup/restore workflow is part of fresh initialization. Do not reset or delete Aiven.
- Start with `PG_POOL_MAX=3` for the single Render API instance, subject to observed pool wait and connection usage. Source default remains 4 and accepts values from 1 to 10.

## Availability, cache and security boundaries

- Render Free sleeps after 15 minutes without inbound traffic, can restart, and has ephemeral local storage. Logs confirmed a 15-minute idle spin-down and a new instance on wake. The first liveness response after wake returned 200 in 24.4 seconds. The Dashboard shows 512 MB memory and 0.15 CPU, while application memory/CPU graphs are gated to paid plans. Admin uses bounded on-demand readiness retries, with no persistent keep-alive traffic. Preserve Cloudinary as persistent media storage.
- Supabase Free can pause after a week of low activity, has 500 MB DB storage, shared CPU and no automatic backups. Use a verified operator backup and monitor quota. It does not provide Production SLA.
 - Cloudflare Workers Free limits CPU to 10 ms/request, memory to 128 MB/isolate, bundle size to 64 MiB, and shared account traffic to 100,000 requests/day. The deployed Admin package was 1,678.31 KiB total upload / 479.94 KiB gzip. The current Worker Metrics snapshot showed 230 invocations, four HTTP 503 responses (1.7%), 0.0% exception rate, 62 ms P99 CPU, 10 s P99 request/wall duration and 116 ms P99 startup. The four 503 responses align with the two bounded readiness-recovery sequences observed while Render woke. Errors by outcome had no data and Worker Logs/Traces are disabled, so resource-limit outcomes cannot be independently verified. Cloudflare notes in its [Workers metrics guide](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/) that rollover CPU may push a quantile above the configured limit without a resource-limit error. Billing showed Workers Free Active and an existing R2 Paid subscription. The Admin Worker has no R2 binding, and no billing changes were made. Next/image optimization is disabled, keeping Cloudinary as the existing image service.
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

The earlier security-phase Admin Worker version `71a23685-cfe1-4c21-9ae6-7fb61147ad71` and its browser/sleep results are historical and do not establish current-version browser acceptance. Current releases are recorded in the infrastructure table above. Cloudinary rendering, a separately forced API outage and independently verifiable Worker resource-limit outcomes remain open. Render `ADMIN_ORIGIN` and `CUSTOMER_ORIGIN` are configured to their exact Worker origins. Extended cold-start optimization is backlog. See [project status](PROJECT_STATUS.md) and [roadmap](ROADMAP.md) for current evidence.
