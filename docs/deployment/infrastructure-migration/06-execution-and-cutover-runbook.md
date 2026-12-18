# Dev infrastructure implementation runbook

**Updated:** 2026-12-18
**Purpose:** Fresh Supabase setup and Dev-only Render/Admin acceptance.
**Current status:** Supabase project `onthsnzokuzripifahpx` is verified at PostgreSQL 17.12 through the Singapore Session Pooler. Migrations `0000`–`0003`, Admin/RBAC bootstrap, targeted API-role revokes and restricted `pod_runtime` setup are complete. Local PostgreSQL integration tests passed. Render Free Docker is live in Singapore at `51e5b5af013c63b544d2eb3667c0c5ba2f5cc626`, connected through `pod_runtime`; liveness/readiness and scoped live Admin/API tests passed. Auto-deploy is Off and Health Check Path is `/api/v1/health`. Admin vinext Worker build and local BFF preview passed. No Cloudflare Worker is deployed. The pooler-to-PostgreSQL leg reports unencrypted and no project SSL setting was changed. Aiven was not accessed or changed.

## Safety boundary

- Use only the owner-confirmed Dev accounts, project and region. Confirm each target in the provider Dashboard before running a command.
- Keep the existing Aiven instance, data and configuration intact. Do not reset, delete, overwrite or migrate from Aiven.
- Supabase receives a fresh application schema from checked-in Drizzle migrations only. Do not copy rows, run `pg_dump`/`pg_restore`, use logical replication, or create a data reconciliation pipeline.
- Do not use `drizzle-kit push`. Do not alter checked-in migrations `0000`–`0003` to make them look applied. Stop if a migration fails against the confirmed target version.
- No Production work, payment integration, Customer migration, DNS or CI/CD change, paid service, merge to `dev`, or Aiven access is in scope. Render runtime configuration was authorized and applied by the owner. Do not change its credentials/origins, Supabase SSL enforcement, or Data API settings without separate approval.
- Use Supabase `postgres` only in a secure operator environment for setup/migrations/bootstrap/permission seed/role provisioning. Keep it out of Render. Render runtime uses only restricted `pod_runtime`.
- Keep credentials out of command history, source, reports, terminal logs, browser screenshots and build output. Remove temporary environment values after operator commands.
- Checkout and Order Cancellation policy remain fail-closed. Do not enable payment, COD, shipping/tax, reservation expiry, production or fulfillment.

## Execution record — 2026-12-18

- Strict client TLS succeeded for both operator and `pod_runtime` connections with TLS 1.3, exact Supabase CA and hostname verification. PostgreSQL `pg_stat_ssl` reported the pooler's upstream database session as unencrypted. Supabase documentation attributes that observation to project SSL enforcement not being active. No cloud setting was changed.
- Read-only preflight found no application tables, migration ledger, custom login roles, Auth users, Storage buckets or Storage objects. The checked-in migrations then applied unchanged with `pnpm --filter @pod/backend db:migrate` using a process-only `DATABASE_URL` from the secure Supabase URI with `sslmode=verify-full` and the Supabase CA path. At migration time, `backend/.env` still resolved `DATABASE_URL` to the legacy Aiven endpoint, so the explicit process-level override was required. That migration operation left the file unchanged. It was later updated locally to use Supabase `pod_runtime`; no Aiven connection was opened.
- Verification found four matching ledger entries, 31 source-matching tables and columns, 107 indexes, 31 primary keys, 48 foreign keys, 1 unique constraint and 44 check constraints. Migration `0001_media_path_configuration.sql` declares four constraints `NOT VALID` without recording the rationale. Their existing-row and new-write effects are assessed in the Supabase migration assessment. All four were validated after confirming the affected `media_assets`, `products` and `product_variants` tables were empty. The Admin/RBAC seed rows were outside the scope of these constraints. The migration file remains unchanged.
- The existing Admin bootstrap script created one Admin account. The permission seed synchronized one Admin role, 17 permissions and 17 role-permission links. No Catalog, Product, Inventory, Cart or Order seed data remains.
- All privileges were revoked from `anon`, `authenticated` and `service_role` on the 31 application tables. Their future-table defaults for `postgres`-owned `public` tables were also revoked. The final ACL audit found zero effective CRUD privileges for those roles, zero explicit table or column grants to those roles or `PUBLIC`, and zero matching default grants. The Supabase Data API setting remains unchecked, and RLS remains disabled.
- Only `pod_runtime` was added. It has database CONNECT, public USAGE, CRUD privileges on all application tables, and future-table CRUD defaults for `postgres`-owned public tables. It has no schema CREATE, sequence grants, role memberships, SUPERUSER, CREATEDB or CREATEROLE.
- `db:check`, `db:app-check` and a production-mode Backend startup/readiness check passed through the Session Pooler with `PG_POOL_MAX=3`. Liveness, readiness, OpenAPI, Swagger UI and graceful pool shutdown passed. Checkout options remained unavailable with no payment methods. Checkout COD and order cancellation flags were false.
- Catalog 1/1, Inventory 2/2 and Cart/Checkout/Orders 4/4 PostgreSQL integration tests passed with `pod_runtime` over strict TLS. The temporary test fixtures were cleaned. Backend typecheck, lint and all 103 unit tests passed. The Aiven-specific `database.integration.ts` suite was not run. Aiven, Customer and CI/CD were not accessed or changed. Render was reviewed in Dashboard and auto-deploy was set to Off as authorized.
- After the owner configured Render, live readiness, Admin login/refresh/logout, 17-permission `/me`, protected 401s, public/Admin Catalog/Product/Inventory/Order reads, disposable Cart cleanup, checkout 503 and cancellation policy 409 were verified. Warm route medians were 98–116 ms for data APIs and 112 ms for liveness. One first probe after a >90-minute gap took 28.8 seconds. Render Free shows 512 MB and 0.15 CPU but no utilization graphs.
- Admin vinext 1.4.9 check/build and local workerd preview passed. The BFF reached Render with expected cookie, refresh, Origin/CSRF and RBAC behavior. Wrangler dry-run upload was 1.68 MiB. The source/config changes remain local and uncommitted. No Worker was deployed.

## Stage 0 — confirm targets and operator setup

1. The project owner confirms a **new** Supabase Free project, its account/organization, Singapore region if available, and that a fresh Dev database is wanted. No Aiven connection is needed.
2. Confirm the current checked-out migrations `0000`–`0003` are the intended source. Record the local Git SHA and working-tree changes. Do not rely on the prior `origin/dev` ref without refreshing remote evidence.
3. Confirm that the Render and Supabase accounts meet Free-plan eligibility. Review current limits and any spend settings. No paid service should be created.
4. Confirm who will enter the initial Admin credentials and run the existing guarded bootstrap/permission scripts.
5. Use a new target only. If the project name, region, PostgreSQL version or account is uncertain, stop before migration commands.

## Stage 1 — fresh Supabase project and schema

### Dashboard preparation

1. Create a new Supabase Free project for Dev. Choose Singapore if it is available and appropriate. Region is selected during creation and may not be changeable later.
2. Before creating app objects, inspect the exact PostgreSQL version in the project settings. Confirm that each current Drizzle migration is compatible. Historical Aiven 18.7 and live migration `0003` state do not determine the fresh target schema.
3. Disable the Data API if unused. Turn off automatic exposure of new application tables/functions where the project setup offers that option. Supabase is used only as PostgreSQL hosting.
4. In the project Connect panel, copy the exact direct/Session Pooler connection details and the project's CA certificate. For Render runtime, choose Shared Session Pooler session mode on port `5432` when Render IPv6 reachability is unverified. Do not build the hostname or username by hand.
5. Keep strict certificate and hostname verification. Encode the target CA for `DATABASE_SSL_CA_BASE64` when using the ephemeral Render container. Do not use `rejectUnauthorized=false`.

### Apply the versioned schema

6. Provide the Supabase `postgres` connection only to a controlled operator shell. `drizzle.config.ts` reads the existing `DATABASE_URL`, so no second migration URL is needed. On Windows PowerShell, an operator can enter the connection string without placing it in command history:

```powershell
$secureDatabaseUrl = Read-Host 'Supabase postgres connection string' -AsSecureString
$env:DATABASE_URL = [System.Net.NetworkCredential]::new('', $secureDatabaseUrl).Password
$env:DATABASE_SSL_CA_BASE64 = '<target-project-CA-base64-from-secure-operator-storage>'
pnpm --filter @pod/backend db:migrate
Remove-Item Env:DATABASE_URL
Remove-Item Env:DATABASE_SSL_CA_BASE64
Remove-Variable secureDatabaseUrl
```

`DATABASE_SSL_CA_BASE64` above is a placeholder. Do not paste a certificate or password into shell history or commit it. If the operator environment cannot safely hold it, use the approved secret manager or provider connection path.

7. Verify the Drizzle migration ledger records `0000`–`0003`. Confirm the expected `public` application tables, indexes, primary/foreign keys and constraints. Record counts of schema objects only. No Aiven table counts or application data are needed.
8. Do not seed Product, Category, Metadata, Inventory, Cart or Order demo data by default. Create demo rows only when a specific test requires them and use the existing guarded demo-seed process in the approved test target.

### Bootstrap Admin and seed permissions

9. Use the existing `pnpm --filter @pod/backend admin:bootstrap` script. Supply `DATABASE_URL` for the Supabase `postgres` operator, a secure `AUTH_JWT_SECRET`, `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD`, and the existing confirmation `ADMIN_BOOTSTRAP_CONFIRM=CREATE_OR_UPDATE_ADMIN`. Enter password values through secure environment handling, not command text or Git.
10. Run `pnpm --filter @pod/backend admin:permissions:seed` with `ADMIN_PERMISSION_SEED_CONFIRM=SYNC_ADMIN_ROLE_PERMISSIONS` and `NODE_ENV=development` in the controlled operator process. This existing seed is idempotent and rejects a production environment.

### Provision the runtime login

11. Create only `pod_runtime` in addition to Supabase's existing `postgres` login. Generate its password through the approved password manager or secure Dashboard workflow. Use the `postgres` operator to create the role with `LOGIN`, and explicitly keep `NOSUPERUSER`, `NOCREATEDB`, and `NOCREATEROLE`.
12. Grant `pod_runtime` database `CONNECT`, `USAGE` on the application schema, and only the required CRUD privileges on application tables. Grant sequence `USAGE`/`SELECT` only if the actual schema needs them. Do not grant schema `CREATE`, object ownership, or permissions on unrelated Supabase-managed schemas.
13. Configure default privileges for future application tables created by `postgres`, limited to the application schema. Inspection found all table privileges defaulted to `anon`, `authenticated` and `service_role`. Revoke those defaults and their grants on the current application tables, then grant only required privileges to `pod_runtime`. Do not apply blanket revokes to system schemas or other Supabase services.
14. Use the `pod_runtime` connection to verify `current_user`, TLS encryption and hostname verification, application-table CRUD required by the Backend, sequence access if applicable, and the existing role safety guard. Confirm Admin writes are not disabled for this restricted role.

## Stage 2 — Backend portability and connectivity

1. Keep the existing Drizzle ORM, Drizzle Kit, `pg`, `pg.Pool`, repositories and transaction boundaries. No Supabase SDK, ORM or auth replacement is needed.
2. Set the Render runtime `DATABASE_URL` to `pod_runtime` through the chosen Supabase Session Pooler endpoint. Use `PG_POOL_MAX=3` initially. The current source default is 4 and accepts 1–10.
3. Provide the exact Supabase CA through `DATABASE_SSL_CA_BASE64`. Keep strict TLS, CA and hostname checks. Do not weaken the existing role safety guard.
4. `QUEUE_DATABASE_URL` stays unset for this Dev API while there are no business worker handlers. Do not create `pod_queue` or deploy a pg-boss worker.
5. Run the existing read-only application DB check and `GET /api/v1/health/ready` using `pod_runtime`. Verify the Backend reports the expected current role and PostgreSQL TLS. This health check does not prove transaction acceptance.
6. Do not run integration writes against Aiven. Use only a separately confirmed fresh Dev/test target for approved transaction tests.

## Stage 3 — Render Free Web Service

The owner-created service is live at SHA `51e5b5af013c63b544d2eb3667c0c5ba2f5cc626`, in Singapore on the Free Docker tier. Its remote build succeeded, liveness/readiness return 200, and scoped Admin/API verification passed. Health Check Path is `/api/v1/health` and auto-deploy is Off. Do not create a duplicate or deploy a different SHA during verification.

1. Keep branch `feature/cart-checkout-order-management`, verified SHA, Free plan, Singapore region and auto-deploy Off. Health Check Path is `/api/v1/health`. Keep `/api/v1/health/ready` as the Admin and application-readiness endpoint.
2. Render runtime uses only restricted `pod_runtime` over the Supabase Shared Session Pooler with `sslmode=verify-full`, exact CA validation, `PG_POOL_MAX=3`, and the configured Backend runtime settings. Never set the `postgres` operator URI, Admin bootstrap credentials, migration confirmations or `QUEUE_DATABASE_URL` in Render. Do not paste credentials into chat or logs.
3. Keep `CHECKOUT_COD_ENABLED=false` and `ORDER_CANCELLATION_ENABLED=false`. Do not change project SSL enforcement or Supabase Data API settings without separate approval.
4. Live liveness/readiness, Admin login/RBAC, permitted Catalog/Product/Inventory/Cart/Order reads and fail-closed checkout/cancellation probes passed. A disposable empty Cart was cleaned with a one-row delete. A restricted-role negative RBAC test was not run.
5. Warm response samples and two isolated wake observations are recorded in [Render compatibility](02-render-compatibility.md). Render Free does not provide application memory/CPU graphs. Do not add synthetic keep-alive traffic or a paid Render Cron Job.

## Stage 4 — Admin on-demand readiness and error recovery

Source preparation now includes:

- `GET /api/v1/health/ready` through the same-origin Admin BFF, mapped to the existing Backend endpoint.
- `ADMIN_BFF_UPSTREAM_TIMEOUT_MS` for normal requests, default `10000` ms.
- `ADMIN_BFF_READINESS_TIMEOUT_MS` for the readiness GET only, default `10000` ms. Normal requests accept 1,000–30,000 ms and readiness accepts 1,000–75,000 ms.
- Up to six readiness GET attempts with two-second gaps when Admin opens, within a 75-second total window. The UI displays a brief checking state and then a concise unavailable message with a reconnect button.
- Temporary readiness/refresh failures return service-unavailable errors and preserve cookies. Only an explicit unauthorized response clears an expired session.
- No automatic retry for side-effect mutations. Existing supported idempotent commands must preserve the same Idempotency-Key and exact request body when an operator manually retries.

The local Cloudflare Worker preview reached the live Render API. Readiness, login, cookies, `/me`, Catalog read, refresh, CSRF denial and logout passed. This is local workerd evidence only, and did not test a sleeping Render backend or a deployed Worker hostname. A failed readiness check is a generic API availability issue, not proof of a Render cold start.

## Optional Cloudflare Cron Trigger

Do not implement or enable a scheduled Worker by default. First measure natural Render sleep and the on-demand Admin experience. If keep-warm behavior is still requested, prepare a proposal for a small standalone scheduled Worker that calls only a public lightweight liveness endpoint and creates no records or business mutations.

Before activation, check current Cloudflare policies and Free trigger quotas, Render workspace instance hours and outbound-traffic suspension policy, total cost and measured benefit. Keep it inactive until the owner explicitly approves. Do not add Backend business-code keep-alive logic or a paid Render Cron Job.

## Stage 5 — Dev acceptance

Use only the new fresh project or a separately approved isolated test database.

- Verify migration ledger `0000`–`0003`, tables, indexes, foreign keys, constraints and `pod_runtime` grants.
- Verify strict TLS, backend connection, API readiness, Admin authentication, RBAC and ownership.
- Verify read-only Catalog, Inventory and Order API paths.
- Run PostgreSQL transaction tests on the permitted target. Include rollback, inventory concurrency/idempotency and the existing order transaction cases in current test scope. Record any test not run.
- Keep Checkout and Order Cancellation fail-closed. Payment Integration remains out of scope.
- Test Admin cold-start/reconnect UX, cookies, timeout semantics, form values, manual retry and no automatic mutation retry.
- Do not migrate Customer to Cloudflare in this phase. Do not edit `frontend/customer/**` or `frontend/customer/AGENTS.md`.

Catalog, Inventory and Commerce test suites accept `POD_DB_TEST_TARGET=development` only when `DATABASE_URL` uses the Supabase Session Pooler as `pod_runtime` with `sslmode=verify-full`. They use the existing strict-TLS database client and cap the application pool at 3. The Aiven-specific `database.integration.ts` suite expects PostgreSQL 18 and a pg-boss schema. Do not point it at Supabase or access Aiven for this task.

## Stage 6 — Admin on Cloudflare Workers

The Admin source uses vinext 1.4.9 with `vite.config.ts` and `wrangler.jsonc`. Local compatibility, build, Worker preview, BFF/auth/cookie/CSRF behavior and Wrangler packaging passed. The Worker has **not** been deployed. The source/config changes are local and uncommitted, so Cloudflare cannot yet reproduce them from GitHub. Do not connect a Dashboard Git build or enable Workers Builds because that would change CI/CD. Do not deploy until the owner approves.

### Dashboard review before a deployment approval

1. In Cloudflare, open **Workers & Pages** and confirm the account is on the Free plan. Review current usage and keep within 100,000 requests/day/account, 10 ms CPU/request, 128 MB memory per isolate and 64 MiB uncompressed Worker bundle. Do not upgrade or enable a paid resource.
2. Do not create a Worker stub from the Dashboard. The Admin app needs the prepared Vite/Workers bundle. After the source is reviewed and a one-time deployment is explicitly approved, run Wrangler manually from the repository root. This uses the local working tree and does not require Git integration or a CI/CD change:

   ```powershell
   pnpm --filter @pod/admin build:vinext
   pnpm --filter @pod/admin exec wrangler deploy --config dist/server/wrangler.json
   ```

   The validated dry-run used the package-relative config path. This is a one-time manual deployment path and does not add GitHub integration or a recurring build pipeline. The current source changes remain local and uncommitted, so retain the deployed source diff separately for traceability.

3. After that approved deployment, open **Workers & Pages → web-lot-chuot-admin-dev → Settings → Variables and Secrets**. Confirm the existing source binding `API_BASE_URL` is `https://web-lot-chuot-api-dev.onrender.com`. It is a non-secret, server-only setting. Do not add `NEXT_PUBLIC_API_BASE_URL`, database credentials, Supabase CA, `AUTH_JWT_SECRET`, Admin bootstrap values or Cloudinary secrets to the Worker.
4. Under **Settings → Domains & Routes**, use the Free `workers.dev` hostname for Dev unless a separately approved existing domain is available. Do not purchase or attach a paid domain. Record the exact HTTPS origin for cookie and API Origin tests.
5. In the Render service **Environment** screen, set `ADMIN_ORIGIN` to that exact approved Worker origin only after owner approval. Leave `CUSTOMER_ORIGIN` unchanged until a separate Customer deployment is approved. Apply the change and verify Render readiness without changing the live commit or checkout/cancellation flags.
6. In the Worker Dashboard, inspect the exact version, invocation CPU/errors, request volume and logs. Run login, cookie flags, `/me`, RBAC, Catalog read, invalid-Origin denial, refresh/logout and a naturally sleeping Render readiness recovery. Check Cloudinary image display only when populated test media exists. A local preview does not replace these deployed checks.

Current Cloudflare guidance recommends vinext for Next.js Workers and describes it as beta. The compatibility check found image optimization partially supported, so the prepared configuration serves existing Cloudinary URLs without a paid Cloudflare Images binding. The OpenNext fallback was not build-tested because its dependency install requested an AWS SDK version unavailable in the package registry. See [Cloudflare compatibility assessment](04-cloudflare-compatibility.md).

## Provider status and rollback

A successful schema creation or Render deployment is reported only with its dated project/service and runtime evidence. No target is `DEPLOYED` from this runbook alone.

A failed fresh database initialization leaves Aiven untouched. Before Supabase accepts new writes, application routing may return to the existing provider path if that route is still verified. After Supabase accepts new Dev writes, switching back to Aiven loses those new records unless the owner treats them as disposable or separately exports/recreates them. This decision concerns only data created after the fresh Supabase setup. Old Aiven data is never copied into or erased by this plan.

Keep current Hostless/Netlify/Aiven resources during target acceptance. Provider retirement, DNS changes, secret rotation and CI/CD cutover require separate approval and evidence.
