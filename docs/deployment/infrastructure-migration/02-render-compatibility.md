# Render Backend compatibility assessment

**Reviewed:** 2026-12-18
**Proposed target:** one Render Free Docker Web Service in Singapore if account and Free plan selection allow it.
**Readiness:** **LOCAL PREPARATION VERIFIED; DASHBOARD SETUP PENDING**. The owner authorized the Render Dev phase. Confirm Free-plan and Singapore availability and check the workspace for an existing service before creating or syncing the service. Deployment verification requires the owner-created Dashboard service or Render API access.

## Owner update — 2026-12-18

Render Free sleep is accepted for this Dev environment. Admin source now checks `/api/v1/health/ready` on entry, performs up to six sequential GET checks with a two-second delay, and exposes a manual reconnect action after that bounded window. The BFF normal-request timeout is configurable with a 10-second default. Readiness has a separate configurable 10-second default. No Render service was created or benchmarked, and no keep-alive traffic is planned. These updates supersede the earlier recommendation to choose a cold-start strategy before implementation.

## Execution update — 2026-12-18

The ignored local `backend/.env` now uses the Supabase `pod_runtime` Session Pooler URL, the verified project CA path, and `PG_POOL_MAX=3`. The Supabase `postgres` URI remains separate for operator-only tasks. `db:check`, `db:app-check`, Backend build, lint, typecheck, 103 unit tests, and a compiled production-mode startup/readiness check passed locally. The compiled app returned liveness and readiness `200`; checkout options remained unavailable with no payment methods. The local startup harness measured about 4.5 seconds to listen, 40 ms for a warm readiness request and about 226 MB RSS for the instrumented Node/tsx process. These are local observations, not Render cold-start or Free-instance capacity measurements.

The reviewed source and configuration are published to `origin/feature/cart-checkout-order-management`. `origin/dev` remains at the base SHA `44d4e5de510cc1aecf11934a36095306b929dd53`; no merge or push to `dev` occurred. The Docker daemon is unavailable, so the image build was not run. No Render API key or service ID is configured locally, and no Dashboard inventory was accessible. Free-plan, Singapore eligibility and auto-deploy state remain unverified. No Render resource was created manually. An automatic deployment to a pre-existing service triggered by the branch push cannot be ruled out.

For a newly created native Node service, Render's current default is Node `24.22.1`. The root `engines.node` range is unbounded above (`>=22.18.0`), so a native service would need an explicit Node 22 version pin to match the existing Docker baseline. The existing Dockerfile installs Node 22 Bookworm and pnpm `11.9.0`, builds the root pnpm workspace with frozen lockfile, installs production dependencies and runs as non-root. Docker remains the preferred first deployment path because it reuses the repository's tested packaging design. Its compatibility with Render itself remains unverified. See [Render's Node version guidance](https://render.com/docs/node-version), [native runtime guidance](https://render.com/docs/native-runtimes), and [Docker guidance](https://render.com/docs/docker).

## Source inspection

| Concern | Source evidence | Assessment |
|---|---|---|
| Monorepo and package manager | Root `package.json` pins pnpm 11.9.0 and requires Node `>=22.18.0`, pnpm `>=11.0.0`. `pnpm-workspace.yaml` includes Backend, Admin, Customer, and Global. | Docker build context must be repository root so the workspace lockfile and all workspace package manifests are available. |
| Runtime | `backend/Dockerfile` uses `node:22-bookworm-slim` for pnpm/build stages and final runtime. Entrypoint is `node dist/src/main.js`. Backend has Node 22 types and ESM. Render native Node services currently default to Node 24.22.1 unless pinned. | Docker keeps the existing Node 22 baseline. A native service is possible only with explicit version pinning and a verified install path. Actual Render build was not run. |
| Framework and production dependencies | Fastify 5.12.8, `pg` 8.23.1, Drizzle ORM 0.45.4, `pg-boss` 12.38.2, Pino 10.4.0, Cloudinary 2.11.0, Argon2 0.45.2. | No Render-specific runtime package is needed for the API. |
| Native dependency | Argon2 is included in root pnpm build-allowlist. Identity source uses Argon2id with `memoryCost=65536`, `timeCost=3`, and `parallelism=1`. Docker dependency installation and runtime use the same Node 22 Bookworm family. | Each concurrent hash can require roughly 64 MiB for memory cost, plus runtime overhead. Preserve the current Argon2id parameters. Confirm the Linux native binary and concurrent login memory/CPU impact in a target build and benchmark. No security downgrade is proposed. |
| Build | Docker stages install the frozen root workspace, build only `@pod/backend`, install production dependencies, and copy compiled Backend outputs into a non-root runtime. | Existing Dockerfile is the lowest-change option. It has root-relative workspace copies and needs repo root as Docker context. |
| Server | Production config binds `0.0.0.0` and reads `PORT`. Render defaults `PORT` to `10000`, which can override the image's local default of `4000`. Fastify handles `SIGTERM` and closes the app/database lifecycle. | Compatible with Render's port and shutdown model. The proposed Blueprint sets `PORT=10000`. Verify the actual Render shutdown event after deployment. |
| Health | `GET /api/v1/health` is a cheap liveness route. `GET /api/v1/health/ready` executes a database query and returns `503` when PostgreSQL is unavailable. Render HTTP checks require a `2xx`/`3xx` within five seconds. The database client allows a five-second connection timeout and seven-second query timeout. | Use `/api/v1/health` for Render's restart/deploy probe. Keep `/api/v1/health/ready` for Admin's user-facing readiness and API acceptance. A pooler or Supabase wake-up can exceed the platform probe window; a DB-dependent probe could repeatedly restart a healthy API process during a temporary database pause. This is a deployment recommendation, not yet tested on Render. |
| Filesystem | Image includes compiled code and copied media path config. `.dockerignore` excludes local certs, env files, dependencies, dumps and local data. | Do not persist product/customer media or database files locally. Use Cloudinary and PostgreSQL. Supply provider CA with base64 runtime config or a deliberately mounted secret file. |
| Workers | `backend/src/worker.ts` has empty business registrations and warns when started with no handlers. `QUEUE_DATABASE_URL` is required by worker startup in production. | Do not deploy a second service yet. Render Free has no Free Background Worker type. Queue schema provisioning and role setup remain operator work if a handler is approved later. |

## Deployment mode comparison

| Option | Advantages | Gaps for this repository | Recommendation |
|---|---|---|---|
| Native Node Web Service | Simpler platform-managed Node build and process setup. | Root monorepo `pnpm` workspace and lockfile are required. Native Argon2 build/runtime consistency and filter installs need a dedicated command design. | Keep as a fallback only if Render's native runtime proves the exact pnpm workspace and Argon2 flow cleanly. |
| Docker Web Service with `backend/Dockerfile` | Existing pinned Node 22 image, root lockfile installation, frozen workspace, native addon build/runtime compatibility, non-root runtime and explicit start command. Hostless historically ran this Dockerized Backend. | Build is not tested on Render. The free build pipeline may be slow, and the 512 MB/0.1 CPU runtime requires measurement. | **Preferred** for the first Render spike. It needs no current Dockerfile edit identified by static inspection. |

Render's monorepo guidance says files outside the configured root directory are unavailable at build time. The proposed service uses repository root `.` and Docker context `.`. Dockerfile path is `backend/Dockerfile` relative to that root. Render's current docs list the Free Web Service as 512 MB RAM and 0.1 CPU, idles down after 15 minutes and takes about one minute to wake. The Free filesystem is ephemeral, a service may restart at any time, and unusually high outbound traffic to external databases/APIs can cause suspension. Confirm workspace Free eligibility and Singapore availability in Dashboard before resource creation. See [Render Free services](https://render.com/docs/free) and [monorepo support](https://render.com/docs/monorepo-support).

## Free limits checked on 2026-12-17

| Limit | Current published guidance | Impact |
|---|---|---|
| Compute | Free Web Service has 512 MB RAM and 0.1 CPU. | Tight budget for Node, Fastify, schemas, PostgreSQL pool, logging and Argon2 login. Measure peak RSS and concurrent work. |
| Idle and wake | Spins down after 15 minutes without inbound traffic and takes about one minute to wake. Spun-down time does not consume instance hours. | Admin now allows a bounded readiness window of about 70 seconds at default settings. A later business request retains its separate 10-second default timeout. Do not send periodic keep-alive traffic. |
| Monthly instance time | 750 Free instance hours per workspace/month. | One service fits a typical month alone, while additional services share the workspace allowance. |
| Outbound bandwidth | Hobby workspace includes 5 GB/month, then overage may bill when payment is attached. | Backend responses and outbound calls to Supabase/Cloudinary consume budget. For a strict $0 goal, monitor usage and accept suspension behavior instead of paid overage. |
| Build pipeline | Current Render pricing lists 500 standard build minutes/month on Hobby, with paid overage. | Use frozen, cached Docker layers. Monitor usage before repeated failed builds. |
| Storage and restart | Free filesystem is ephemeral. Free Web Services can restart at any time and cannot attach persistent disks. | No reliance on local writes, caches that must survive restart, or local upload storage. |
| Scaling and jobs | A Free Web Service is one instance, cannot scale horizontally, use shell access, run one-off jobs or receive private traffic. Free service types omit Background Worker. | Do not put scheduled/order processing on this API process. No current business worker handler requires separate deployment. |
| Network | Public external access is available, but high service-initiated traffic such as external database requests can trigger suspension. Outbound ports 25, 465 and 587 are blocked. | Supabase is a remote DB. Watch outbound traffic. Direct SMTP integration is not viable on those ports. |
| Region | Render's regions page lists Singapore. Dashboard account Free-plan selection was not checked. | Singapore is a conditional choice. Confirm Free eligibility in the account before creating a service. |

Official provider sources: [Free services](https://render.com/docs/free), [compute plans](https://render.com/docs/compute-plans), [Docker](https://render.com/docs/docker), [monorepo support](https://render.com/docs/monorepo-support), [regions](https://render.com/docs/regions), [health checks](https://render.com/docs/health-checks), [deploys](https://render.com/docs/deploys), [outbound bandwidth](https://render.com/docs/outbound-bandwidth), [pricing](https://render.com/pricing), and [API deploy reference](https://api-docs.render.com/reference/create-deploy). Limits can change. Recheck before implementation.

## Proposed service settings

| Setting | Proposed value | State |
|---|---|---|
| Name | `web-lot-chuot-api-dev` | Proposed name, not reserved |
| Type | Web Service, Docker | Proposed |
| Plan | Free | Confirm workspace and service eligibility |
| Region | Singapore | Confirm account and Free plan region selector |
| Branch | `feature/cart-checkout-order-management` | Reviewed source is pushed to this feature branch. Verify the exact remote tip before manual deploy. |
| Root directory | Repository root `.` | Required to preserve pnpm monorepo context |
| Dockerfile | `backend/Dockerfile` | Existing path, relative to repo root |
| Docker context | Repository root `.` | Required for root package/lock/workspace files |
| Docker command | Unset, use Docker `CMD` | Existing image starts `node dist/src/main.js` |
| Health check | `/api/v1/health` | Liveness only. Keep DB readiness at `/api/v1/health/ready` for Admin and acceptance checks. |
| Auto-deploy | Off | Current GitHub Actions do not deploy Render. Keep it disabled in this phase. A future, separately reviewed CI change can select one exact-SHA deploy controller. |
| Scaling | One Free instance | Matches Free service constraints |
| Media and persistent state | Cloudinary and PostgreSQL | Never use service filesystem for durable state |

`render.yaml` is a local Blueprint draft for the proposed service. It was not synced by this operator. The proposed Free tier and Singapore region still need account-level confirmation. Dashboard access was unavailable, so the inventory and any deployment triggered by the branch push could not be checked. Render health checks require a successful response within five seconds, so the draft uses the fast, database-independent `/api/v1/health` liveness route. Keep `/api/v1/health/ready` for Admin recovery and post-deploy acceptance. This is a reasoned deployment choice that has not yet been tested on Render.

### Dashboard setup handoff

1. In Render Account Settings, open Account Security, then Git Deployment Credentials. Add GitHub access and restrict the app to this repository when the permission prompt allows it.
2. Inspect the workspace for an existing API service and open its Settings and Deploys pages. Check whether it tracks `feature/cart-checkout-order-management`, whether auto-deploy is Off, and whether any feature-branch commit pushed during this phase was deployed. Compare the Deploys history with the current `origin/feature/cart-checkout-order-management` tip. Stop and report if a deployment occurred unexpectedly or if auto-deploy is on. Do not create a duplicate service.
3. If no relevant service exists, choose **New** then **Web Service**. Connect `web-lot-chuot` and select branch `feature/cart-checkout-order-management`.
4. Before creating the service, confirm that **Free** is selectable and **Singapore** is available for that plan. Check that `web-lot-chuot-api-dev` is not already in use. Stop and report if either condition fails or that name is occupied.
5. Set Docker runtime, root directory `.`, Dockerfile `backend/Dockerfile`, Docker context `.`, health check `/api/v1/health`, and auto-deploy Off. Use the proposed name `web-lot-chuot-api-dev` only if available.
6. Add runtime variables individually in the service Environment screen. Use the required and optional variables in the matrix below. Use the exact `pod_runtime` Shared Session Pooler URI and CA material from the secure local environment. Generate `AUTH_JWT_SECRET` in Render or another secure generator. Set the real HTTPS Customer and Admin origins only after their existing Dev URLs are confirmed. Do not import `backend/.env` or send secret values in chat.
7. Create the service only after Free, Singapore, environment and inventory checks pass. Deploy manually after confirming the remote feature-branch tip, then compare Render's deployed commit SHA with that exact SHA.

## Runtime, security, and environment requirements

- Keep `DATABASE_URL` TLS-enabled and certificate-verified. For a Render container, provide the Supabase CA through `DATABASE_SSL_CA_BASE64`. The source retains an Aiven fallback certificate path for the current Hostless environment. The local `.env.example` now points to the Supabase CA path, and Render should use the Base64 CA variable. TLS verification must remain enabled.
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

## Performance risk and benchmark plan

No Render performance data exists. The local 226 MB RSS includes a `tsx` verification harness and is not a Render memory benchmark. Source size does not estimate RAM. The Free instance's 0.1 CPU can be more limiting than 512 MB RAM for synchronous password hashing and transaction-heavy work. Current Argon2id uses 64 MiB memory cost per hash, so concurrent password verification can consume a material portion of the 512 MB service memory. Preserve those approved security parameters. Measure concurrent login behavior within the existing route rate limits and propose an explicit concurrency control only if measurements show it is needed.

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

The original assessment identified that the Admin BFF's hard-coded 10-second timeout could expire before Render's roughly one-minute wake. The 2026-12-18 source update keeps normal requests bounded and configurable, gives the existing read-only readiness endpoint its own timeout, and retries only that GET up to six times with two-second gaps. A timeout remains a generic availability result, not proof of cold start. Refresh failures preserve session cookies. Mutations are not retried automatically. Existing idempotent commands retain the same request body and key for explicit retry. Customer server-side fetch still has no Customer BFF route, and Customer code remains untouched. Render runtime behavior is not yet verified.

## Readiness matrix

| Area | Compatibility | Evidence | Required change | Risk | Status |
|---|---|---|---|---|---|
| Node 22 / Fastify | Compatible in principle | Manifest and current Dockerfile specify Node 22. New native Render service defaults to Node 24.22.1. | Use existing Docker path or pin native Node 22 explicitly | Render runtime not tested | READY WITH CONDITIONS |
| Workspace Docker build | Compatible if root context used | Dockerfile copies root manifests and lockfile. Local Backend production build passed. Docker daemon is unavailable, so image build was not run. | Configure root context and Dockerfile path, then verify Render build logs | Render Docker build remains unverified | READY WITH CONDITIONS |
| Argon2 | Native module in Linux Node container | Dependency and build allowlist in source | Target build and login benchmark | ABI/build/RSS/CPU unknown | READY WITH CONDITIONS |
| API health and graceful shutdown | Source supports these patterns | Compiled production-mode startup, liveness, readiness and close passed locally. Render HTTP probe has a 5-second timeout. | Use liveness `/api/v1/health` as platform probe. Observe real SIGTERM and HTTP health events after creation. | Supabase query may exceed platform probe timeout during wake or network interruption | READY WITH CONDITIONS |
| Free capacity and $0 | Suitable for low-use Dev only | Current Render docs list 512 MB RAM, 0.1 CPU, 750 workspace hours/month, idle sleep and possible suspension from high external traffic | Confirm Free eligibility and Singapore in Dashboard. Measure peak RSS, CPU, traffic and cold start. | Resource exhaustion, external traffic suspension or paid overage | READY WITH CONDITIONS |
| Always-on background worker | Not suitable on Free and not required by current handlers | Worker registration list empty, background workers excluded from Free service types | Defer until business handlers and runtime plan are approved | No reservation expiry automation | BLOCKED for continuous Free worker |
| Singapore placement | Region is listed | Render regions page | Confirm account/plan UI availability | Account-specific availability unknown | NOT VERIFIED |
| Render service/API access | No local Render API key, service ID or Dashboard evidence is available | Repository has no prior Render resource record | Owner checks the workspace and approves service creation in Dashboard | The proposed service name could match an existing resource | BLOCKED pending owner approval and Dashboard review |

## Implementation file plan

| File | Change later | Classification | Dependency and test |
|---|---|---|---|
| `backend/Dockerfile` | No change identified by static assessment | Not needed unless target build proves otherwise | Run frozen Render Docker build, inspect image and Argon2 native load |
| `.dockerignore` | No change identified | Not needed | Check target build context contains lock/workspace files and no credentials |
| `.github/workflows/ci.yml` and `.github/scripts/` | Add Render deployment job, exact SHA selection and verification | Required | Quality pass, exact commit, health check, no stale or duplicate deploy |
| GitHub Actions secrets/variables | Add scoped Render API key and service ID | Required for API-driven deploy | Verify least-scope credential without logging it |
| `backend/core/database/tls.ts`, `backend/.env.example` | Provider-neutral TLS diagnostics, Supabase CA path example and initial pool setting are prepared. The deployed Hostless/Aiven environment is unchanged. | Prepared locally | Test target CA and runtime role after a fresh Supabase project is confirmed |
| Admin BFF route, readiness helper and Admin shell | Configurable normal/readiness timeouts, bounded health GET retries and cookie-preserving transient refresh failures | Prepared locally | Unit tests passed locally. Render cold-start and browser/auth acceptance remain pending |
| `render.yaml` | Draft Blueprint for one Free Docker Web Service with secrets omitted and auto-deploy disabled | Prepared locally, not applied | Check existing service name, Free/Singapore eligibility and secret values in Dashboard before an approved sync |

Further detail is in [CI/CD plan](05-cicd-migration-plan.md), [cutover runbook](06-execution-and-cutover-runbook.md), and [final readiness](08-final-readiness-report.md).
