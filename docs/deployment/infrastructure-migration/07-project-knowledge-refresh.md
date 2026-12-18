# Project knowledge refresh record

**Reviewed:** 2026-12-18
**Baseline:** `44d4e5de510cc1aecf11934a36095306b929dd53`
**Original scope on 2026-12-17:** Documentation and agent guidance only. Later dated entries record source and infrastructure work. Historical statements are retained with their original scope; the latest status is at the end of this record.

## Files reviewed and disposition

| File | Outdated or relevant information | Updated information | Evidence | Status |
|---|---|---|---|---|
| `AGENTS.md` | Backend baseline only named Aiven Dev and did not distinguish the confirmed new Dev target. | Current Aiven/Hostless/Netlify and confirmed Supabase/Render/Cloudflare direction are explicit, with pending migration and free quota conditions. Existing business/production guardrails remain. | Owner decision in task, current source, provider assessment. | Updated |
| `backend/AGENTS.md` | Aiven was listed as the only Dev database. `DATABASE_DIRECT_URL` was presented as supported though config does not read it. Queue guidance was Aiven-specific. | Current/target provider state, Render/Supabase restrictions, TLS, runtime role safety, Session Pooler recommendation, migration credential/config limitation, worker status. `DATABASE_DIRECT_URL` discrepancy is explicit. | `backend/src/config.ts`, `backend/core/database/tls.ts`, `backend/core/database/client.ts`, `backend/src/main.ts`, worker source. | Updated |
| `frontend/AGENTS.md` | Header marked Backend stack/database/infra as TBD after they had been confirmed in root guidance. | Removed those stale metadata assumptions, recorded Cloudflare target, pending adapter selection, Worker constraints, BFF timeout, and Customer scope boundary. | Root/backend guidance and Next.js source. | Updated |
| `frontend/admin/AGENTS.md` | Only generated Next.js guidance existed. | Preserved the generated block and appended Worker/BFF/auth/image guidance with current-vs-target state. | Admin BFF and Next.js source plus provider docs. | Updated |
| `frontend/customer/AGENTS.md` | Generated Next.js guidance only. Customer owns current implementation. | No edit. Proposed Customer owner handoff covers BFF contract, build/runtime API binding, image, SSR, 3D and adapter requirements. | User task scope, Customer source and integration handoff. | Proposal only |
| `backend/.env.example` | Template omitted the checkout policy flags read by `backend/src/config.ts`. | Added disabled COD/cancellation values and blank shipping/tax amounts, preserving fail-closed behavior and adding no secret values. | Backend config and latest checkout acceptance report. | Updated template only |
| `README.md` | Claimed product, order, payment, inventory, authentication and production workflows were not implemented. Directed local users to configure Aiven without indicating the approved target. | Describes implemented source with incomplete acceptance, current Aiven and planned Supabase, and links canonical docs. | Source tree, `docs/catalog-inventory-v2/06-implementation-summary.md`, `docs/cart-checkout-orders/07-acceptance-review.md`. | Updated |
| `docs/README.md` | No documentation index existed. | Added canonical hierarchy, current project docs, assessments, module reports and historical provider reports. | Repository inventory. | Created |
| `docs/ARCHITECTURE.md` | No canonical architecture overview existed. | Added modular monolith, module boundaries, request/data flow, current AS-IS and planned target diagram, infrastructure state and security/data boundaries. | Current source and dated deployment evidence. | Created |
| `docs/PROJECT_STATUS.md` | No canonical status file existed. | Added per-module source/acceptance state, exact provider evidence dates/SHAs, blockers and known limits. | Source, test/acceptance reports, GitHub Actions runs. | Created |
| `docs/ROADMAP.md` | No canonical project roadmap existed. An untracked review report includes a distinct audit roadmap. | Added canonical sequence from infra migration through acceptance, Customer integration, payment, fulfillment, customizer and Production readiness. | User task order and project status evidence. | Created |
| `docs/decisions/ADR-001-dev-infrastructure-migration.md` | No ADR convention or existing infrastructure decision record was present. | Recorded approved Dev provider direction and left adapter/connection/deployment subdecisions open where evidence is incomplete. | Owner decision and official provider documentation. | Created |
| `docs/deployment/infrastructure-migration/01-current-state-assessment.md` | No consolidated AS-IS/target evidence inventory existed. | Added repository baseline, dated provider evidence, source/runtime distinction, environments, modules, DB observation and target state. | Git, workflow runs, source and failed read-only DBX attempt. | Created |
| `docs/deployment/infrastructure-migration/02-render-compatibility.md` | No Render assessment existed. | Added Docker/runtime review, current Free limits, service proposal, performance plan, BFF issue, readiness matrix and file plan. | Dockerfile/manifests/source and current Render docs. | Created |
| `docs/deployment/infrastructure-migration/03-supabase-migration-assessment.md` | No Supabase assessment existed. | Added version/schema uncertainty, pooler modes, roles, TLS, limits, data migration strategy, integrity checks and blockers. | Migrations/schema/source, historical reports, current Supabase docs. | Created |
| `docs/deployment/infrastructure-migration/04-cloudflare-compatibility.md` | No Workers assessment existed. | Added Admin/Customer feature matrix, OpenNext/vinext comparison, Worker limits, owner handoff, tests and file plan. | Next.js source/manifests and current Cloudflare docs. | Created |
| `docs/deployment/infrastructure-migration/05-cicd-migration-plan.md` | Existing report set predates current exact-SHA verification improvements. No Render/Worker deployment plan existed. | Describes current pipeline and proposes single-controller target gates, secret-name matrix, exact SHA, and rollback. No active workflow edited. | `.github/workflows/ci.yml`, deploy scripts and current provider docs. | Created |
| `docs/deployment/infrastructure-migration/06-execution-and-cutover-runbook.md` | No staged cross-provider runbook existed. | Added Dev-only prerequisites, stage gates, placeholder migration commands, integrity checks and separate application/database rollback. | User task sequence, current source and provider docs. Commands were not executed. | Created |
| `docs/deployment/infrastructure-migration/07-project-knowledge-refresh.md` | No knowledge refresh audit existed. | Recorded each knowledge decision, update, historical preservation, Customer proposal and remaining discrepancy. | Repository comparison and assessment evidence. | Created |
| `docs/deployment/infrastructure-migration/08-final-readiness-report.md` | No final readiness summary existed. | Provides direct responses to the task questions, readiness matrix, blockers, operator actions and implementation order. | Assessment reports and official docs. | Created |

## Older knowledge resolved or clarified

| Finding | Resolution |
|---|---|
| README described major commerce foundations as not implemented | Updated to distinguish source implementation from incomplete acceptance and unsupported future flows. |
| Backend AGENT database row named only Aiven | Updated to preserve Aiven as current while identifying Supabase Free as the confirmed target. |
| Frontend AGENT said Backend stack/DB/infrastructure were TBD | Updated to follow root and scoped Backend decisions. Adapter choice remains open. |
| Backend AGENT mentioned `DATABASE_DIRECT_URL` as if current config supported it | Explicitly recorded that checked-in code reads other variables and does not read `DATABASE_DIRECT_URL`. A future separate migration URL would require source/config work. |
| Historical Hostless/Netlify/Aiven deployment reports predate current verification | Preserved original text and findings. Canonical status links them to newer exact-SHA workflow evidence and labels them historical. |
| Checkout report and source migrations differ on `0003` | Preserved both: `0003` exists in source/journal while the later acceptance report says it was not applied in that review. Current live state remains unverified due failed DNS resolution. |
| Current target provider might be mistaken for completed migration | Every current/target document labels target as planned or pending. No target deployment or DB migration is claimed. |

## Historical evidence preserved

- `docs/deployment/Hostless_Dev_CICD_Report.md`
- `docs/deployment/Netlify_Dev_CICD_Report.md`
- `docs/backend/Database_Physical_Design_v1.md`
- `docs/backend/Database_Setup_Final_Report.md`
- `docs/backend/Database_Implementation_Report.md`
- `docs/catalog-inventory-v2/06-implementation-summary.md`
- `docs/cart-checkout-orders/07-acceptance-review.md`
- Existing module reports under `docs/media/`, `docs/inventory/`, `docs/backend/`, and feature folders.

These remain evidence of their original date and scope. The assessment does not rewrite them as if Render, Supabase or Cloudflare had been verified.

## Project-specific skills and untracked workspace content

- Found project-local `.agents/skills/hallmark/` and `.agents/skills/design-taste-frontend/`. These are untracked user workspace content, not infrastructure runbooks. They were left untouched.
- No infrastructure-specific repository skill was found. The canonical AGENTS files, ADR, status/architecture docs, and deployment runbook provide a sufficient knowledge route for this one-time provider migration.
- Pre-existing untracked `.agents/`, `docs/reviews/`, and `skills-lock.json` content was preserved. The untracked `docs/reviews/05-findings-and-roadmap.md` was not modified.

## Customer owner handoff proposal

Recommended additions to `frontend/customer/AGENTS.md` after Customer owner review:

1. Current Netlify and target separate Cloudflare Worker state, marked pending.
2. Adapter selection requires a compatibility spike against installed Next `16.4.6`, vinext is beta and Cloudflare's current default recommendation.
3. Current `NEXT_PUBLIC_API_BASE_URL` server-side fetch and the planned server binding must be explicitly tested. No database connection or secret belongs in Customer.
4. Guest API boundary requires cookie and Origin forwarding, exact `Set-Cookie` relay, `no-store`, and same idempotency key/body for uncertain checkout retries.
5. Validate Dynamic SSR, metadata, Cloudinary/Unsplash images, and the client-side Three.js customizer. Keep `frontend/customer/**` under its owner's active development scope.

No Customer source or AGENT file was edited.

## Remaining inaccuracies, uncertainties and open choices as of 2026-12-17

- Aiven live schema and migration ledger are not accessible from this assessment. DBX returned DNS resolution failure before connection.
- Aiven historical PostgreSQL 18.7 and Supabase current 15/17 documentation create version uncertainty. Actual target project version must be observed.
- `backend/.env.example` retains current Aiven connection/certificate guidance. Checkout flag names/defaults now match Backend config. TLS diagnostic text remains Aiven-specific until a later portability implementation updates it.
- CI still deploys to Hostless and Netlify. That is current workflow source. It was not changed in the assessment.
- Cloudflare adapter, runtime bindings, image optimization behavior, Render deployment API mode, Supabase migration connection, runtime/migration roles, and `PG_POOL_MAX` are implementation choices with conditions. ADR-001 keeps these open.
- Source implementation, local reports and provider deploy status do not equal full user acceptance. The latest checkout report records NO-GO for stabilization and skipped PostgreSQL transaction/browser testing.

## Knowledge hierarchy

1. `AGENTS.md` owns cross-project decisions and guardrails.
2. Scoped `backend/AGENTS.md`, `frontend/AGENTS.md`, and app AGENTS own implementation practices.
3. `docs/ARCHITECTURE.md` owns module boundaries and current/target topology.
4. `docs/PROJECT_STATUS.md` owns dated implementation, deployment and verification state.
5. `docs/ROADMAP.md` owns work sequence.
6. `docs/decisions/` owns architecture decision records.
7. Feature/module docs own details, and deployment runbooks own operational procedures.
8. Historical reports preserve source evidence for their original date and scope.

The documentation index is [docs/README.md](../../README.md). Tests and links are recorded in the [final readiness report](08-final-readiness-report.md).

## Owner update — 2026-12-18

The project owner replaced the earlier data-transfer plan with fresh Supabase initialization. This supersedes the earlier requirements for Aiven `pg_dump`/`pg_restore`, source-size reconciliation, PostgreSQL-major downgrade analysis for old data, and a multi-role `pod_migrator`/`pod_queue` setup. Aiven stays intact. Use only Supabase `postgres` for controlled setup/migrations/bootstrap/permission seed/role provisioning and restricted `pod_runtime` for Fastify. Supabase Data API is disabled if unused. No separate queue login or migration login is needed in this phase.

Render Free sleep is accepted. A Cloudflare Cron Trigger is optional, inactive and requires cold-start measurements, current policy/quota/instance-hours/cost review and explicit owner approval. No paid Render Cron Job, Backend keep-alive logic or queue worker is planned.

Local source/config preparation now includes:

- Admin BFF readiness proxy for the existing Backend `/api/v1/health/ready` route.
- Server-only `ADMIN_BFF_UPSTREAM_TIMEOUT_MS` and `ADMIN_BFF_READINESS_TIMEOUT_MS`, each with a 10-second default. Normal requests cap at 30 seconds, readiness at 75 seconds.
- Up to six sequential readiness GET attempts with two-second gaps inside a 75-second total window. Network errors remain generic service-unavailable states.
- Refresh timeouts preserve cookies. Only an explicit unauthorized response clears an expired session. Mutations are not retried automatically, and supported idempotent commands preserve their key and exact body for explicit retry.
- `frontend/admin/.env.example` now documents the private BFF origin and timeout settings. `backend/.env.example` starts with `PG_POOL_MAX=3`, points to the Supabase CA path, and leaves the queue URL optional. The Backend TLS fallback path remains Aiven-specific for the current Hostless environment, while diagnostics are provider-neutral.
- Root, Backend, Frontend and Admin guidance, architecture/status/roadmap/ADR, the existing Supabase assessment, Render/Cloudflare notes, CI/CD plan, runbook and final readiness record were amended. No new comprehensive report was created.

At the time of this historical entry, the Supabase and Render targets remained unprovisioned. Later execution updates below supersede that interim status.

The 2026-12-18 local verification passed: Admin 39 tests, typecheck, lint and production build; Backend's focused TLS/startup/app set of 23 tests, typecheck and lint; and a local browser check of the unavailable-Backend readiness/retry state. The browser showed six bounded readiness attempts, retained the Admin shell and offered a retry action. Next.js MCP reported no compilation issues, browser/Next errors were empty, and axe reported zero violations. This did not test a real Backend, authentication, database, Render service or Cloudflare Worker.

The prior readiness report at `08-final-readiness-report.md` and README setup paragraph were updated to reflect fresh-schema initialization. Its earlier claims about a blocking Aiven data cutover, migration/data reconciliation and separate migration/queue login roles are superseded. Historical evidence files remain unchanged. The local check did not use or modify `frontend/customer/**`, provider resources, secrets, workflow files, DNS, or either database.

## Backend Render preparation update — 2026-12-18

This update records the current local preparation and supersedes older statements above that the Supabase Dev target was unprovisioned or that local `backend/.env` still targeted Aiven.

- The ignored local `backend/.env` now selects the verified Supabase `pod_runtime` Session Pooler URL, exact CA path and `PG_POOL_MAX=3`. Operator credentials remain local and are not included in Render configuration or documents. No cloud SSL/Data API settings were changed.
- Added a local `render.yaml` draft for a single Free Docker Web Service. Secrets use Render prompt/generated-value fields without values in the file. Auto-deploy is off. Render platform health check uses `/api/v1/health`, while Admin and acceptance use `/api/v1/health/ready`.
- Docker is preferred for the first Render implementation because the existing Dockerfile pins Node 22 and pnpm 11.9.0 and uses the root workspace with Argon2. A native Node service would require a Node 22 pin and a verified monorepo/Argon2 flow. The Docker image was not built because the local Docker daemon was unavailable.
- Backend build, lint, typecheck, 103 unit tests, Supabase `db:check`, `db:app-check`, production-mode startup/readiness and the previously recorded 7 PostgreSQL integration tests passed locally. About 4.5 seconds startup, 40 ms warm readiness and 226 MB instrumented RSS are local measurements only, not Render benchmarks.
- No Render API key/service ID or Dashboard inventory was available. Free/Singapore eligibility, service absence and auto-deploy state are unverified. No service was created or deployment manually initiated by this operator. A deployment triggered by the feature-branch push to a pre-existing service cannot be ruled out. The reviewed implementation and Render configuration were pushed only to the feature branch. `origin/dev` remains at the base commit. No merge or push to `dev` occurred.
- Updated `README.md`, `PROJECT_STATUS.md`, `ARCHITECTURE.md`, `ROADMAP.md`, ADR-001, the Render compatibility assessment, execution runbook and final readiness report. Service creation remains gated by Dashboard confirmation of Free/Singapore eligibility and existing-service inventory. No duplicate overview report was created.

## CI/CD migration and Customer hosting preparation — 2026-12-18

The owner approved migration of the deployment controller to GitHub Actions targeting Render API and separate Cloudflare Admin/Customer Workers. Commit `514775b801e66d61b1ea8ba91ed4a7691f776458` replaces Hostless/Netlify deployment steps with Render exact `commitId` deployment and separate Wrangler deployment jobs. It verifies branch SHA, terminal provider status, API health/readiness, Worker deployment/version IDs and source SHA. New deployment watermark namespaces are `render.backend`, `cloudflare.admin` and `cloudflare.customer`; legacy Hostless/Netlify watermarks are not consulted. Migrations and seed scripts are not part of deployment. Follow-up commits `4e24bf5ddc35ede1c18bf26b229df11fbc765a24` and `c939c94ad244c4f9b9b6a79175198602cbf49466` limit Backend test workers and run quality-only checks on feature pushes. The source is pushed at `b647aa9`. GitHub Actions run #39 passed code checks and standard builds, then stopped at the Cloudflare build-variable guard because at least one required public variable was absent or mismatched; all deployment jobs were skipped. Customer auto-deploy remains disabled pending the owner-operated deployment and successful smoke test.

The Customer source handoff at `feature/customer-deskmat-redesign` commit `b2a8f6d` is already included in the active feature branch. The UI and business source were unchanged. Existing configuration uses `NEXT_PUBLIC_API_BASE_URL` for server-side catalog requests and `NEXT_PUBLIC_SITE_URL` for product canonical metadata. Vinext 1.4.9 compatibility reported 13 supported, 2 partial and 0 unsupported APIs. Customer tests passed 13/13; lint, typecheck, normal Next build, Vinext build and Wrangler dry-run passed locally. Configuration targets Worker `web-lot-chuot-customer-dev` on `workers.dev`. The owner will deploy Customer directly. No live URL, deployment ID, version ID, source SHA or Cloudflare browser runtime check is available yet.

Only Worker adapter/config and Customer dependencies were changed. No UI, Customer authentication, guest cart or order behavior changed. The cart is localStorage preview data, no BFF or backend guest-cart cookie is present, and checkout creates no real order/payment. The checkout order-confirmation control remains disabled. Render `CUSTOMER_ORIGIN` remains unchanged until the owner confirms the deployed URL. Live customer API/CORS, cookie/session, Cloudflare browser and checkout acceptance therefore remain incomplete.

Local CI policy/provider tests cover target selection, changed paths, missing configuration, stale SHA, provider failures and deployment timeouts. YAML parsing and local builds/dry-runs passed. The workspace suite passed 161/161 after Backend Vitest was limited to four workers; lint, typecheck and all 27 provider/policy tests passed. In GitHub run #39, the code and standard app checks passed, but Cloudflare build config failed because at least one of `NEXT_PUBLIC_API_BASE_URL` or `NEXT_PUBLIC_SITE_URL` was missing or mismatched. Provider secrets `RENDER_API_KEY` and `CLOUDFLARE_API_TOKEN` were not used, so their availability remains unverified. The other required variables are `RENDER_SERVICE_ID`, `CLOUDFLARE_ACCOUNT_ID`, `CUSTOMER_CLOUDFLARE_AUTODEPLOY_ENABLED=false`. See the execution runbook for safe setup steps. Long cold-start/sleep testing and resource optimization are deliberately deferred. Existing Hostless/Netlify resources remain for rollback, and no merge to `dev` occurred.
