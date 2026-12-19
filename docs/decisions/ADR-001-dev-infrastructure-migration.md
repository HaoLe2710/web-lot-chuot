# ADR-001 — Dev infrastructure migration target

- **Status:** Accepted for Dev provider direction. Current deployment and acceptance status is `DEV_READY_WITH_LIMITATIONS` as of 2026-12-19.
- **Decision date:** 2026-12-17, updated 2026-12-19
- **Scope:** Development environment only.
- **Evidence baseline:** `44d4e5de510cc1aecf11934a36095306b929dd53`

## Context

At the start of the assessment, the Dev platform used Hostless for the Fastify API, Aiven PostgreSQL, Netlify for Admin and Customer, Cloudinary for media, and GitHub Actions for quality/deploy workflow. The owner approved a new Dev direction that prioritizes free-tier cost and a small development group. The current repository has a Dockerized pnpm monorepo Backend and Next.js apps. On 2026-12-18 the owner confirmed that the Supabase target would be initialized fresh without Aiven Dev data.

The assessment and dated evidence are in [current-state assessment](../deployment/infrastructure-migration/01-current-state-assessment.md), [Render report](../deployment/infrastructure-migration/02-render-compatibility.md), [Supabase report](../deployment/infrastructure-migration/03-supabase-migration-assessment.md), and [Cloudflare report](../deployment/infrastructure-migration/04-cloudflare-compatibility.md).

## Problem

Project guidance needs one accurate current/target distinction so future changes do not treat historical Hostless, Netlify or Aiven configurations as the approved Dev target. The target needs a simple fresh schema setup, least-privileged API runtime and user-facing recovery from accepted Render Free sleep, while leaving Aiven and active Customer work untouched.

## Alternatives considered

| Alternative | Result |
|---|---|
| Keep Hostless, Aiven and Netlify | Preserves current configuration and workflow. The project owner has selected a free-tier migration direction, so retaining them indefinitely does not meet that direction. Keep them during migration/rollback window. |
| Move API to Render, initialize a fresh Supabase PostgreSQL project, move both frontends to Cloudflare Workers | Matches the approved target direction and preserves Fastify/PostgreSQL/Next.js architecture. Requires compatibility, schema, Free quota, security and runtime acceptance. **Selected as Dev target.** |
| Use a Supabase application backend, Auth, data SDK or Storage | Would add an alternate data/auth path and change project boundaries. Excluded by the approved stack and scope. |
| Move Backend API to Cloudflare Workers, D1, Hono, or microservices | Would replace current Fastify/Node/PostgreSQL architecture and expand scope. Excluded. |
| Select Render native Node runtime immediately | Could be workable but needs monorepo pnpm and Argon2 build/runtime validation. Existing Dockerfile fits the repository build context. Docker is preferred for the first Render spike. |
| Select OpenNext or vinext as a final adapter now | Cloudflare currently recommends vinext, which is beta. The exact apps need project-specific checks. The owner later selected vinext/Wrangler for Dev, subject to per-app local compatibility and live runtime acceptance. |

## Decision

For Dev, the confirmed provider direction is:

| Concern | Decision |
|---|---|
| API hosting | Render Free Web Service using the existing Docker source, verified in Singapore with auto-deploy Off. Current deployment identity is recorded in the 2026-12-19 amendment. |
| Database hosting | Supabase Free PostgreSQL 17.12 in Singapore through the Session Pooler. The fresh project is initialized from the checked-in migrations and serves the existing Fastify API. |
| Admin and Customer hosting | Separate Cloudflare Workers Free services using vinext and Wrangler. Both Dev Workers are deployed and recorded in the 2026-12-19 amendment. Customer commerce integration remains incomplete. |
| Media | Keep Cloudinary. |
| CI/CD | Keep GitHub Actions as the single deployment controller. Run #46 verified Render and Admin; run #49 verified Customer and passed smoke. Exact-SHA, policy, readiness, stale-commit and provider-specific watermark gates remain in use. Feature-branch dispatches skip watermark persistence. |
| Application architecture | Keep Next.js, React, TypeScript, pnpm, Fastify, Node.js, Drizzle, `pg`, PostgreSQL, custom JWT/RBAC, OpenAPI and `pg-boss` foundation. |
| Supabase initialization | The fresh Dev project has applied checked-in Drizzle migrations `0000`–`0003` unchanged. Do not copy Aiven data or reset Aiven. Do not use `drizzle-kit push`. |
| Dev database logins | Use Supabase `postgres` for controlled operator setup/migrations/bootstrap/permission seed/role provisioning. Use restricted `pod_runtime` for Render. Do not add `pod_migrator` or `pod_queue` for this phase. |
| Database access | Keep Supabase as PostgreSQL hosting only. Use the Shared Session Pooler on port 5432 when Render IPv6 is unverified, strict TLS, `PG_POOL_MAX=3` as the initial Dev setting, and disable Data API if unused. |
| Render Free sleep | Accept idle sleep for Dev. Use bounded on-demand Admin readiness checks and retry only a read-only health GET. Do not automatically retry side-effect mutations. |
| Cost objective | Aim for $0/month within confirmed Free quotas and account eligibility. Stop for an explicit cost decision if required behavior exceeds Free limits. |

This ADR does not approve paid upgrades, custom-domain/DNS changes, production architecture, payment policy or broad Customer UI/business changes. Dev deployment approvals and Customer source scope are recorded in the dated execution updates below.

## Rationale

- Follows the owner's explicit Dev provider decision.
- Retains existing Backend and Frontend frameworks and data boundaries.
- Existing Backend Dockerfile preserves root pnpm workspace context and Node 22 runtime, which makes Docker a small initial Render implementation path.
- Supabase PostgreSQL 17.12 supports the existing `pg` and Drizzle boundary. The checked-in migrations and schema were verified on the fresh target. Free-tier quotas and uptime are not a Production SLA. Aiven data migration is explicitly out of scope.
- Existing GitHub Actions contains exact-SHA, stale-commit, quality, concurrency and provider verification patterns to carry into new target jobs.
- Keeping Cloudinary avoids introducing a second media storage boundary during this migration.

## Consequences

### Positive

- Dev provider direction is explicit and aligns with the approved cost goal.
- Fastify remains the authority for business logic, Auth, RBAC, ownership, inventory, orders and media authorization.
- Provider-specific work can be staged, tested and rolled back independently.
- Cloudinary and generated OpenAPI contracts remain in place.

### Costs and risks

- Render Free can sleep after inactivity. The Dashboard showed 512 MB RAM and 0.15 CPU for the deployed Dev service, while application utilization metrics are unavailable on Free. Admin has configurable request/readiness timeouts and bounded GET-only reconnect attempts. Current-version browser acceptance remains open, and extended cold-start optimization is backlog.
- Supabase Free is limited to 500 MB database size, shared compute, no automatic backups, and may pause after a week of inactivity. A manual offsite backup/restore process is required.
- The old Aiven instance and its data remain separate from the fresh Supabase target. Supabase PostgreSQL 17.12 and all four migration results were verified. Aiven's current live version and ledger remain unverified and do not block Dev readiness.
- Runtime and migration commands share `DATABASE_URL` in current Backend config. Use `postgres` only in the controlled operator process and `pod_runtime` in Render. Preserve the existing database role safety guard.
- Cloudflare Workers Free has provider-enforced CPU, memory and request quotas. Both vinext Worker builds are deployed. Customer's bounded HTTP smoke passed, with partial compatibility for image optimization and `reactStrictMode`; full browser/commerce acceptance and resource-limit outcome telemetry remain open.
- Supabase Free has no automatic backups. New Dev writes made after initialization may be lost if the API later switches back to the untouched Aiven instance. Agree whether those new Dev records are disposable before cutover.

## Constraints and open technical decisions

- The current target's PostgreSQL 17.12 and all checked-in Drizzle migrations are verified. For any future fresh target, confirm the exact version and run the migrations before use. No Aiven data export is required for Dev initialization.
- Keep TLS certificate and hostname verification enabled. No `rejectUnauthorized=false` fallback.
- Keep only two Dev database login roles. Use Supabase `postgres` in an operator process for migrations/bootstrap/seed/provisioning and `pod_runtime` for Render. No `pod_migrator` or `pod_queue` in this phase.
- Keep database migration separate from application startup and CI deploy. Do not use `drizzle-kit push`, edit existing migrations or forge migration history.
- Keep Supabase Data API exposure disabled if unused. Its current setting was not independently verified. Do not add Supabase Auth, SDK, Storage or frontend database access.
- Keep checkout fail-closed and do not infer payment, fulfillment or reservation expiry during infrastructure migration.
- Keep Customer UI/business source and `frontend/customer/AGENTS.md` under Customer owner control. Hosting config/dependency preparation is allowed when separately approved and must not change Customer behavior.
- Do not add Cloudflare Images, Workers Paid, Render paid runtime, D1, R2, or a new media service without separate approval against the $0 goal.
- Keep target adapter, service IDs, API hostnames, role names and secret values out of claims until actual implementation evidence exists.

## Interim migration status — 2026-12-18, superseded

At this interim point, database initialization was complete but Render and Cloudflare provider cutover was pending. The final deployment state is recorded below.

## Rollback conditions

- Leave Aiven unchanged and retain old provider resources through acceptance. A failed fresh-target setup does not require restoring Aiven data.
- Before any Supabase writes, the application can return to the old API/database route while Aiven remains unchanged.
- After Supabase accepts new Dev writes, returning to Aiven discards those new records unless the owner explicitly treats Dev state as disposable or separately exports/recreates it. Do not imply the old Aiven data was migrated.
- Keep old provider resources and deployment credentials until each target passes acceptance and its rollback window is explicitly closed. Resource retirement requires a separate authorized action.

## Amendment — 2026-12-18

The project owner superseded the earlier assessment's Aiven data-transfer and multi-role plan. Fresh Supabase initialization requires only the checked-in versioned schema. Aiven connectivity, its data footprint, its backup, and its live migration ledger are historical observations, not prerequisites for initializing the new project. Aiven remains intact.

For this Dev phase, `postgres` and `pod_runtime` are the only database login roles. Supabase `postgres` performs operator-run migration/bootstrap/permission seed and role setup. Render receives only `pod_runtime`. No `pod_migrator`, `pod_queue`, backup/restore pipeline, reconciliation plan, or logical replication is required.

Render Free sleep is accepted. Admin uses an on-demand readiness check with a bounded retry window. Temporary readiness or refresh failures preserve session cookies. Network timeouts remain service-unavailable errors and never trigger automatic mutation retries. A separate scheduled liveness Worker is optional and inactive until evidence, current provider policy/quota/cost review, and explicit owner approval.

## Execution update — 2026-12-18

Fresh Supabase initialization completed on PostgreSQL 17.12. The Admin account and 17-permission Admin role were seeded. Only `pod_runtime` was added, with application-table CRUD, future-table defaults and no elevated attributes. The API roles' application-table grants/defaults were revoked, and all four constraints declared `NOT VALID` were validated on the fresh target. Application-to-pooler TLS passed strict CA and hostname verification. The pooler-to-PostgreSQL leg reports unencrypted, and the project SSL enforcement setting was not changed. No Aiven access, Render deployment, Customer change, CI/CD change, commit or push occurred. This database initialization does not constitute provider cutover.

## Render preparation update — 2026-12-18

The ignored local `backend/.env` now selects Supabase `pod_runtime` through the Session Pooler, the verified CA path and `PG_POOL_MAX=3`. The local `render.yaml` is a draft only. It proposes one Free Docker Web Service in Singapore, root build context, the existing `backend/Dockerfile`, auto-deploy disabled and `/api/v1/health` for Render's platform liveness check. `/api/v1/health/ready` remains the database-dependent readiness endpoint for Admin and acceptance.

Docker is the preferred first implementation path because the existing image pins Node 22 and pnpm 11.9.0 and builds the root monorepo consistently with Argon2. Render native Node could remain an option with an explicit Node 22 pin and a verified workspace/Argon2 install path. The local Docker image was not built because the Docker daemon was unavailable, so neither Render path is runtime-verified yet.

No Render service was created or deployed. Render Dashboard inventory, Free plan and Singapore eligibility were not verified. The current local edits are absent from remote `dev`. The owner later authorized the Render Dev implementation, confirmed the service and its Free/Singapore state, and retained auto-deploy Off. Existing Hostless/Aiven/Netlify resources remain unchanged.

## CI/CD and Customer hosting amendment — 2026-12-18

The owner approved proceeding with CI/CD migration and Admin/Customer Workers Dev hosting. The active feature source now replaces the previous Hostless and Netlify deployment steps with a single GitHub Actions controller for Render API and separate Cloudflare Workers. It checks changed-path policy, exact checked-out/current branch SHA, provider terminal states and runtime health/readiness. Provider watermarks use new Render/Cloudflare namespaces and are written only after successful verification. It does not run migrations or seed data. Feature pushes run quality only, while provider deploy jobs are limited to `dev` pushes or manual dispatch. Customer automatic deployment remains disabled until the owner has deployed and accepted the Customer Worker. Existing Hostless/Netlify resources remain available for rollback.

The owner reserved direct Customer deployment. The active feature branch is prepared with Vinext 1.4.9, Cloudflare Vite plugin 1.68.0 and Wrangler 4.160.1. Compatibility check reported 13 supported APIs, 2 partial and 0 unsupported. Customer tests, lint, typecheck, standard build, Vinext build and Wrangler dry-run passed locally. The changes are limited to deployment configuration/dependencies and do not modify Customer UI or business logic. The app reads `NEXT_PUBLIC_API_BASE_URL` for server-side catalog API calls and `NEXT_PUBLIC_SITE_URL` for product canonical metadata. `web-lot-chuot-customer-dev` has not yet been deployed, so its URL, deployment/version ID, source SHA and live smoke results remain unknown. No Render `CUSTOMER_ORIGIN` change has been made.

GitHub Actions run #39 on feature SHA `b647aa9` passed lint, typecheck, unit/policy tests and standard builds, then failed the Cloudflare build-variable guard because at least one of `NEXT_PUBLIC_API_BASE_URL` or `NEXT_PUBLIC_SITE_URL` was missing or mismatched. All provider jobs were skipped, so secrets `RENDER_API_KEY` and `CLOUDFLARE_API_TOKEN` have not been exercised. Required variables also include `RENDER_SERVICE_ID`, `CLOUDFLARE_ACCOUNT_ID`, and `CUSTOMER_CLOUDFLARE_AUTODEPLOY_ENABLED=false`. Local policy/provider tests passed. The full workspace suite passed 161/161 after limiting Backend Vitest to four workers. No real Actions deploy run has yet verified credentials or provider behavior. Customer cart/auth/order flows remain preview behavior, without guest-cart cookies, a BFF or real checkout. Extended cold-start/sleep recovery and resource optimization were explicitly deferred for this Dev phase. No merge to `dev` or paid service is included.

## Cloudflare verification amendment — 2026-12-18

The later [run #43](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50359919981) ran the manual provider workflow at source SHA `d8e42a46357e580e65806425d1aa688b41108041`. Both Cloudflare uploads succeeded, while the old verifier timed out because the Cloudflare REST schema uses `annotations["workers/message"]`. The active Admin deployment `b68620a3-2703-4818-a65e-a298b594baef` / version `4543c4ba-b8e6-42d7-849a-7845f764ec09` and Customer deployment `5e2fde21-412f-4a14-a7fa-0efe1eedc091` / version `e70dc10d-3885-41a6-a17c-902067e9795d` were confirmed via read-only REST calls at 100% traffic. Each deployment annotation, version annotation and `SOURCE_COMMIT_SHA` binding matched the source SHA. The verifier now selects only the API's active first entry and validates that exact version's metadata. Its policy/provider suite passed 36/36 tests and the corrected verifier passed live read-only checks. Run #43 did not save Cloudflare watermarks or run browser smoke tests. GitHub Actions run #44 passed quality-only checks on the verifier-fix commit, but did not rerun provider deployment. App acceptance remains incomplete and Customer auto-deploy stays disabled. No cloud settings were changed and no merge to `dev` occurred.

## Final deployment amendment — 2026-12-19

Current Dev status is **DEV_READY_WITH_LIMITATIONS**. Run [#46](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50369530719) was dispatched on SHA `2a5c54bd5a928f7e0fa5969a4e34b0e454cc4ad0`. Its quality job passed. Render deployment `dep-dcioe7qfngtc73eb8m40` and Admin deployment/version `378a9527-ae01-42fc-9a38-feffaf72c354` / `6cd04059-7ddd-4bbc-83bc-ad6d8b8d0a86` were verified on that SHA. Render health/readiness and Admin active-version/source-binding verification passed. The overall run failed in the then-current Customer smoke step, which expected a post-submit notice on the initial checkout response.

Run [#49](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50439347246) passed overall on feature SHA `dbf2d5f93a44a339d0c5e0ef15bdfaef4b4d6032`. It verified Customer deployment/version `2b0e3850-3382-47a6-be42-78fa6bc40ede` / `3d45f052-c34e-4e1e-bc90-87cc36983ee0`, a single active version at 100% traffic and matching `SOURCE_COMMIT_SHA`. The corrected smoke passed Render health/readiness and Customer route/checkout checks. Direct read-only smoke on 2026-12-19 passed health/readiness, all 14 listed Customer routes and hero-image content type. Product detail was unavailable because the public catalog has no linked product fixture. Exact-origin CORS checks passed for Admin and Customer; an untrusted origin received no allow-origin header.

These checks establish Dev infrastructure deployment and bounded API/HTTP behavior. They do not establish full Customer business readiness. Customer auth, durable guest-cart session, order creation, payment and live checkout remain incomplete; checkout and cancellation stay fail-closed. Current-version Admin browser acceptance and independently verifiable Worker resource-limit outcomes remain open. Supabase Data API and project SSL enforcement settings remain unverified and unchanged; application-to-pooler TLS/hostname verification passes, and the pooler-to-database leg was observed unencrypted. Extended cold-start optimization is backlog, not a blocker. Feature-branch dispatches skip deployment-watermark persistence. Hostless, Netlify and Aiven remain intact, no `dev` merge has occurred, and this Dev decision grants no Production readiness.
