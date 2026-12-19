# Render Backend compatibility assessment

**Reviewed:** 2026-12-19
**Target:** one Render Free Docker Web Service in Singapore.
**Readiness:** **DEPLOYED, DATABASE READY, HEALTH/READINESS PASSED**. Render deployment `dep-dcioe7qfngtc73eb8m40` is live at `https://web-lot-chuot-api-dev.onrender.com` on source SHA `2a5c54bd5a928f7e0fa5969a4e34b0e454cc4ad0`. Run #46 verified the exact SHA, health and readiness. A direct read-only Customer smoke on 2026-12-19 again passed health/readiness. The owner configured restricted `pod_runtime` with strict TLS and hostname verification; auto-deploy remains Off. Render Free application utilization metrics remain unavailable. Earlier scoped Admin/API and fail-closed checkout/cancellation checks are recorded below.

## Owner update — 2026-12-18

Render Free sleep is accepted for this Dev environment. Admin source checks `/api/v1/health/ready` on entry, performs up to six sequential GET checks with a two-second delay, and exposes a manual reconnect action after that bounded window. The BFF normal-request timeout is configurable with a 10-second default. Readiness has a separate configurable 10-second default. No keep-alive traffic is planned. One earlier sleep/wake event was confirmed in Render logs at 24.4 seconds. A later first probe after more than 90 minutes between our probes took 28.8 seconds, with matching current sleep logs not inspected.

## Execution update — 2026-12-18

The ignored local `backend/.env` now uses the Supabase `pod_runtime` Session Pooler URL, the verified project CA path, and `PG_POOL_MAX=3`. The Supabase `postgres` URI remains separate for operator-only tasks. `db:check`, `db:app-check`, Backend build, lint, typecheck, 103 unit tests, and a compiled production-mode startup/readiness check passed locally. The compiled app returned liveness and readiness `200`; checkout options remained unavailable with no payment methods. The local startup harness measured about 4.5 seconds to listen, 40 ms for a warm readiness request and about 226 MB RSS for the instrumented Node/tsx process. These are local observations, not Render cold-start or Free-instance capacity measurements.

The reviewed source and configuration are published to `origin/feature/cart-checkout-order-management`. `origin/dev` remains at the base SHA `44d4e5de510cc1aecf11934a36095306b929dd53`; no merge or push to `dev` occurred. The local Docker daemon was unavailable, but Render's remote build succeeded. The Dashboard confirms Free, Singapore, the feature branch and exact SHA. Auto-deploy is Off. The current runtime and measurement findings are recorded below.

The existing Dockerfile installs Node 22 Bookworm and pnpm `11.9.0`, builds the root pnpm workspace with frozen lockfile, installs production dependencies and runs as non-root. Render successfully built and started this Docker image for the verified SHA. The existing Docker path remains selected. See [Render's Node version guidance](https://render.com/docs/node-version), [native runtime guidance](https://render.com/docs/native-runtimes), and [Docker guidance](https://render.com/docs/docker).

## Source inspection

| Concern | Source evidence | Assessment |
|---|---|---|
| Monorepo and package manager | Root `package.json` pins pnpm 11.9.0 and requires Node `>=22.18.0`, pnpm `>=11.0.0`. `pnpm-workspace.yaml` includes Backend, Admin, Customer, and Global. | Docker build context must be repository root so the workspace lockfile and all workspace package manifests are available. |
| Runtime | `backend/Dockerfile` uses `node:22-bookworm-slim` for pnpm/build stages and final runtime. Entrypoint is `node dist/src/main.js`. Backend has Node 22 types and ESM. Render native Node services currently default to Node 24.22.1 unless pinned. | The remote Docker build passed for the deployed SHA and keeps the existing Node 22 baseline. A native service remains a fallback only with explicit version pinning and a verified install path. |
| Framework and production dependencies | Fastify 5.12.8, `pg` 8.23.1, Drizzle ORM 0.45.4, `pg-boss` 12.38.2, Pino 10.4.0, Cloudinary 2.11.0, Argon2 0.45.2. | No Render-specific runtime package is needed for the API. |
| Native dependency | Argon2 is included in root pnpm build-allowlist. Identity source uses Argon2id with `memoryCost=65536`, `timeCost=3`, and `parallelism=1`. Docker dependency installation and runtime use the same Node 22 Bookworm family. | The remote build and one live login verified the deployed Linux native binary and a single low-concurrency path. Concurrent hash memory/CPU impact remains unknown. Preserve the current Argon2id parameters. No security downgrade is proposed. |
| Build | Docker stages install the frozen root workspace, build only `@pod/backend`, install production dependencies, and copy compiled Backend outputs into a non-root runtime. | Render built the deployed SHA successfully with root context and the existing Dockerfile. Keep the root workspace context for future source builds. |
| Server | Production config binds `0.0.0.0` and reads `PORT`. Render defaults `PORT` to `10000`, which can override the image's local default of `4000`. Fastify handles `SIGTERM` and closes the app/database lifecycle. | Compatible with Render's port model. The Docker service deployed and started successfully. Render-side graceful shutdown remains untested. |
| Health | `GET /api/v1/health` and `GET /api/v1/health/ready` returned public HTTP 200 after runtime configuration. Before the owner configured the database variable, readiness returned `503 DATABASE_UNAVAILABLE`. Dashboard Health Check Path is `/api/v1/health`. | Keep liveness for Render's platform check and readiness for Admin and acceptance. Render-side graceful shutdown and periodic health-check cadence have not been independently verified. |
| Filesystem | Image includes compiled code and copied media path config. `.dockerignore` excludes local certs, env files, dependencies, dumps and local data. | Do not persist product/customer media or database files locally. Use Cloudinary and PostgreSQL. Supply provider CA with base64 runtime config or a deliberately mounted secret file. |
| Workers | `backend/src/worker.ts` has empty business registrations and warns when started with no handlers. `QUEUE_DATABASE_URL` is required by worker startup in production. | Do not deploy a second service yet. Render Free has no Free Background Worker type. Queue schema provisioning and role setup remain operator work if a handler is approved later. |

## Deployment mode comparison

| Option | Advantages | Gaps for this repository | Recommendation |
|---|---|---|---|
| Native Node Web Service | Simpler platform-managed Node build and process setup. | Root monorepo `pnpm` workspace and lockfile are required. Native Argon2 build/runtime consistency and filter installs need a dedicated command design. | Keep as a fallback only if Render's native runtime proves the exact pnpm workspace and Argon2 flow cleanly. |
| Docker Web Service with `backend/Dockerfile` | Existing pinned Node 22 image, root lockfile installation, frozen workspace, native addon build/runtime compatibility, non-root runtime and explicit start command. Hostless historically ran this Dockerized Backend. | Render's remote build passed. Dashboard shows 512 MB memory and 0.15 CPU for this Free service. App readiness, memory/CPU usage and request behavior need further measurement. | **Selected and deployed**. No Dockerfile edit was needed for the successful build. |

Render's monorepo guidance says files outside the configured root directory are unavailable at build time. The deployed service uses repository root `.` and Docker context `.`, with `backend/Dockerfile`. Render Dashboard confirms this service is Free in Singapore, with 512 MB memory and 0.15 CPU. The service idles after 15 minutes without inbound traffic and may take about one minute to wake. Two single wake samples are available, 24.4 seconds with a log-confirmed sleep event and a later 28.8-second first probe after a long gap without checking corresponding logs. The Free filesystem is ephemeral, a service may restart at any time, and unusually high outbound traffic to external databases/APIs can cause suspension. See [Render Free services](https://render.com/docs/free) and [monorepo support](https://render.com/docs/monorepo-support).

## Free limits checked on 2026-12-17

| Limit | Current published guidance | Impact |
|---|---|---|
| Compute | Provider guidance reviewed on 2026-12-17 listed 512 MB RAM and 0.1 CPU. On 2026-12-18, the Render Dashboard showed 512 MB and 0.15 CPU for this service. | Tight budget for Node, Fastify, schemas, PostgreSQL pool, logging and Argon2 login. Dashboard application memory/CPU graphs are unavailable on Free, so peak RSS and CPU remain unknown. |
| Idle and wake | Spins down after 15 minutes without inbound traffic and takes about one minute to wake. Spun-down time does not consume instance hours. | Admin now allows a bounded readiness window of about 70 seconds at default settings. A later business request retains its separate 10-second default timeout. Do not send periodic keep-alive traffic. |
| Monthly instance time | 750 Free instance hours per workspace/month. | One service fits a typical month alone, while additional services share the workspace allowance. |
| Outbound bandwidth | Hobby workspace includes 5 GB/month, then overage may bill when payment is attached. | Backend responses and outbound calls to Supabase/Cloudinary consume budget. For a strict $0 goal, monitor usage and accept suspension behavior instead of paid overage. |
| Build pipeline | Current Render pricing lists 500 standard build minutes/month on Hobby, with paid overage. | Use frozen, cached Docker layers. Monitor usage before repeated failed builds. |
| Storage and restart | Free filesystem is ephemeral. Free Web Services can restart at any time and cannot attach persistent disks. | No reliance on local writes, caches that must survive restart, or local upload storage. |
| Scaling and jobs | A Free Web Service is one instance, cannot scale horizontally, use shell access, run one-off jobs or receive private traffic. Free service types omit Background Worker. | Do not put scheduled/order processing on this API process. No current business worker handler requires separate deployment. |
| Network | Public external access is available, but high service-initiated traffic such as external database requests can trigger suspension. Outbound ports 25, 465 and 587 are blocked. | Supabase is a remote DB. Watch outbound traffic. Direct SMTP integration is not viable on those ports. |
| Region | Render Dashboard confirms Singapore (Southeast Asia) for the deployed Free service. | The selected service region is verified. |

Official provider sources: [Free services](https://render.com/docs/free), [compute plans](https://render.com/docs/compute-plans), [Docker](https://render.com/docs/docker), [monorepo support](https://render.com/docs/monorepo-support), [regions](https://render.com/docs/regions), [health checks](https://render.com/docs/health-checks), [deploys](https://render.com/docs/deploys), [outbound bandwidth](https://render.com/docs/outbound-bandwidth), [pricing](https://render.com/pricing), and [API deploy reference](https://api-docs.render.com/reference/create-deploy). Limits can change. Recheck before implementation.

## Observed service settings

| Setting | Value | State |
|---|---|---|
| Name | `web-lot-chuot-api-dev` | Confirmed in Dashboard |
| Type | Web Service, Docker | Confirmed in Dashboard |
| Plan | Free | Confirmed in Dashboard |
| Region | Singapore | Confirmed in Dashboard |
| Branch | `feature/cart-checkout-order-management` | Reviewed source is pushed to this feature branch. Verify the exact remote tip before manual deploy. |
| Root directory | Repository root `.` | Required to preserve pnpm monorepo context |
| Dockerfile | `backend/Dockerfile` | Existing path, relative to repo root |
| Docker context | Repository root `.` | Required for root package/lock/workspace files |
| Docker command | Unset, use Docker `CMD` | Existing image starts `node dist/src/main.js` |
| Health check | `/api/v1/health` | Set and verified in Dashboard during runtime verification. Public liveness returned 200. |
| Auto-deploy | Off | Confirmed in Dashboard and kept disabled during verification. |
| Scaling | One Free instance | Matches Free service constraints |
| Media and persistent state | Cloudinary and PostgreSQL | Never use service filesystem for durable state |

`render.yaml` remains a source draft and was not synced. The owner-created service is verified in Dashboard. Its Health Check Path is `/api/v1/health`. Logs show unmatched root `HEAD` and `GET` requests before Render marked the service live. The source of those earlier probes was not established. The deployment is confirmed at the exact SHA, and database readiness was accepted through live 200 checks and scoped API tests.

### Dashboard configuration reference

The owner-created service already exists, and its exact deployment is verified. Continue on that service rather than creating a duplicate. Its Dashboard confirms Free in Singapore and auto-deploy Off. The owner confirms the runtime `DATABASE_URL` uses `pod_runtime` with `sslmode=verify-full`; TLS and the role safety guard report no errors. Secret values were not inspected or recorded. Render `ADMIN_ORIGIN` and `CUSTOMER_ORIGIN` are configured to the exact deployed Cloudflare Worker origins. Direct CORS checks allowed each expected origin and omitted `Access-Control-Allow-Origin` for an untrusted origin.

1. Keep using the existing service. Dashboard confirms the feature branch and live SHA `51e5b5af013c63b544d2eb3667c0c5ba2f5cc626`, Free plan, Singapore region, auto-deploy Off and Health Check Path `/api/v1/health`.
2. The owner confirms the database runtime uses `pod_runtime` through Supabase with `sslmode=verify-full`. Render liveness/readiness, TLS configuration and the database role guard were verified. Do not substitute the Supabase `postgres` operator URI.
3. Set `ADMIN_ORIGIN` only after an Admin Worker hostname is approved and deployed. Leave `CUSTOMER_ORIGIN` for its separate Customer deployment. No origin values were changed in this task.
4. For any later approved environment change, use Render's Environment screen and keep secrets out of Git, logs, screenshots and chat. Verify the deployed SHA, readiness, TLS and role guard afterward.

## Runtime, security, and environment requirements

- Keep `DATABASE_URL` TLS-enabled and certificate-verified. For a Render container, provide the Supabase CA through `DATABASE_SSL_CA_BASE64`. Source retains an Aiven fallback certificate path for rollback/legacy setup. The local `.env.example` points to the Supabase CA path, and Render uses the Base64 CA variable. TLS verification must remain enabled.
- Runtime role must be a restricted Supabase custom role. Backend production startup detects superuser, `CREATEDB`, and `CREATEROLE` privileges and disables Admin writes if any are present or role inspection fails.
- `PG_POOL_MAX` currently defaults to 4 and accepts 1–10. **Proposed initial value: 3**, then validate with one Render instance and a Supabase pooler. This is an estimate for the spike, not a measured optimum.
- Do not pass `AUTH_JWT_SECRET`, Cloudinary credentials, PostgreSQL connection strings or CA contents to the frontend or Docker build. Keep API origins and policy values server-side.
- The runtime writes no durable user data locally. Confirm temporary paths used by Node/Argon2 remain safe under container limits.
- Use structured logs, preserve redaction, and avoid logging connection URLs, JWTs, guest tokens or private media URLs.

### Render environment classification

| Classification | Variables | Handling |
|---|---|---|
| Required runtime | `NODE_ENV=production`, `PORT=10000`, `PG_POOL_MAX=3`, `DATABASE_URL`, `DATABASE_SSL_CA_BASE64`, `AUTH_JWT_SECRET`, `CUSTOMER_ORIGIN`, `ADMIN_ORIGIN` | `DATABASE_URL` must contain only the `pod_runtime` Session Pooler credential with `sslmode=verify-full`. Provide the exact Supabase CA. Origins must be approved HTTPS origins. Render may generate the JWT secret once. Never set the `postgres` operator URI. |
| Optional runtime | `LOG_LEVEL`, `PRODUCT_MEDIA_MAX_PER_PRODUCT`, `PRODUCT_MEDIA_NAMESPACE`, all three `CLOUDINARY_*` values | Cloudinary is all-or-none. Add all three secrets together only if the approved Dev media configuration is available. `PRODUCT_MEDIA_NAMESPACE` must be set when Cloudinary is enabled. |
| Fail-closed policy | `CHECKOUT_COD_ENABLED=false`, `ORDER_CANCELLATION_ENABLED=false`, shipping/tax amounts left empty | Keep checkout and cancellation closed. No payment, COD, shipping or tax policy is approved by this deployment phase. |
| Operator-only | `SUPABASE_URI`, `ADMIN_BOOTSTRAP_*`, migration confirmation variables | Use only in an authorized controlled operator shell. Do not put these values in Render. No migration or seed command belongs in container startup. |
| Local-only | `SUPABASE_SSL_CA_PATH`, `POD_RUNTIME_PASSWORD`, local `HOST`/`PORT`, `DATABASE_SSL_CA_PATH` | Keep in ignored local files or secure local environment. Render receives the runtime URI and CA Base64 only. `QUEUE_DATABASE_URL` remains unset. |

`render.yaml` is a local draft. Its secrets use Render's `sync: false` or generated-value mechanisms and contain no secret values. Render asks for `sync: false` values only during initial Blueprint creation, so later secret changes must be made through Dashboard. Do not sync the Blueprint until the owner approves creation and the existing service inventory has been checked. See [Render Blueprint secret handling](https://render.com/docs/blueprint-spec#prompting-for-secret-values).

## Runtime verification update — 2026-12-18

- Dashboard confirms the Render Free Docker service in Singapore on feature SHA `51e5b5af013c63b544d2eb3667c0c5ba2f5cc626`. Remote frozen pnpm installation, Argon2 native build, Backend build, image publication and service startup succeeded. Auto-deploy is Off. Health Check Path was set to `/api/v1/health` and verified in Dashboard.
- Dashboard shows checkout and order-cancellation policy flags remain disabled. The owner confirms `DATABASE_URL` uses restricted `pod_runtime` and `sslmode=verify-full`; Render reports no TLS or role-guard errors. Liveness and readiness returned 200, and the OpenAPI document includes business routes.
- Admin login and refresh/logout passed. Unauthenticated protected identity and Catalog requests returned 401. Authenticated `/me` returned 17 permissions, with Catalog/Inventory/Order read access. Public Products/Categories/Product Types and Admin Catalog, Product Types, Categories, Inventory items and Orders reads returned 200 with zero records. A temporary empty Cart was initialized and removed with one-row cleanup.
- Checkout options returned 200 with `checkoutAvailable=false` and no payment methods. A synthetic checkout returned `503 CHECKOUT_UNAVAILABLE`. Cancellation against a randomly generated, prechecked nonexistent Order returned `409 ORDER_CANCELLATION_POLICY_UNCONFIGURED`. No Order was changed. Authenticated denial for an account lacking permission was not tested.
- Five sequential warm samples per endpoint returned 200. Median liveness was 112 ms, readiness 99 ms, public Products 98 ms, Admin Products 103 ms, Inventory 103 ms and Orders 116 ms. One Admin login measured 1,273 ms and refresh 559 ms. The first liveness probe after more than 90 minutes between our probes took 28.8 seconds. Render logs for that sample were not checked, so label it as a recovery-like first request rather than a confirmed cold start. A separate 24.4-second sleep-recovery sample was confirmed in logs. Dashboard shows 512 MB RAM and 0.15 CPU, but Free does not expose application utilization.
- Local vinext Worker preview reached the live Render API through the Admin BFF. Readiness, login, secure HttpOnly SameSite cookies, `/me`, Catalog read, refresh, CSRF denial and logout passed. The local preview did not run against a sleeping Render service and is not a deployed Cloudflare result.

## Performance risk and benchmark plan

The warm request samples and two isolated wake observations do not constitute a workload benchmark. The local 226 MB RSS includes a `tsx` verification harness and is not a Render memory measurement. Render Dashboard application memory/CPU graphs are not available on Free. The Dashboard shows a 0.15 CPU limit for this service, which may constrain synchronous password hashing and transaction-heavy work. Current Argon2id uses 64 MiB memory cost per hash, so concurrent password verification can consume a material portion of the 512 MB service memory. Preserve the approved parameters. A single live login response took 1.27 seconds, but concurrent login CPU/RSS and p95 remain unknown.

Measure after an isolated target deployment with a disposable/approved Dev environment. Never benchmark Hostless or production-like shared services without approval.

| Scenario | Metrics to record | Proposed initial Dev expectation |
|---|---|---|
| Cold startup | Container start to `health/ready`, peak RSS, exit/restart reason | Record distribution after natural idle, first request may include about one minute platform wake. |
| Warm liveness/readiness | p50/p95, DB query time, errors | Proposed p95 under 1 second. |
| Login | p50/p95, peak RSS, CPU per login, simultaneous Argon2id hashes at current 64 MiB memory cost | Proposed p95 under 2 seconds warm at one user. Test rate limits and preserve current Argon2id parameters. |
| Catalog list/detail | p50/p95, query count/duration, response bytes, RSS | Proposed p95 under 2 seconds warm at 1 and 5 users. |
| Inventory list and aggregate product save | p50/p95, lock wait, transaction time, RSS | Record at 1 and 5 users, checking shared Inventory and optimistic-concurrency paths. |
| Cart validation and checkout | p50/p95, row locks, transaction rollback, DB errors, duplicate behavior | Do not enable or write-test against shared Dev until policy and disposable test target are approved. Keep all PostgreSQL cases NOT RUN until executed. |
| 1/5/10 concurrent requests | p50/p95, error rate, max RSS, event-loop delay, DB pool waiting | 1 and 5 users are expected Dev baseline. 10 users is a stress-boundary check, not a promise of acceptable performance. |
| Idle and recovery | idle interval, first-request failure/latency, readiness recovery | Record one natural 15-minute sleep/wake cycle. No synthetic keep-alive. |

Track memory headroom, CPU saturation, database pool queue time, Supabase latency, query count, lock wait, cold-start impact, Render restart/health events and monthly egress. A practical **PROPOSED** alert point is sustained RSS above 400 MB or repeated OOM/restarts. Reassess after measured baseline rather than changing hash strength.

### BFF timeout

The Admin readiness client retries only the existing read-only readiness GET, up to six times with two-second gaps within a 75-second total window. A local Worker BFF request returned Render readiness in 1.73 seconds while the Backend was warm. Render's 28.8-second recovery-like first probe should fit within the overall retry window, but that scenario was not run through the local BFF and no Cloudflare Worker is deployed. The per-request readiness timeout defaults to 10 seconds, so a slow wake may take multiple bounded attempts. Network errors remain availability responses, not proof of sleep. Refresh failures preserve session cookies, and mutations are not automatically retried. Customer source remains untouched and has no Customer BFF route.

## Readiness matrix

| Area | Compatibility | Evidence | Required change | Risk | Status |
|---|---|---|---|---|---|
| Node 22 / Fastify | Verified on deployed Docker runtime | Render remote build passed, liveness/readiness returned 200, and scoped APIs/Auth checks passed | Keep existing Docker path and approved runtime settings | Capacity/concurrency remains unknown | VERIFIED FOR DEPLOYED SHA |
| Workspace Docker build | Verified on Render | Dockerfile build used the root workspace, frozen pnpm lockfile, Node 22 image and completed Backend build. | Keep root context and `backend/Dockerfile` | Future source commits still require build verification | VERIFIED FOR DEPLOYED SHA |
| Argon2 | Native module and one live login verified | Render Docker build succeeded; login returned 200 in 1.27 seconds | Test only at low concurrency within rate limits | Concurrent CPU/RSS remain unknown | VERIFIED, CAPACITY UNMEASURED |
| API health and graceful shutdown | Liveness and readiness verified | Both public health endpoints returned 200 with configured Supabase connection | Render-side graceful shutdown was not tested | Current readiness works; lifecycle evidence is partial | READY WITH CONDITIONS |
| Free capacity and $0 | Warm latency sampled; utilization unknown | Dashboard confirms 512 MB memory and 0.15 CPU; Free hides app metrics | Keep request rate modest, observe errors and limits. Do not upgrade or add paid services | No p95 load test, RSS or CPU usage | DEPLOYED, CAPACITY UNMEASURED |
| Always-on background worker | Not suitable on Free and not required by current handlers | Worker registration list empty, background workers excluded from Free service types | Defer until business handlers and runtime plan are approved | No reservation expiry automation | BLOCKED for continuous Free worker |
| Singapore placement | Confirmed in Dashboard | Service details display Singapore (Southeast Asia) | None for the existing service | None identified for location | VERIFIED |
| Render service/Dashboard access | Existing service and deployment inspected | Dashboard service and exact live SHA verified; no Render API key is configured locally | Use Dashboard for future owner-approved environment changes | Keep secrets out of logs and reports | VERIFIED |

## Implementation file plan

| File | Change later | Classification | Dependency and test |
|---|---|---|---|
| `backend/Dockerfile` | No change identified by static assessment | Not needed unless target build proves otherwise | Run frozen Render Docker build, inspect image and Argon2 native load |
| `.dockerignore` | No change identified | Not needed | Check target build context contains lock/workspace files and no credentials |
| `.github/workflows/ci.yml` and `.github/scripts/` | Add Render deployment job, exact SHA selection and verification | Required | Quality pass, exact commit, health check, no stale or duplicate deploy |
| GitHub Actions secrets/variables | Add scoped Render API key and service ID | Required for API-driven deploy | Verify least-scope credential without logging it |
| `backend/core/database/tls.ts`, `backend/.env.example` | Provider-neutral TLS diagnostics, Supabase CA path example and initial pool setting | Applied and runtime verified | Render connects with `pod_runtime`, strict CA/hostname verification and `PG_POOL_MAX=3`. Aiven remains unchanged for rollback. |
| Admin BFF route, readiness helper and Admin shell | Configurable normal/readiness timeouts, bounded health GET retries and cookie-preserving transient refresh failures | Deployed and verified; run #46 confirms Worker source and active version | Earlier version's browser checks passed. Current-version browser checks remain open. Extended cold-start optimization is backlog. |
| `render.yaml` | Draft Blueprint for one Free Docker Web Service with secrets omitted and auto-deploy disabled | Retained as a source draft, not synced | Render Dashboard configuration and deployment ID are the operational record. |

Further detail is in [CI/CD plan](05-cicd-migration-plan.md), [cutover runbook](06-execution-and-cutover-runbook.md), and [final readiness](08-final-readiness-report.md).
