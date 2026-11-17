# POD Commerce Foundation Setup

**Status (2026-11-16): `DATABASE SETUP COMPLETE — PARTIAL`.** Operational setup is complete on Aiven PostgreSQL 18.7 Development: strict CA/hostname-checked TLS, the initial migration, all 31 approved application tables, pg-boss, and live PostgreSQL checks passed. The configured database role also has unnecessary `CREATE DATABASE` and `CREATE ROLE` privileges. Native Edge reported a hydration mismatch alongside extension-injected attributes; the isolated browser rendered both apps but did not expose console events. See the final report.

## 1. Workspace architecture

The repository is a pnpm workspace with two independent Next.js applications, one shared frontend package, and one Fastify modular monolith.

```text
web-lot-chuot/
├── backend/
│   ├── core/
│   │   ├── contracts/                 # Storage and queue ports
│   │   ├── database/
│   │   │   ├── client.ts               # Shared pg pool and Drizzle client
│   │   │   ├── schema/tables.ts        # Approved application table definitions
│   │   │   ├── schema/relations.ts     # Drizzle relational query metadata
│   │   │   ├── schema/shared.ts        # JSONB validation and timestamp helpers
│   │   │   └── migrations/             # Versioned Drizzle migration directory
│   │   └── infrastructure/queue/       # pg-boss adapter, not started by API
│   ├── media-storage/                  # Cloudinary adapter
│   ├── scripts/check-db.ts             # Safe SELECT 1/TLS check
│   ├── scripts/inspect-db.ts           # Read-only catalog and migration inspection
│   ├── scripts/check-pgboss.ts         # pg-boss lifecycle/retry/idempotency smoke check
│   ├── scripts/check-app-db.ts         # Live API/readiness/OpenAPI/pool shutdown check
│   ├── src/                            # Fastify app, config, composition root
│   └── test/                            # Fastify, schema and PostgreSQL integration tests
├── frontend/
│   ├── customer/                       # Next.js storefront shell :3000
│   ├── admin/                          # Next.js admin shell :3001
│   └── global/                         # Shared tokens and connection component
├── docs/backend/
│   ├── Bootstrap_Setup.md
│   └── Database_Physical_Design_v1.md
├── package.json
├── pnpm-lock.yaml
└── pnpm-workspace.yaml
```

The existing business module directories remain in place. This foundation does not add product, order, payment, inventory, authentication, or production behavior.

## 2. Runtime and selected dependencies

Versions below are the versions resolved in `pnpm-lock.yaml` and checked in this workspace.

| Area | Selected packages and versions |
|---|---|
| Runtime | Node.js 22.18.0; pnpm 11.9.0; Corepack 0.33.0 |
| Backend | Fastify 5.12.8; `@fastify/cors` 11.4.3; `@fastify/swagger` 9.9.4; `@fastify/swagger-ui` 6.1.4; TypeBox 0.34.52 |
| Database and jobs | Drizzle ORM 0.45.4; Drizzle Kit 0.31.11; `pg` 8.23.1; `pg-boss` 12.38.2; Pino 10.4.0 |
| Media and config | Cloudinary 2.11.0; dotenv 17.4.2 |
| Frontend | Next.js 16.4.6; React / React DOM 19.3.1; Tailwind CSS / PostCSS plugin 4.3.5; Lucide 1.73.0 |
| Shared UI tests | Vitest 5.1.0; Testing Library React 16.3.3; jsdom 31.0.1 |
| TypeScript and lint | TypeScript 6.0.3; ESLint 10.15.0; typescript-eslint 8.72.2 |

## 3. Install Node.js and pnpm

Use Node.js `22.18.0` or a compatible later Node 22 release, then enable Corepack and install the package manager version pinned by the root manifest:

```powershell
corepack enable
corepack prepare pnpm@11.9.0 --activate
pnpm --version
pnpm install
```

CI and reproducible local installs should use `pnpm install --frozen-lockfile`. The workspace opts into the `esbuild` install script required by its toolchain; other dependency build scripts stay blocked by pnpm's default policy.

## 4. Environment files and secrets

The backend template is `backend/.env.example`. Copy it to `backend/.env`, then set `DATABASE_URL` locally. Keep the original connection URI only in the ignored local file; do not paste it into source, docs, logs, or `.env.example`.

```powershell
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/customer/.env.example frontend/customer/.env.local
Copy-Item frontend/admin/.env.example frontend/admin/.env.local
```

Set `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1` in both frontend `.env.local` files. Keep database credentials, Cloudinary secrets, and JWT secrets server-side. When `DATABASE_URL` is configured, the API also requires `AUTH_JWT_SECRET` with at least 32 bytes; the older `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` names are not used. `.env`, `.env.local`, and `backend/certs/` are ignored by Git.

## 5. Aiven PostgreSQL and TLS/CA setup

The development provider is Aiven PostgreSQL. All connections use TLS. Aiven documents that `sslmode=require` encrypts traffic without verifying the server certificate; `verify-full` verifies the CA chain and hostname. The backend normalizes `require` to strict `verify-full` behavior.

The original `SELF_SIGNED_CERT_IN_CHAIN` failure was caused by the Aiven CA file not being available at the configured `backend/certs/aiven-ca.pem` path. The certificate is now present there, validated as a CA, and excluded from Git. A separate Drizzle Kit TLS hazard was also fixed: Drizzle Kit 0.31.11's `url` credential branch constructed a `pg.Pool` with only `connectionString` and discarded a separately configured `ssl` object. The config now passes decoded host/port/user/password/database fields with the strict SSL object, so the SSL options are retained.

```dotenv
DATABASE_SSL_CA_PATH=./certs/aiven-ca.pem
```

For container deployments, set `DATABASE_SSL_CA_BASE64` to the Base64-encoded Aiven Project CA. The runtime image does not include the ignored local `backend/certs/` file, and the application keeps strict CA, hostname, and TLS 1.2 verification enabled.

TLS is configured once in `backend/core/database/tls.ts` and used by the runtime `pg` pool, Drizzle Kit, and database/pg-boss check scripts. `DATABASE_SSL_CA_PATH=./certs/aiven-ca.pem` resolves from the backend package root, whether pnpm is invoked at the workspace root or from `backend/`. The helper strips conflicting SSL query parameters (`ssl`, `sslmode`, `sslrootcert`, `sslcert`, `sslkey`, and `uselibpqcompat`) from an internal URI copy; the original `DATABASE_URL` in the ignored `.env` remains unchanged. Connections use the Aiven CA, `rejectUnauthorized: true`, the URI hostname as TLS `servername`, and TLS 1.2 minimum. Node's default hostname identity check remains enabled. No TLS bypass is used. The `sslmode=require` URI parameter alone encrypts but does not authenticate the server; the shared SSL object supplies strict CA-chain and hostname verification.

Sources: [Aiven TLS/SSL certificates](https://aiven.io/docs/platform/concepts/tls-ssl-certificates), [Aiven PostgreSQL connection examples](https://aiven.io/docs/products/postgresql/howto/list-code-samples), [node-postgres SSL configuration](https://github.com/brianc/node-postgres/blob/master/docs/pages/features/ssl.mdx).

The pool is centralized in Core, capped at four connections by default, and uses bounded connection/query timeouts. The API starts without failing hard when the database is unavailable; `/api/v1/health/ready` reports `503` until PostgreSQL is reachable.

## 6. Run the applications

```powershell
# All three processes; stop with Ctrl+C
pnpm dev

# Or run one workspace at a time
pnpm dev:backend
pnpm dev:customer
pnpm dev:admin
```

The API listens at `http://localhost:4000`. Customer runs at `http://localhost:3000`; Admin runs at `http://localhost:3001`. The configured CORS allowlist contains those two frontend origins, without credentials. Swagger UI is at `/docs`, with the generated JSON at `/docs/json`.

## 7. Database check and migrations

```powershell
pnpm db:check
pnpm db:inspect
pnpm db:generate
pnpm db:migrate
pnpm db:test
pnpm pgboss:check
pnpm db:app-check
```

`db:check` runs `SELECT 1`, checks PostgreSQL/TLS/role metadata, closes the pool, and emits no credentials. `db:inspect` reads catalog/migration state only. `db:generate` uses `drizzle-kit generate`; `db:migrate` uses the versioned migration workflow. `db:test` runs live PostgreSQL tests with unique fixtures and explicit cleanup. `pgboss:check` requires the existing pg-boss schema, starts it with library migrations disabled, and cleans only its uniquely named smoke queue/job. `db:app-check` starts Fastify on an ephemeral local port and verifies readiness, Swagger/OpenAPI, and pool shutdown. Do not use `drizzle-kit push` as the schema update path.

Database Implementation Phase 01 defines exactly the approved 31 tables in `backend/core/database/schema/tables.ts`; `schema/relations.ts` supplies Drizzle relation metadata while actual foreign-key constraints are defined in the table schemas. `schema/shared.ts` validates JSONB object values, and Core provides prefixed Base58 IDs plus canonical Variant-key hashing. The initial migration is `backend/core/database/migrations/0000_silky_vanisher.sql`.

The generated SQL reconciles to 31 tables, 45 foreign keys, 72 indexes, and 42 checks, with no destructive `DROP` statements. The live Aiven catalog independently confirms these objects, the 32 primary/unique constraints, JSONB/numeric/timestamptz types, and one migration journal entry. The Product/Variant media FK targets the inline unique key `(product_id, id)`. Re-running `pnpm db:migrate` completed without duplicating the schema; `pnpm db:generate` reports no schema changes.

## 8. Quality commands

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm db:check
pnpm db:generate
pnpm db:migrate
pnpm db:test
pnpm pgboss:check
pnpm db:app-check
```

Backend HTTP tests use Fastify `inject()`. The shared `BackendConnection` component tests cover connected, unavailable, and unconfigured states. An isolated browser smoke check opened Customer and Admin at their configured `localhost` origins; both rendered and displayed “Backend đã phản hồi” from the live API. The existing native Edge profile produced a React hydration mismatch with extension-added attributes such as `bis_skin_checked` and `bis_register`. A clean-browser console stream was unavailable, so hydration is **FAIL in the extension-contaminated Edge profile / NOT VERIFIED in the isolated browser**, and console status is **NOT VERIFIED**. An initial request from `127.0.0.1` also failed CORS because the configured origins use `localhost`; the successful check used `localhost`. The readiness endpoint returned `200` against Aiven; a failing-database test confirms the endpoint returns `503` without exposing connection details.

## 9. Foundation boundaries and remaining setup

- Customer and Admin are starter shells with shared design tokens and a shared live health component; catalog, checkout, and admin CRUD are not implemented.
- The shared component calls the one Fastify API using each app's public API base URL. No database URL is exposed to client code.
- Cloudinary has a Core storage contract and adapter, but credentials are not configured and no upload is performed.
- pg-boss has a Core port and persistent adapter with bounded retry/idempotency settings and single-worker registration. The API does not start it. A separate `backend/src/worker.ts` composition root serves as the Worker container command (`node dist/src/worker.js`); the same Docker image's API command remains `node dist/src/main.js`. The Worker currently has no business handlers, so it consumes no application jobs. Planned `order.expire`, `order.notify`, `production.prepare`, and `production.notify` queues remain unregistered until their real module handlers exist. The adapter explicitly ensures queues before publish/register, uses deterministic job IDs for duplicate publishes, concurrency 1, bounded exponential retry, and at-least-once semantics; handlers must still be idempotent.
- pg-boss is configured with `migrate: false`; neither API nor Worker runs pg-boss schema upgrades or Drizzle migrations at startup. Provision/upgrade the `pgboss` schema through an explicit reviewed operator workflow. `pnpm pgboss:check` exercises one generated test queue/job, a deliberate retry, duplicate publish, failure logging, shutdown, and scoped cleanup against the existing schema; it does not run the business integration suite or delete unrelated queue data.
- The Worker uses the shared strict PostgreSQL TLS helper (`DATABASE_SSL_CA_BASE64` preferred, then `DATABASE_SSL_CA_PATH`) and requires `QUEUE_DATABASE_URL` in production. Before startup it verifies encrypted TLS, existing `pgboss` schema access, and that the current role is not superuser and does not have `CREATEDB`/`CREATEROLE`. Provision a dedicated, least-privilege queue role and grant only the access required by the already provisioned pg-boss schema before Hostless deployment. The current Dev Aiven role has `CREATEDB`/`CREATEROLE`; do not use it for cloud runtime or change its privileges as part of this setup.
- Aiven PostgreSQL **is verified**: `SELECT 1` succeeded, server version `18.7` was reported, strict TLS was encrypted and certificate/hostname checks succeeded. The connection pool closes when checks exit.
- pg-boss 12.38.2 is initialized on Aiven Development. Its schema and tables were created by the official pg-boss library, and the configured role can use/create its schema. See [pg-boss requirements](https://github.com/timgit/pg-boss/blob/master/docs/index.md).
- The configured database role is not a superuser, but it has `CREATE DATABASE` and `CREATE ROLE`. These rights are not needed by the application runtime. No role/credential change was made; provision a least-privilege runtime role and rotate local configuration before treating this setup as fully hardened.
- Customer and Admin both rendered in an isolated browser and displayed the live backend status. Native Edge produced a hydration mismatch associated with extension-added attributes. Clean-browser hydration and console status remain **NOT VERIFIED** because the isolated browser did not expose its console stream.
- Cloudinary is **NOT CONFIGURED** because provider credentials are absent. Its adapter does not affect builds and was not exercised against Cloudinary.
- `pnpm db:app-check` started Fastify on an ephemeral local port: liveness, PostgreSQL readiness, Swagger UI, and OpenAPI JSON each returned `200`; the real pool closed on graceful shutdown.
- `docs/backend/Database_Implementation_Report.md` and `docs/backend/Database_Setup_Final_Report.md` record the schema, live verification, pg-boss lifecycle, and remaining service-level boundaries.
- There is no production deployment, Shopify integration, or real commerce flow in this foundation.
