# Infrastructure migration assessment — initial current-state snapshot

**Review date:** 2026-12-17
**Repository:** `HaoLe2710/web-lot-chuot`
**Assessment snapshot:** branch `feature/cart-checkout-order-management`, HEAD `44d4e5de510cc1aecf11934a36095306b929dd53`
**Remote snapshot:** local `origin/dev` ref matched that SHA when recorded on 2026-12-17.
**Result at snapshot time:** evidence inventory only. No migration, cloud resource, secret, deployment, application source or Customer file was changed during that assessment.

The findings in the initial inventory below describe the 2026-12-17 snapshot. Current Dev deployment status is **DEV_READY_WITH_LIMITATIONS** and is recorded in the dated final status below and the [final readiness report](08-final-readiness-report.md).

## Evidence labels

- **CONFIRMED DECISION** means the project owner approved the target direction.
- **SOURCE IMPLEMENTED** means the checked-out code/config contains the behavior.
- **LOCAL VERIFIED** means a prior report records a local test or build. This review did not rerun it.
- **CLOUD VERIFIED** means a dated provider or workflow observation proves the stated operation.
- **DEPLOYED** applies only to a specific provider deployment and commit observed in evidence.
- **PROPOSED** means a future configuration choice for operator review.
- **PENDING MIGRATION**, **NOT VERIFIED**, **HISTORICAL**, and **SUPERSEDED** describe uncertainty or prior state. Source presence alone does not establish runtime state.

## Repository and knowledge baseline

| Check | Observation |
|---|---|
| Branch and HEAD | `feature/cart-checkout-order-management` at `44d4e5de510cc1aecf11934a36095306b929dd53`. |
| Local base comparison | The local `origin/dev` ref has the same SHA. No tracked source diff exists between local HEAD and that ref. Remote freshness was not refreshed. |
| Pre-existing working-tree content | Untracked `.agents/`, `docs/reviews/`, and `skills-lock.json`. Preserved without edits. The local Hallmark and design-taste skills remain outside this assessment's changes. |
| Current architecture documents | No canonical `docs/ARCHITECTURE.md`, `docs/PROJECT_STATUS.md`, `docs/ROADMAP.md`, `docs/README.md`, or infrastructure ADR existed at review start. `docs/reviews/05-findings-and-roadmap.md` is an untracked review artifact and was preserved. |
| Scope confirmation | Read-only infrastructure assessment and knowledge refresh. No application behavior, Customer source, workflow, secrets, provider resources, DNS, or database data was changed. |

## AS-IS architecture

The repository contains a pnpm workspace with a Fastify API, separate Next.js Admin and Customer apps, and a shared frontend contracts package. Provider configuration in Git and dated deploy evidence are distinct. A provider deployment observation does not establish today's runtime health.

```mermaid
flowchart LR
  Dev[Developer workspace] --> Git[GitHub repository, dev]
  Git --> Actions[GitHub Actions quality and deploy policy]
  Actions -->|exact SHA, last Admin and Customer evidence| Netlify[Netlify Admin and Customer]
  Actions -->|exact SHA, last Backend evidence| Hostless[Hostless Fastify API]
  Admin[Browser] --> AdminWeb[Netlify Admin Next.js]
  AdminWeb -->|same-origin BFF| Hostless
  Customer[Browser] --> CustomerWeb[Netlify Customer Next.js]
  CustomerWeb -->|server-rendered catalog fetch| Hostless
  Hostless -->|PostgreSQL TLS, current credentials and grants unverified| Aiven[Aiven PostgreSQL Dev]
  Hostless -->|product and customer media| Cloudinary[Cloudinary]
  AdminWeb --> Contracts[Shared generated OpenAPI TypeScript package]
  CustomerWeb --> Contracts
  Hostless --> Contracts
```

### Runtime and trust boundaries

| Component | Current provider and runtime evidence | Network and identity boundary | Status |
|---|---|---|---|
| API | Hostless Docker service. Repository workflow names `web-lot-chuot-api-dev`. `backend/Dockerfile` binds the image to Node 22 and starts `node dist/src/main.js`. | Public HTTPS API under `/api/v1`, API process connects to PostgreSQL using `pg`. Customer/Admin origins are validated by API configuration and commerce routes. | Last exact backend deployment evidence is from 2026-12-01 at commit `2df513db6a48f7fdc57142e9548abc8744a917f0`. Current Hostless availability and readiness were not queried. |
| Database | Aiven PostgreSQL Dev is the configured provider in current AGENTS, `.env.example`, and historical setup reports. | Current runtime, migration, and queue role grants are not visible from source. DBX read-only table inventory failed at DNS resolution before connecting. No credentials or data were exposed. | Aiven is the documented current provider. Live version, size, migration ledger, roles, extensions, and data are **NOT VERIFIED** in this review. |
| Admin | Netlify Next.js app. Current CI posts a build hook, then polls Netlify for a published deployment at the expected commit and branch. | Same-origin `/api/v1/...` Next route proxies to Fastify with `cache: no-store`, origin/CSRF checks, cookies, and `Idempotency-Key` forwarding where applicable. It uses a 10-second upstream timeout. | GitHub Actions run `49851918111`, attempt 4, recorded successful Admin deployment of exact SHA `44d4e5de510cc1aecf11934a36095306b929dd53`, state `ready`, on 2026-12-16. This is dated deployment evidence, not a 2026-12-17 browser check. |
| Customer | Netlify Next.js app. Current CI has a separate target policy and deploy verification. | Customer server-rendered catalog code calls the API with `NEXT_PUBLIC_API_BASE_URL`. No Customer `src/app/api` BFF route exists. Guest cart/checkout integration requirements are recorded in the Customer handoff document. | GitHub Actions run `49851918111`, attempt 4, recorded successful Customer deployment of exact SHA `44d4e5de510cc1aecf11934a36095306b929dd53`, state `ready`, on 2026-12-16. Current live browser behavior is **NOT VERIFIED**. |
| Media | Cloudinary SDK adapter in Core and backend environment template. | API owns media authorization and Cloudinary credentials. Customer originals require private access handling. | Provider choice is current and remains the target. Real uploads and private access are not established by this infrastructure review. |
| Queue | `pg-boss` adapter uses a `pgboss` schema and a separate `src/worker.ts` entrypoint. The current worker's business handler registrations are empty. | Worker requires `QUEUE_DATABASE_URL` in production and checks that the `pgboss` schema/permissions exist. | Foundation is **SOURCE IMPLEMENTED**. No business handlers require an always-on worker today. Runtime deployment and schema are **NOT VERIFIED**. |
| Contracts | Fastify route schemas produce OpenAPI, with generated types in `frontend/global`. | Admin and Customer share contract package imports. No frontend should connect directly to PostgreSQL. | **SOURCE IMPLEMENTED**. Generation was not rerun during this task. |

### CI and deployment evidence

`.github/workflows/ci.yml` currently selects Netlify Customer/Admin and Hostless Backend targets separately. It runs quality gates, target policy scripts, concurrency groups, exact-SHA checks and provider deployment verification. Frontend deploy jobs are gated on backend deploy readiness when the backend is selected.

- [Latest recorded Dev workflow, run 49851918111](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/49851918111): quality passed. The Customer and Admin jobs deployed and verified published exact commit `44d4e5de510cc1aecf11934a36095306b929dd53`. The Backend job was skipped because its target policy found no required Backend deployment.
- [Latest recorded Backend deployment workflow, run 46680959901](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/46680959901): the Hostless service was reported ready at commit `2df513db6a48f7fdc57142e9548abc8744a917f0` on 2026-12-01. Subsequent checked-out changes did not alter Backend runtime source, migrations, or Dockerfile, though scripts, fixtures, manifests, and lockfile did change.
- Workflows do not apply database migrations or provision application permissions automatically. Keep migration and role provisioning as separately reviewed operator tasks.
- Historical reports [Hostless_Dev_CICD_Report.md](../Hostless_Dev_CICD_Report.md) and [Netlify_Dev_CICD_Report.md](../Netlify_Dev_CICD_Report.md) remain valid evidence for their original dates. Newer workflow verification behavior supersedes older statements that a build-hook acknowledgement alone was the last deployment check.

## Source and environment inventory

| Area | Source evidence | Current configuration names | Notes |
|---|---|---|---|
| Workspace | Root `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml` | `pnpm@11.9.0`, Node `>=22.18.0`, pnpm `>=11.0.0` | Packages are Backend, Customer, Admin, Global. |
| API runtime | `backend/package.json`, `backend/Dockerfile` | `NODE_ENV`, `HOST`, `PORT`, `LOG_LEVEL` | Backend image uses Node 22 Bookworm Slim, pnpm 11.9.0, root build context, `USER node`, port 4000. |
| PostgreSQL | `backend/src/config.ts`, `backend/core/database/tls.ts`, `backend/core/database/client.ts` | `DATABASE_URL`, `QUEUE_DATABASE_URL`, `PG_POOL_MAX`, `DATABASE_SSL_CA_PATH`, `DATABASE_SSL_CA_BASE64` | The code enforces a TLS-marked URL and strict certificate validation. Default CA path and diagnostics still name Aiven. Base64 CA input is suitable for an ephemeral container when populated with the target provider CA. |
| Names found only in documentation | `backend/AGENTS.md` | `DATABASE_DIRECT_URL` | The checked-out config and env example do not read this variable. |
| Not currently implemented | no source reference in config | `DATABASE_MIGRATION_URL` | A distinct migration credential can be considered in implementation. It needs a code/config change and explicit test. |
| API application | `backend/.env.example` and config | `AUTH_JWT_SECRET`, `CUSTOMER_ORIGIN`, `ADMIN_ORIGIN`, Cloudinary settings, product media settings, checkout policy settings | Do not copy values into reports or public frontend variables. No secret values were read. |
| Admin server API | `frontend/admin/src/app/api/v1/[...path]/route.ts` | `API_BASE_URL`, fallback `NEXT_PUBLIC_API_BASE_URL` | `API_BASE_URL` is the server-only preferred binding. Existing example documents only `NEXT_PUBLIC_API_BASE_URL`. |
| Customer server catalog | `frontend/customer/src/lib/catalog.ts` | `NEXT_PUBLIC_API_BASE_URL` | This value is read during server-side fetch in current source. Customer configuration and implementation remain owned by its active contributor. |

## Implemented modules versus acceptance

Source exists for Identity/RBAC, Catalog/Metadata/Product Types/Categories, Inventory V2, Product Media, stock movements/reservations, Guest Cart, Checkout, Order Management, Admin, queue adapter, OpenAPI, and generated frontend contracts. This is implementation evidence. End-to-end acceptance is incomplete.

- Catalog/Inventory V2 report documents migration `0002` applied to Aiven Dev after approval. That report records local tests and a partial historical Dev check, while full Admin/Customer acceptance remained incomplete.
- Cart/Checkout/Orders report gives **NO-GO** for full stabilization acceptance. Real PostgreSQL transaction/concurrency tests and browser E2E were not run under the documented no-Docker/no-smoke-test instruction.
- Checkout is fail-closed in the latest acceptance report: `checkoutAvailable=false`, no payment methods. COD, payment, shipping, tax, cancellation, and order/stock expiry policies remain unapproved or unimplemented as documented there.
- Migration `0003` is present in the checked-out source and journal. The checkout report says it had not been applied by that acceptance review. Current live migration state is **NOT VERIFIED**.
- The worker has no business handler registrations. Reservation expiry cannot be claimed as automated.
- Product Media exists. A production artwork renderer, verified print specs, DPI/bleed/color guarantees, and private-original runtime verification are not established here.
- Customer Auth, payment integration/reconciliation, production/fulfillment, and Customer API integration must not be represented as complete.

## Cloud and database observations

One permitted DBX read-only table-list attempt against the configured `web-lot-chuot-db` connection failed with DNS resolution error `No such host is known` before database connection. No SQL, table content, migration, role, or credential inspection occurred. No further DB attempt was made.

As a result, record the following as **NOT VERIFIED** until a separately authorized and functioning read-only path exists:

- Current Aiven PostgreSQL version, storage use, schema metadata, installed extensions, collation/encoding/time zone, actual grants, owners, row counts, and latest migration ledger.
- Whether source migration `0003` is applied in Aiven Dev after the date of the acceptance report.
- Supabase project creation version, account Free-tier eligibility in Singapore, custom-role setup, pooler host/username, and runtime connection reachability.
- Current Hostless liveness/readiness and current Netlify browser behavior.

The latest recorded Aiven major version in historical setup evidence is PostgreSQL 18.7. The Supabase upgrade documentation reviewed on 2026-12-17 centers its current managed upgrade guidance on PostgreSQL 15 and 17, creating a possible major-version downgrade. Confirm the actual target project's version in its dashboard before selecting a restore path. Treat PostgreSQL version and data footprint as cutover gates.

## Target direction and completed Dev state — reviewed 2026-12-19

| Concern | Current | Owner-confirmed Dev target | Status |
|---|---|---|---|
| API | Render Free Web Service, Docker, Singapore | Render Free Web Service, Docker, Singapore | **DEPLOYED AND VERIFIED**, deployment `dep-dcioe7qfngtc73eb8m40`, source SHA `2a5c54bd5a928f7e0fa5969a4e34b0e454cc4ad0`; health/readiness passed |
| PostgreSQL | Supabase Free PostgreSQL, project `onthsnzokuzripifahpx`, Singapore | Supabase Free PostgreSQL, Singapore | **INITIALIZED AND VERIFIED**, PostgreSQL 17.12, migrations `0000`–`0003`, Admin/RBAC seed and restricted `pod_runtime`; Aiven unchanged |
| Admin | Cloudflare Workers Free | Cloudflare Workers Free | **DEPLOYED**, deployment/version `378a9527-ae01-42fc-9a38-feffaf72c354` / `6cd04059-7ddd-4bbc-83bc-ad6d8b8d0a86`, source SHA `2a5c54bd5a928f7e0fa5969a4e34b0e454cc4ad0` |
| Customer | Cloudflare Workers Free | Cloudflare Workers Free | **DEPLOYED; HTTP SMOKE PASSED**, deployment/version `2b0e3850-3382-47a6-be42-78fa6bc40ede` / `3d45f052-c34e-4e1e-bc90-87cc36983ee0`, source SHA `dbf2d5f93a44a339d0c5e0ef15bdfaef4b4d6032`; business integration incomplete |
| Media | Cloudinary | Cloudinary | Continues unchanged |
| CI/CD | GitHub Actions | GitHub Actions controlling Render and separate Workers | **PROVIDER WORKFLOW VERIFIED**, run #46 verified Render/Admin; run #49 verified Customer/smoke. Feature-branch runs skip watermark persistence. |

Dev infrastructure deployment is complete with limitations. Exact deployment identities and tested scope are recorded in the [final readiness report](08-final-readiness-report.md). The $0/month goal is conditional on provider plan eligibility, actual quotas and no paid overage. It is a Dev-only operating choice, not a Production SLA.

## Read-only test boundary

This task ran source/config/documentation inspection and read official provider documentation. It did not run Docker, builds, migrations, SQL fixtures, cloud smoke tests, load tests, secret changes, deployments, or writes. Existing task-specific guidance says PostgreSQL integration assertions and browser smoke tests remain not run until authorized conditions are available.

Related assessment: [final readiness report](08-final-readiness-report.md), [architecture](../../ARCHITECTURE.md), [project status](../../PROJECT_STATUS.md).

## Owner update — 2026-12-18

The initial evidence and provider observations describe the 2026-12-17 assessment snapshot. The project owner later confirmed fresh Supabase initialization with no Aiven data transfer. The previous Aiven DBX DNS failure and unknown Aiven `0003` state remain historical evidence but are not blockers for the fresh target. Aiven remains unchanged.

Local source preparation now adds the Admin BFF readiness endpoint, bounded read-only reconnect flow, independent configurable timeouts, and cookie-preserving transient refresh errors. Backend TLS diagnostics are provider-neutral and the initial `PG_POOL_MAX` example is 3. These changes have not been deployed. The current Supabase project/version, Render service, Admin Worker, CI/CD changes and Customer migration remain unverified or unimplemented. See the updated [fresh Supabase assessment](03-supabase-migration-assessment.md), [runbook](06-execution-and-cutover-runbook.md), and [final readiness report](08-final-readiness-report.md).

## Execution update — 2026-12-18

The later initialization confirmed Supabase project `onthsnzokuzripifahpx` at PostgreSQL 17.12 through the Singapore Session Pooler. Migrations `0000`–`0003`, Admin/RBAC bootstrap and `pod_runtime` provisioning are verified. The API-role table grants were removed, and four migration constraints were validated without editing the migration. Runtime checks and 7 PostgreSQL business integration tests passed. The client-to-pooler TLS connection is strictly verified. `pg_stat_ssl` reports the pooler-to-PostgreSQL leg as unencrypted, and no cloud setting was changed. Aiven remains untouched. Render deployment, provider cutover, Customer and CI/CD were pending at the time of this dated update and are superseded by the final status below.

The reviewed Backend and Admin changes, Render Docker configuration and project knowledge were published to `origin/feature/cart-checkout-order-management` in the prior Render phase. `origin/dev` remained at the assessment base then. Later owner-confirmed updates established the Render service and Admin Worker recorded below; the earlier lack of Dashboard evidence remains historical.

## CI/CD and Customer source update — 2026-12-18

Feature commit `514775b801e66d61b1ea8ba91ed4a7691f776458` contains a single-controller GitHub Actions workflow for Render API and separate Cloudflare Admin/Customer Workers. Follow-up commits `4e24bf5ddc35ede1c18bf26b229df11fbc765a24` and `c939c94ad244c4f9b9b6a79175198602cbf49466` cap Backend Vitest workers and trigger quality-only runs on feature pushes. The workflow uses exact SHA checks, remote branch-head protection, per-provider concurrency, terminal status polling, API health/readiness verification and provider-specific watermark namespaces. It does not use Hostless/Netlify watermark state and does not run database migrations or seed scripts. All commits are pushed on feature branch at `b647aa9`. GitHub Actions run #39 on that SHA passed lint, typecheck, unit/policy tests and standard builds, then stopped at the Cloudflare build-variable guard because at least one required public Customer variable was absent or mismatched; all deployment jobs were skipped. No live provider deployment has run.

Customer handoff source was verified as already ancestral to the active branch. The Customer app's UI and business logic were not changed. Its Vinext 1.4.9/Cloudflare Vite/Wrangler configuration builds and dry-runs locally. The Customer API variable is `NEXT_PUBLIC_API_BASE_URL`; canonical metadata uses `NEXT_PUBLIC_SITE_URL`. Customer Worker deployment is reserved for the owner. There is no live Customer Worker URL, version, deployment ID or source SHA yet. The account/cart/order UI remains preview/localStorage behavior, without a Customer BFF, backend guest-cookie session or real checkout. Keep the checkout confirmation disabled.

After owner deployment and live smoke checks, update only Render `CUSTOMER_ORIGIN` to the verified exact Worker origin while preserving `ADMIN_ORIGIN`, then retest health/readiness and origin handling. Keep Hostless/Netlify resources for rollback. Long cold-start/sleep recovery and resource optimization are deliberately deferred, and no `dev` merge is approved by this update.

## Cloudflare verifier follow-up — 2026-12-18

The earlier statements that Customer deployment and Actions provider verification were pending are superseded by this follow-up. GitHub Actions run #43 on source SHA `d8e42a46357e580e65806425d1aa688b41108041` successfully ran both Wrangler upload commands, then timed out in the old verifier. Cloudflare REST deployment annotations use `annotations["workers/message"]`, while the verifier and its fixture used `workers_message`.

Read-only REST verification confirmed the active first deployment entry for each Worker, each with a single version at 100%. Customer is deployment `5e2fde21-412f-4a14-a7fa-0efe1eedc091`, version `e70dc10d-3885-41a6-a17c-902067e9795d`; Admin is deployment `b68620a3-2703-4818-a65e-a298b594baef`, version `4543c4ba-b8e6-42d7-849a-7845f764ec09`. Both deployment and version messages and the actual version `SOURCE_COMMIT_SHA` plain-text binding equal the run SHA. The corrected verifier uses the REST key, checks only the active entry and its exact version metadata, and has regression tests for wrong SHA, historical fallback, stale creation time, missing annotations and partial traffic. Policy/provider tests passed 36/36, and a read-only live run of the corrected verifier passed against both Workers. GitHub Actions run #44 passed the feature-push quality workflow on the verifier-fix commit; it did not deploy. Run #43 skipped the Cloudflare smoke and watermark-save steps. No cloud settings were changed, and no browser/runtime acceptance is inferred here.

## Final migration status — 2026-12-19

The current status is **DEV_READY_WITH_LIMITATIONS**. Run #46 verified Render deployment `dep-dcioe7qfngtc73eb8m40` and Admin deployment/version `378a9527-ae01-42fc-9a38-feffaf72c354` / `6cd04059-7ddd-4bbc-83bc-ad6d8b8d0a86` at source SHA `2a5c54bd5a928f7e0fa5969a4e34b0e454cc4ad0`. Run #46 passed quality, Render and Admin jobs but failed overall at the then-current Customer checkout smoke assertion. Run #49 passed overall and verified Customer deployment/version `2b0e3850-3382-47a6-be42-78fa6bc40ede` / `3d45f052-c34e-4e1e-bc90-87cc36983ee0` at source SHA `dbf2d5f93a44a339d0c5e0ef15bdfaef4b4d6032`, active at 100% traffic with matching source binding.

The direct read-only smoke on 2026-12-19 passed Render health/readiness, all 14 listed Customer routes, preview-only checkout safety and hero image delivery. A product-detail page could not use live data because no linked catalog fixture is available. Exact-origin CORS was verified for Admin and Customer, while an untrusted origin received no allow-origin header. These results establish infrastructure, deployment metadata and HTTP checks. They do not establish full Customer commerce acceptance. Customer auth, durable guest cart, real order/payment flow and product detail data remain incomplete. Checkout/cancellation remain fail-closed. Current-version Admin browser tests and independent resource-limit telemetry remain open. Cold-start optimization is backlog, not a blocker. Feature-branch dispatches skip watermark persistence. No `dev` merge or legacy service retirement occurred; Aiven, Hostless and Netlify remain for rollback.
