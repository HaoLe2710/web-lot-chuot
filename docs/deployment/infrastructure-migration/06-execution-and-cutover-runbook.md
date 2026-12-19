# Dev infrastructure implementation runbook

**Updated:** 2026-12-19
**Purpose:** Operator record and rollback instructions for the completed Dev infrastructure migration.
**Current status:** **DEV_READY_WITH_LIMITATIONS.** Supabase project `onthsnzokuzripifahpx` is PostgreSQL 17.12 through the Singapore Session Pooler. Migrations `0000`–`0003`, Admin/RBAC bootstrap, targeted API-role revokes and restricted `pod_runtime` are verified. Render deployment `dep-dcioe7qfngtc73eb8m40` serves source SHA `2a5c54bd5a928f7e0fa5969a4e34b0e454cc4ad0`; health/readiness passed, auto-deploy is Off and the Health Check Path is `/api/v1/health`. Admin Worker deployment/version `378a9527-ae01-42fc-9a38-feffaf72c354` / `6cd04059-7ddd-4bbc-83bc-ad6d8b8d0a86` serves the same SHA. Customer Worker deployment/version `2b0e3850-3382-47a6-be42-78fa6bc40ede` / `3d45f052-c34e-4e1e-bc90-87cc36983ee0` serves SHA `dbf2d5f93a44a339d0c5e0ef15bdfaef4b4d6032`. Runs #46 and #49 verified exact source and active Worker versions; #49 and direct read-only checks passed Customer/Render smoke. Feature-branch runs skip watermark persistence. Earlier Admin login/RBAC/browser/sleep acceptance used version `71a23685-cfe1-4c21-9ae6-7fb61147ad71` and is historical for that version. Current-version Admin browser acceptance and Cloudflare resource-limit telemetry remain unverified. The pooler-to-PostgreSQL leg was observed unencrypted; project SSL enforcement and Data API settings were not changed. Aiven, Hostless and Netlify remain intact.

## Safety boundary

- Use only the owner-confirmed Dev accounts, project and region. Confirm each target in the provider Dashboard before running a command.
- Keep the existing Aiven instance, data and configuration intact. Do not reset, delete, overwrite or migrate from Aiven.
- Supabase receives a fresh application schema from checked-in Drizzle migrations only. Do not copy rows, run `pg_dump`/`pg_restore`, use logical replication, or create a data reconciliation pipeline.
- Do not use `drizzle-kit push`. Do not alter checked-in migrations `0000`–`0003` to make them look applied. Stop if a migration fails against the confirmed target version.
- The original Supabase/Render execution scope excluded Production, payment integration, Customer source changes, DNS, CI/CD and merge to `dev`. Later owner authorization covered the separate CI/CD migration and Customer Worker deployment. Do not change Render credentials/origins, Supabase SSL enforcement, or Data API settings without separate approval.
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
- Admin vinext 1.4.9 check/build and local workerd preview passed. The BFF reached Render with expected cookie, refresh, Origin/CSRF and RBAC behavior. Wrangler dry-run upload was 1.68 MiB. The source/config was committed as `e6986c6b958ec200458bb360ace79f1db1cb1fe3`, pushed to the feature branch and manually deployed. Worker version, URL and current open acceptance checks are recorded in Stage 6.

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
4. Live liveness/readiness, Admin login/RBAC, permitted Catalog/Product/Inventory/Cart/Order reads and fail-closed checkout/cancellation probes passed. After setting the exact Admin origin, a fresh Render deployment of the same Backend SHA succeeded. The approved origin receives CORS preflight permission; an untrusted origin receives no `Access-Control-Allow-Origin`. A disposable empty Cart was cleaned with a one-row delete. At that stage, restricted-role denial had not yet been tested; it passed during final browser acceptance below.
5. Warm response samples and two isolated wake observations are recorded in [Render compatibility](02-render-compatibility.md). Render Free does not provide application memory/CPU graphs. Do not add synthetic keep-alive traffic or a paid Render Cron Job.

## Stage 4 — Admin on-demand readiness and error recovery

Source preparation now includes:

- `GET /api/v1/health/ready` through the same-origin Admin BFF, mapped to the existing Backend endpoint.
- `ADMIN_BFF_UPSTREAM_TIMEOUT_MS` for normal requests, default `10000` ms.
- `ADMIN_BFF_READINESS_TIMEOUT_MS` for the readiness GET only, default `10000` ms. Normal requests accept 1,000–30,000 ms and readiness accepts 1,000–75,000 ms.
- Up to six readiness GET attempts with two-second gaps when Admin opens, within a 75-second total window. The UI displays a brief checking state and then a concise unavailable message with a reconnect button.
- Temporary readiness/refresh failures return service-unavailable errors and preserve cookies. Only an explicit unauthorized response clears an expired session.
- No automatic retry for side-effect mutations. Existing supported idempotent commands must preserve the same Idempotency-Key and exact request body when an operator manually retries.

The local Cloudflare Worker preview reached the live Render API. Readiness, login, cookies, `/me`, Catalog read, refresh, CSRF denial and logout passed. These observations are local `workerd` evidence. Deployed Worker checks and their limits are recorded in Stage 6. The local preview did not test a sleeping Render backend. A failed readiness check is a generic API availability issue, not proof of a Render cold start.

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
- Customer hosting config was prepared later without changing `frontend/customer/src/**`, UI, or business logic. See Stage 7. Customer auth, guest-cart integration and real checkout remain out of scope for this hosting migration.

Catalog, Inventory and Commerce test suites accept `POD_DB_TEST_TARGET=development` only when `DATABASE_URL` uses the Supabase Session Pooler as `pod_runtime` with `sslmode=verify-full`. They use the existing strict-TLS database client and cap the application pool at 3. The Aiven-specific `database.integration.ts` suite expects PostgreSQL 18 and a pg-boss schema. Do not point it at Supabase or access Aiven for this task.

## Stage 6 — Admin on Cloudflare Workers

### Deployment record — 2026-12-18

- The owner approved a manual deployment using vinext 1.4.9 and Wrangler on Cloudflare Workers Free. No new paid service, custom domain, Git integration, Cloudflare build hook or CI/CD change was configured. A later Billing-page inspection showed a pre-existing R2 Paid subscription, which was not created or changed during this work.
- The generated `dist/server/wrangler.json` was reviewed before deploy. It named `web-lot-chuot-admin-dev`, used compatibility date `2026-11-10` with `nodejs_compat`, included the `ASSETS` binding, and exposed only the non-secret server binding `API_BASE_URL=https://web-lot-chuot-api-dev.onrender.com`. No database or authentication secrets were bound to the Worker. The Worker has no R2 binding.
- The verified commands were `pnpm --filter @pod/admin build:vinext` and `pnpm --filter @pod/admin exec wrangler deploy --config dist/server/wrangler.json`. The initial deployment was version `90cf7262-a8dc-44e1-838e-04622453e9e6`, from feature-branch commit `e6986c6b958ec200458bb360ace79f1db1cb1fe3`. After the security fix, version `71a23685-cfe1-4c21-9ae6-7fb61147ad71` was deployed manually from the local working tree at feature-branch HEAD `bb186382fb910722c1480fc78cb97c8e770d07ba`. It included uncommitted login hardening; no commit or push was made for that phase. It is the current version.
- Worker URL: `https://web-lot-chuot-admin-dev.lengochao123-27102004.workers.dev`. Traffic was at 100% on the deployed version in Dashboard. Render `ADMIN_ORIGIN` was updated to that exact origin with owner approval. `CUSTOMER_ORIGIN` was left unchanged.
- To activate that origin without moving Backend source, Render was redeployed using the specific already-live Backend SHA `51e5b5af013c63b544d2eb3667c0c5ba2f5cc626`. A prior “Deploy latest commit” attempt, which selected the Admin-only commit, was cancelled before going live. The specific-SHA deployment then succeeded. Health and readiness returned 200, the approved-origin preflight returned CORS permission, and an untrusted origin received no `Access-Control-Allow-Origin`.
- Earlier post-origin-update BFF checks passed unauthenticated rejection, Admin login, `/me` with 17 permissions, refresh/session persistence, Orders read, invalid-Origin CSRF rejection, logout and public checkout options (`checkoutAvailable=false`, no payment methods). Metadata creation and Product Type create/read passed. Category, Inventory and Product fixtures passed create/read/update, with cleanup verified. Earlier direct route GETs returned 200. The final browser acceptance and current metrics are recorded below and in [Cloudflare compatibility](04-cloudflare-compatibility.md).

### Runtime verification still required

1. Exercise deployed API-unavailable handling without changing the live API binding or disrupting Render. Review populated Cloudinary media only if existing Dev data is available. Do not upload or create media unexpectedly.
2. Repeat a natural Render sleep recovery that lasts longer than the 75-second Admin readiness window. The observed 1,020-second idle test recovered in 30,397 ms, so it did not exercise the over-window case. Do not add keep-alive traffic or automatically retry mutations.
3. Verify Cloudflare CPU/memory limit outcomes through available non-paid telemetry. The current-version Dashboard snapshot showed four HTTP 503 readiness responses (1.7%), 0.0% exception rate, P99 CPU 62 ms, P99 request/wall duration 10 s and P99 startup 116 ms. The four 503 responses align with two bounded Render wake sequences. Errors by outcome had no data and Worker Logs/Traces are disabled. Do not enable paid logging, upgrade the account or add a paid feature without approval.

The latest Dashboard check confirmed **Workers Free Active** and displayed a pre-existing **R2 Paid** subscription. The Admin Worker has no R2 binding, and no plan or billing setting was changed. Metrics for current version `71a23685-cfe1-4c21-9ae6-7fb61147ad71` showed 230 invocations, four HTTP 503 responses (1.7%), 0.0% exception rate, P99 CPU 62 ms, P99 request/wall duration 10 s and P99 startup 116 ms. The four 503s align with the two bounded readiness-recovery sequences observed during Render wake. Errors by outcome had no data; Workers Logs/Traces are disabled. Cloudflare documents occasional CPU rollover that can put a quantile above the configured limit without a resource-limit error, so the CPU percentile does not by itself establish a CPU-limit failure. Resource-limit outcomes remain unverified. See [Cloudflare compatibility assessment](04-cloudflare-compatibility.md).

Current Cloudflare guidance recommends vinext for Next.js Workers and describes it as beta. The compatibility check found image optimization partially supported, so the prepared configuration serves existing Cloudinary URLs without a paid Cloudflare Images binding. The OpenNext fallback was not build-tested because its dependency install requested an AWS SDK version unavailable in the package registry. See [Cloudflare compatibility assessment](04-cloudflare-compatibility.md).

### Admin security fix and final runtime acceptance — 2026-12-18

- Source review found no implemented password reset handler. The schema allows `RESET_PASSWORD` tokens, but `bootstrapAdmin` rejects a configured password change with `ADMIN_ALREADY_CONFIGURED`.
- The new `pnpm --filter @pod/backend admin:recover` command defaults to check-only. After approval and secure local password setup, it verified Supabase Dev ref `onthsnzokuzripifahpx`, PostgreSQL 17.12, strict client TLS and the intended active Admin. The approved transaction updated the password using Argon2id and revoked all five previously active refresh tokens. A read-only post-check found zero unrevoked tokens. Password values were not logged or written to documentation.
- Existing stateless access JWTs may remain valid for up to 15 minutes after password recovery. No global JWT secret rotation was performed.
- The Admin login form declares `method="post" action="/login"`, renders controls disabled before hydration, and preserves the existing JSON BFF flow after hydration. Three local Playwright regressions passed with fake credentials for delayed JavaScript bundles, JavaScript disabled and Enter submission. Admin Vitest (39), Backend Vitest (103 across 18 files), lint, typecheck, Next.js build, vinext build and Wrangler dry-run passed locally. The generated Next route types were restored by running Next build after vinext before the final typecheck.
- After approval, the login fix was deployed manually to Worker version `71a23685-cfe1-4c21-9ae6-7fb61147ad71` from the local working tree. No Git commit or push was made. New-password login, refresh/logout, session persistence, secure cookies, CSRF rejection, restricted-role denial, seven navigation links and all 14 route responses passed. The temporary restricted-role fixture was cleaned and verified absent.
- A real 1,020-second idle period verified Render sleep recovery. Readiness returned 503 twice then 200, with Admin readiness restored in 30,397 ms. The session remained usable through refresh and logout. Initial readiness was 27,742 ms. Four warm Render readiness samples were 620, 118, 247 and 1,803 ms (median 434 ms). This did not test a recovery lasting beyond the 75-second readiness window. Cloudinary rendering and a separately forced API outage were not tested. Cloudflare's four HTTP 503 responses align with these two readiness sequences. The Dashboard showed 0.0% exception rate but had no outcome data for CPU/memory limits. This earlier Admin acceptance was limited by unavailable telemetry. The current overall Dev status is **DEV_READY_WITH_LIMITATIONS**, with cold-start optimization tracked as backlog.

## Stage 7 — CI/CD migration and Customer Worker deployment

### Implementation state at preparation time — 2026-12-18

Feature commit `514775b801e66d61b1ea8ba91ed4a7691f776458` contains a single GitHub Actions controller for Render API, Admin Worker and Customer Worker deployments. Follow-up commits `4e24bf5ddc35ede1c18bf26b229df11fbc765a24` and `c939c94ad244c4f9b9b6a79175198602cbf49466` set a bounded Backend test worker count and trigger quality-only runs on feature pushes. Local policy/provider tests cover changed-path selection, manual deployment targets, missing credentials/configuration, stale branch SHA, provider errors and deployment polling timeouts. YAML parsing, root quality checks and both Worker dry-runs passed locally. GitHub Actions run #39 at `b647aa9` passed lint, typecheck, unit/policy tests and standard builds, then stopped at the Cloudflare build-variable check because at least one public Customer variable was absent or mismatched. Render/Admin/Customer deployment jobs were skipped. Feature branch pushes do not deploy; provider jobs only run for `dev` pushes or explicit manual dispatch.

The workflow uses provider-specific watermarks `render.backend.sha`, `cloudflare.admin.sha` and `cloudflare.customer.sha`, persisted only after provider and runtime verification. Old Hostless/Netlify watermark namespaces are never used to assert current Render/Cloudflare deployments. Render checks that auto-deploy is Off, sends `commitId`, waits for a terminal deployment result, verifies the exact SHA and health/readiness, and never migrates or seeds a database. Cloudflare builds the checked-out SHA, validates generated Wrangler config, dry-runs, deploys Admin and Customer separately, and verifies deployment ID/version ID/source SHA. Customer automatic deployment is gated by `CUSTOMER_CLOUDFLARE_AUTODEPLOY_ENABLED=false`. A selected frontend waits for Render health/readiness whenever Render is included in the same deployment set.

### Customer source and compatibility

The active handoff branch `feature/customer-deskmat-redesign` at `b2a8f6d` was ancestral to the feature branch at preparation time. No conflicting Customer UI/business-source changes were found. Customer source reads `NEXT_PUBLIC_API_BASE_URL` in `frontend/customer/src/lib/catalog.ts`; product metadata reads `NEXT_PUBLIC_SITE_URL`. The API origin is `https://web-lot-chuot-api-dev.onrender.com`. The confirmed Customer Worker origin is `https://web-lot-chuot-customer-dev.lengochao123-27102004.workers.dev`.

Vinext compatibility reported 13 supported, 2 partial and 0 unsupported APIs. The partial areas are Next Image optimization and `reactStrictMode` wrapping. Customer tests passed 13/13, lint/typecheck, standard Next build, Vinext build and Wrangler dry-run passed locally. The dry-run was about 2.16 MiB total / 610 KiB gzip. This work only adds adapter/deployment configuration and dependencies. It does not change any Customer UI or business behavior. The large customizer client chunk and Worker CPU/memory optimization are intentionally deferred.

The current Customer cart uses localStorage preview records; no BFF, auth session, backend guest-cart cookie or real order/checkout flow is implemented. The checkout order-confirmation control remains disabled. Do not claim guest cookie/session or actual checkout acceptance from HTTP route checks.

### Historical Customer deployment checklist — completed 2026-12-19

This checklist documents the initial owner-operated rollout. The Customer Worker now exists and its deployment and read-only HTTP smoke passed in run #49. Do not interpret the create-if-absent and pending-origin steps below as current state. Current deployment identities and acceptance limits are recorded in the final status section.

1. In the verified Cloudflare account, confirm Workers Free is active and `web-lot-chuot-customer-dev` is absent. The target should have `workers.dev` enabled. Do not attach a domain, enable Git integration, change the paid plan or create a paid service.
2. In a clean checkout of the approved feature-branch commit, set only the two public build origins in the local shell. Do not paste API/Render/Cloudflare credentials into chat or Git:

   ```powershell
   $env:NEXT_PUBLIC_API_BASE_URL = 'https://web-lot-chuot-api-dev.onrender.com'
   $env:NEXT_PUBLIC_SITE_URL = 'https://web-lot-chuot-customer-dev.lengochao123-27102004.workers.dev'
   pnpm --filter @pod/customer build:vinext
   pnpm --filter @pod/customer exec wrangler deploy --dry-run --config dist/server/wrangler.json
   ```

3. Inspect the generated `frontend/customer/dist/server/wrangler.json`. Confirm name `web-lot-chuot-customer-dev`, `workers_dev: true`, compatibility date `2026-11-10`, `nodejs_compat`, static `ASSETS`, and no database, JWT or customer credentials. Confirm `NEXT_PUBLIC_API_BASE_URL` and `NEXT_PUBLIC_SITE_URL` were embedded only as intended public server-build values.
4. Confirm the local Wrangler account with `pnpm --filter @pod/customer exec wrangler whoami`. Deploy from the selected commit and record the output's exact URL, version/deployment ID and source SHA:

   ```powershell
   pnpm --filter @pod/customer exec wrangler deploy --config dist/server/wrangler.json --message "source-sha:<full-40-character-SHA>" --var "SOURCE_COMMIT_SHA:<full-40-character-SHA>"
   ```

   Wrangler OAuth is convenient for this one owner-operated deployment. For GitHub Actions, create a separate least-privilege account-scoped API token restricted to the two Workers.

5. Run the read-only smoke checks in the Actions workflow or from the workspace after the exact live URL is known. Verify health/readiness, Customer page routes, product details if a catalog product exists, checkout preview protection and image delivery. Then use a real browser to inspect navigation, images, localStorage cart persistence and checkout's disabled state. These checks do not establish a backend guest-cart cookie/session, Customer login or order creation because those features are not integrated.
6. Only after the Worker URL is confirmed and the agreed smoke checks pass, update Render `CUSTOMER_ORIGIN` to that exact origin. Leave `ADMIN_ORIGIN` unchanged. The Render environment update restarts the service, so immediately recheck health/readiness and exact-origin CORS. Do not change database roles, JWT secrets, checkout flags or unrelated environment values.

### GitHub Actions repository configuration

In repository settings, open **Settings → Secrets and variables → Actions**. Under **Secrets**, add:

| Secret | Purpose |
|---|---|
| `RENDER_API_KEY` | Render API authentication, restricted to the Dev service/deploy operation where the provider permits. |
| `CLOUDFLARE_API_TOKEN` | Wrangler deploy and deployment-list verification. Create a dedicated account-scoped token with Workers edit/deploy access limited to `web-lot-chuot-admin-dev` and `web-lot-chuot-customer-dev`. Never use the Global API Key. |

Under **Variables**, add:

| Variable | Value |
|---|---|
| `RENDER_SERVICE_ID` | The Render Dev Web Service ID from its dashboard. |
| `CLOUDFLARE_ACCOUNT_ID` | Account identifier for the verified Workers account. |
| `NEXT_PUBLIC_API_BASE_URL` | `https://web-lot-chuot-api-dev.onrender.com` |
| `NEXT_PUBLIC_SITE_URL` | The exact deployed Customer Worker origin, after Wrangler confirms it. |
| `CUSTOMER_CLOUDFLARE_AUTODEPLOY_ENABLED` | `false` until live Customer smoke acceptance is complete. |

Add repository settings values through the GitHub UI or approved secure secret management. Do not put values into workflow YAML, source files, issue comments or chat. Keep `DATABASE_URL`, `AUTH_JWT_SECRET`, bootstrap/recovery passwords and database CA out of Actions because deploy jobs do not need them.

The controlled workflow was exercised with manual dispatch. Run #46 verified Render/Admin and run #49 verified Customer at exact SHA with provider IDs, active versions, health/readiness and successful Customer smoke. Feature-branch dispatches do not persist deployment watermarks. The documented choices remain `customer`, `admin`, `backend-admin`, `backend`, `all` or `both`. Automatic Customer deployment remains disabled in the verified configuration.

### Rollback

Keep Hostless and Netlify services, environment settings and their prior workflow history for the agreed rollback window. New workflow jobs do not target them and do not read their old watermarks. Roll back a Worker through its Cloudflare deployment history to the recorded prior version, or redeploy the exact recorded source SHA. Render rollback uses its deployment history and the prior verified SHA. Recheck health/readiness after any rollback. Do not delete prior services, switch domains, reset Supabase or merge `dev` as part of rollback. No rollback here means copying old provider data; Supabase's fresh Dev database is separate and Aiven remains untouched.

## Provider status and rollback

Use the dated evidence below and the linked readiness report for actual provider state. This runbook is operational guidance and is not itself deployment evidence.

A failed fresh database initialization leaves Aiven untouched. Before Supabase accepts new writes, application routing may return to the existing provider path if that route is still verified. After Supabase accepts new Dev writes, switching back to Aiven loses those new records unless the owner treats them as disposable or separately exports/recreates them. This decision concerns only data created after the fresh Supabase setup. Old Aiven data is never copied into or erased by this plan.

Hostless, Netlify and Aiven remain available for rollback. Provider retirement, DNS changes and secret rotation require separate approval and evidence.

## Final migration status — 2026-12-19

The infrastructure migration and controlled provider workflow are operational for Dev. Run #46 deployed and verified Render and Admin. Run #49 deployed and verified Customer and passed the corrected Customer smoke. The smoke verified Render health/readiness, 14 listed Customer routes, initial preview-only checkout protection and hero image delivery. A separate direct run produced the same result. Customer product detail lacked a linked catalog fixture. Exact-origin CORS was verified for both Worker origins and an untrusted origin. Checkout and order cancellation remain fail-closed.

This is bounded infrastructure and HTTP acceptance. It is not full Customer business acceptance. Customer authentication, durable guest-cart/session, product-detail data and real order/payment flows remain incomplete. Admin browser acceptance has not been repeated against its current Worker version. Extended cold-start and sleep-recovery optimization is backlog, not a Dev readiness blocker. Watermarks are not persisted by feature-branch manual runs. Keep Aiven, Hostless and Netlify available for rollback. No `dev` merge or legacy service retirement occurred.
