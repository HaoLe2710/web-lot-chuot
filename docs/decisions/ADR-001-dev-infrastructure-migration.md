# ADR-001 — Dev infrastructure migration target

- **Status:** Accepted for Dev provider direction, amended 2026-12-18 for fresh Supabase initialization and bounded cold-start recovery.
- **Decision date:** 2026-12-17, updated 2026-12-18
- **Scope:** Development environment only.
- **Evidence baseline:** `44d4e5de510cc1aecf11934a36095306b929dd53`

## Context

The current Dev platform uses Hostless for the Fastify API, Aiven PostgreSQL, Netlify for Admin and Customer, Cloudinary for media, and GitHub Actions for quality/deploy workflow. The owner approved a new Dev direction that prioritizes free-tier cost and a small development group. The current repository has a Dockerized pnpm monorepo Backend and Next.js apps. On 2026-12-18 the owner confirmed that the Supabase target will be initialized fresh and does not need Aiven Dev data.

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
| Select OpenNext or vinext as a final adapter now | Cloudflare currently recommends vinext, which is beta. The exact app Next.js version and route compatibility have not been verified. Keep the adapter choice open until Admin and Customer compatibility checks. |

## Decision

For Dev, the confirmed provider direction is:

| Concern | Decision |
|---|---|
| API hosting | Render Free Web Service using existing Docker source as the preferred implementation path, subject to Free plan and Singapore region eligibility. |
| Database hosting | Supabase Free PostgreSQL, Singapore if available to the account. Supabase is PostgreSQL hosting for the existing Fastify API. |
| Admin and Customer hosting | Separate Cloudflare Workers. The Next.js adapter is not yet selected. |
| Media | Keep Cloudinary. |
| CI/CD | Keep GitHub Actions and replace deployment targets only after exact-SHA and rollback gates are implemented. |
| Application architecture | Keep Next.js, React, TypeScript, pnpm, Fastify, Node.js, Drizzle, `pg`, PostgreSQL, custom JWT/RBAC, OpenAPI and `pg-boss` foundation. |
| Supabase initialization | Create a new empty Dev project and apply checked-in Drizzle migrations `0000`–`0003` unchanged. Do not copy Aiven data or reset Aiven. Do not use `drizzle-kit push`. |
| Dev database logins | Use Supabase `postgres` for controlled operator setup/migrations/bootstrap/permission seed/role provisioning. Use restricted `pod_runtime` for Render. Do not add `pod_migrator` or `pod_queue` for this phase. |
| Database access | Keep Supabase as PostgreSQL hosting only. Use the Shared Session Pooler on port 5432 when Render IPv6 is unverified, strict TLS, `PG_POOL_MAX=3` as the initial Dev setting, and disable Data API if unused. |
| Render Free sleep | Accept idle sleep for Dev. Use bounded on-demand Admin readiness checks and retry only a read-only health GET. Do not automatically retry side-effect mutations. |
| Cost objective | Aim for $0/month within confirmed Free quotas and account eligibility. Stop for an explicit cost decision if required behavior exceeds Free limits. |

This ADR does not approve resource creation, migration, DNS changes, secret updates, deployment, production architecture, payment policy or Customer source changes.

## Rationale

- Follows the owner's explicit Dev provider decision.
- Retains existing Backend and Frontend frameworks and data boundaries.
- Existing Backend Dockerfile preserves root pnpm workspace context and Node 22 runtime, which makes Docker a small initial Render implementation path.
- Supabase's ordinary PostgreSQL supports the existing `pg` and Drizzle boundary in principle. Exact target version, checked-in migration compatibility and account limits still need evidence. Aiven data migration is explicitly out of scope.
- Existing GitHub Actions contains exact-SHA, stale-commit, quality, concurrency and provider verification patterns to carry into new target jobs.
- Keeping Cloudinary avoids introducing a second media storage boundary during this migration.

## Consequences

### Positive

- Dev provider direction is explicit and aligns with the approved cost goal.
- Fastify remains the authority for business logic, Auth, RBAC, ownership, inventory, orders and media authorization.
- Provider-specific work can be staged, tested and rolled back independently.
- Cloudinary and generated OpenAPI contracts remain in place.

### Costs and risks

- Render Free can sleep after 15 idle minutes, takes about one minute to wake, and supplies 512 MB RAM/0.1 CPU. Admin now has a configurable normal request timeout, a separate readiness timeout and bounded GET-only reconnect attempts. User experience still needs local and target acceptance.
- Supabase Free is limited to 500 MB database size, shared compute, no automatic backups, and may pause after a week of inactivity. A manual offsite backup/restore process is required.
- Aiven historical evidence identifies PostgreSQL 18.7, but the target will be empty. Supabase exact version and compatibility of the checked-in migrations remain unverified until a target project exists.
- Runtime and migration commands share `DATABASE_URL` in current Backend config. Use `postgres` only in the controlled operator process and `pod_runtime` in Render. Preserve the existing database role safety guard.
- Cloudflare Workers Free has 10 ms CPU/request and a 100,000 request/day limit. vinext is beta. Dynamic SSR, cookies, API proxy, image behavior, Next version and Customer 3D modules need a project-specific spike.
- Supabase Free has no automatic backups. New Dev writes made after initialization may be lost if the API later switches back to the untouched Aiven instance. Agree whether those new Dev records are disposable before cutover.

## Constraints and open technical decisions

- Confirm the exact Supabase PostgreSQL version and run all checked-in Drizzle migrations on a fresh target before using it. No source version/ledger inspection or Aiven data export is required for this initialization.
- Keep TLS certificate and hostname verification enabled. No `rejectUnauthorized=false` fallback.
- Keep only two Dev database login roles. Use Supabase `postgres` in an operator process for migrations/bootstrap/seed/provisioning and `pod_runtime` for Render. No `pod_migrator` or `pod_queue` in this phase.
- Keep database migration separate from application startup and CI deploy. Do not use `drizzle-kit push`, edit existing migrations or forge migration history.
- Keep current Supabase Data API exposure disabled if unused. Do not add Supabase Auth, SDK, Storage or frontend database access.
- Keep checkout fail-closed and do not infer payment, fulfillment or reservation expiry during infrastructure migration.
- Leave `frontend/customer/**` and `frontend/customer/AGENTS.md` under Customer owner control.
- Do not add Cloudflare Images, Workers Paid, Render paid runtime, D1, R2, or a new media service without separate approval against the $0 goal.
- Keep target adapter, service IDs, API hostnames, role names and secret values out of claims until actual implementation evidence exists.

## Migration status

**DATABASE INITIALIZATION COMPLETE / PROVIDER CUTOVER PENDING.** The confirmed Supabase Dev project now has the checked-in schema, Admin/RBAC bootstrap and restricted `pod_runtime` role. Backend connectivity, readiness and PostgreSQL integration evidence are recorded in the linked execution documents. No Render or Cloudflare service was provisioned and no provider cutover occurred. Current Aiven, Hostless and Netlify configuration remains active. Do not promote a provider to `DEPLOYED` without provider deployment evidence.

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

No Render service was created or deployed. Render Dashboard inventory, Free plan and Singapore eligibility were not verified. The current local edits are absent from remote `dev`. The owner has now authorized committing and pushing the feature branch and proceeding through this Render Dev phase, while keeping auto-deploy off and excluding merges to `dev`. Dashboard creation still depends on confirming Free/Singapore availability and checking that no matching service already exists. Current Hostless/Aiven/Netlify provider resources remain unchanged.
