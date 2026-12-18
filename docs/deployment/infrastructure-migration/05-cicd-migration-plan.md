# CI/CD migration plan

**Reviewed:** 2026-12-18
**Current workflow:** `.github/workflows/ci.yml`
**Readiness:** **READY WITH CONDITIONS** to implement after Render and Worker services exist. No workflow or provider setting was changed in this task.

## Current pipeline

The current GitHub Actions pipeline:

1. Runs on `main`, `dev`, pull requests, and manual dispatch with selectable Dev targets.
2. Installs root pnpm 11.9.0 and Node 22.18.0 with frozen lockfile. Runs lint, typecheck, unit tests, deployment policy tests and monorepo build.
3. Reads cached SHA watermarks and computes independent Backend, Admin and Customer deployment targets from changed paths and explicit manual selection.
4. Refuses stale `dev` commits by checking the remote `dev` SHA before deployment.
5. Uses concurrency groups. Backend deploys exact commit and waits for Hostless readiness. Admin and Customer trigger Netlify build hooks and poll for published deployment matching expected commit and branch.
6. Saves watermarks only after verification. Frontend deploys wait for a selected Backend deploy to pass exact SHA and readiness checks.

Workflow and `.github/scripts` are active implementation. [Run 49851918111](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/49851918111) verifies Netlify Admin and Customer at exact `44d4e5de510cc1aecf11934a36095306b929dd53` on 2026-12-16. Backend's last recorded exact deployment is Hostless at `2df513db6a48f7fdc57142e9548abc8744a917f0` in [run 46680959901](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/46680959901) on 2026-12-01.

## Target pipeline design

Keep GitHub Actions as the single deployment controller. Cloudflare also offers Workers Builds, but activating it alongside Actions would create duplicate triggers. Render auto-deploy should be off. A single workflow should orchestrate target selection and deploy each target only after quality succeeds.

```mermaid
flowchart LR
  Push[dev commit] --> Quality[Lint, types, tests, build, policy checks]
  Quality --> Guard[Confirm remote dev still equals workflow SHA]
  Guard --> Render[Render API deploy exact SHA]
  Render --> VerifyAPI[Verify deployment SHA, status and API readiness]
  VerifyAPI --> Admin[Deploy Admin Worker exact SHA]
  VerifyAPI --> Customer[Deploy Customer Worker exact SHA]
  Admin --> Watermarks[Persist verified deployment watermarks]
  Customer --> Watermarks
```

Target-selection behavior should preserve the current least-work strategy:

- Backend deployment when Backend source, root workspace/build inputs, Docker inputs, Backend deployment scripts, or a Backend-needed environment/config file changes.
- Admin or Customer Worker deployment when that app, its shared package, shared root build dependencies, its adapter config, or applicable deployment script changes.
- A shared API/schema or root dependency change may require both frontend Workers and Backend. Make path ownership tests explicit.
- Manual dispatch allows selected targets after all quality jobs pass. Do not silently skip a target due to missing/wrong SHA watermark.
- Every deployment records requested SHA, provider deployment/version ID, reported deployed source SHA, status, readiness timestamp, and target environment.

## Deployment mechanism comparison

### Render

| Method | Strength | Caution | Plan |
|---|---|---|---|
| Render linked Git with auto-deploy | Minimal setup | Can deploy outside GitHub's target-selection and exact-SHA ordering | Turn off auto-deploy for service controlled by Actions. |
| Render deploy hook | Simple secret URL. Supports a branch/ref override in current hook guidance. | Secret URL is a bearer credential. Must be protected, exact ref verified, and not logged. | Possible minimal fallback after exact SHA behavior is tested. |
| Render API | Accepts `commitId` and returns deploy object with commit and status | API call with `commitId` does not disable auto-deploy. Must set service auto-deploy off first. Scope token to deploy-only if supported. | **Preferred** for auditable exact SHA. Poll returned deploy ID and verify source commit and `live` outcome. |

Render official API reference accepts `commitId`, with a warning that it does not disable auto-deploy. Keep auto-deploy off to prevent duplicate or stale deploys.

### Cloudflare Workers

| Method | Strength | Caution | Plan |
|---|---|---|---|
| Workers Builds | Integrated Git-based build and deployment | Second automation controller beside current GitHub Actions. May deploy based on branch push before target policy completes. | Do not enable while GitHub Actions owns deployment. |
| Chosen adapter CLI from Actions | Reuses current quality, path filters, stale SHA guard, concurrency, and secrets control | Use Wrangler for OpenNext, or vinext's Cloudflare deploy command and `cf` CLI when vinext is selected. Record provider version metadata to correlate source SHA. | **Preferred**. Build and publish Admin and Customer as separate Worker services after quality and target gates. |

Cloudflare docs support both Workers Builds and external CI such as GitHub Actions. Current project shape favors one external workflow for consistent exact-SHA controls.

## Required workflow gates

1. `pnpm install --frozen-lockfile`, lint, typecheck, all required unit tests, OpenAPI/contract consistency, existing deploy-policy tests and build all pass before deployment.
2. Checkout exact workflow commit. Confirm `refs/heads/dev` still points to `GITHUB_SHA` immediately before deployment. Use separate concurrency groups for API, Admin and Customer. Cancel stale queued work if it cannot deploy current `dev` head.
3. Deploy Render by exact SHA, wait for deploy terminal state, assert provider-reported commit equals `GITHUB_SHA`, then check `/api/v1/health/ready` returns success. A plain HTTP 200 from a preview hostname without commit identity is insufficient.
4. Deploy each Worker from the same exact checkout. Capture provider version/deployment ID. Record `GITHUB_SHA` in source/version metadata and confirm provider's deployed version corresponds to that build. Verify on the Worker preview URL and store a watermark only after passing checks.
5. A Worker-only deploy must not rebuild or mutate the database. A Backend deploy must not apply Drizzle migrations or seed permissions automatically.
6. Preserve prior successful deployment IDs/SHAs and provide a manual rollback dispatch. Database rollback remains separate from application rollback.
7. Store path-policy tests for each shared/root file class. Ensure Customer frontend changes remain deployable while preserving Customer ownership and do not cause a Backend deploy by default.

Readiness endpoint is a read-only DB connectivity check. It proves connectivity at that moment. It does not prove migration completeness, transaction correctness, or data integrity.

## Secret and environment migration matrix

No secret values were printed, read for this report, set, or rotated. Existing current secrets are not known from repository source. Rotate only through an approved separate operational procedure.

| Name | Current owner/scope | Target owner/scope | Required | Rotation or handling |
|---|---|---|---|---|
| `HOSTLESS_API_TOKEN` | GitHub secret for Backend deployment | Retire only after verified Render cutover | Existing workflow requires today | Do not remove during migration. |
| `NETLIFY_CUSTOMER_DEV_HOOK`, `NETLIFY_ADMIN_DEV_HOOK` | GitHub secrets for Netlify build hooks | Retire only after both Worker targets and rollback window accepted | Existing workflow requires today | Preserve for rollback window. |
| `NETLIFY_AUTH_TOKEN` | GitHub secret used to verify Netlify deploys | No target equivalent after Worker verifier exists | Existing workflow requires today | Keep until Netlify rollback path is no longer needed. |
| `NETLIFY_CUSTOMER_DEV_SITE_ID`, `NETLIFY_ADMIN_DEV_SITE_ID` | GitHub repository variables | Worker service names/version identifiers | Existing workflow requires today | Variables are identifiers, no secret value. Keep through rollback window. |
| `RENDER_API_KEY` | None in source | GitHub Actions secret, scoped to service deploy if Render supports it | Required for API deploy method | Create only during implementation. Never use account-wide token if a deploy-only token is available. |
| `RENDER_SERVICE_ID` | None | GitHub Actions variable | Required for API deploy method | Identifier, not credential. |
| `CLOUDFLARE_API_TOKEN` | None | GitHub Actions secret, scoped to target account/Workers deploy | Required for CLI deploy | Use scoped token, never Global API Key. |
| `CLOUDFLARE_ACCOUNT_ID` | None | GitHub Actions variable and/or adapter build binding | Required for Worker deploy | Identifier, not secret. |
| `DATABASE_URL` | Backend provider secret for current Aiven app role | Render provider secret for Supabase `pod_runtime` through the Session Pooler | Required for API runtime | The same config variable is used by Drizzle Kit. Supply `postgres` only to a controlled operator migration/bootstrap/seed process, then keep it out of Render. Never expose it to Workers, client bundles, logs or CI outputs. |
| `QUEUE_DATABASE_URL` | Backend provider secret or unset depending on worker config | Leave unset for the current Dev API | Not needed while no business worker handlers are registered | Do not create a queue login or worker in this phase. |
| `PG_POOL_MAX` | Backend env, source default 4 | Render env, initial setting 3 | Runtime tuning | The source accepts 1–10. Measure against actual pooler and API use. |
| `DATABASE_SSL_CA_BASE64` | Current Aiven certificate source varies by local/provider environment | Render secret/config containing the exact Supabase project CA | Required by strict TLS config when path is absent | Use the target CA. No certificate value was copied or rotated here. |
| `DATABASE_SSL_CA_PATH` | Default/fallback points to Aiven local cert path | Leave unset when base64 CA is configured, or use a mounted target CA file | Conditional | `.dockerignore` excludes local cert paths. Do not assume the file exists in image. |
| `AUTH_JWT_SECRET` | Backend environment secret | Render Backend secret | Required when DB is configured | Keep stable during provider-only move if approved. Rotation invalidates access tokens and needs its own plan. |
| `CUSTOMER_ORIGIN`, `ADMIN_ORIGIN` | Backend environment values | Render environment values matching chosen preview/custom origins | Required for origin and CSRF checks | Set after target domains are approved, no DNS changes in this task. |
| `API_BASE_URL` | Admin provider env, source preferred server-only name | Admin Worker runtime binding to Render preview/production-like Dev API origin | Required for Admin BFF | Keep server-side. No secret. Verify binding scope. |
| `ADMIN_BFF_UPSTREAM_TIMEOUT_MS` | Newly documented Admin server setting, default 10000 ms | Admin server runtime variable | Optional, controls normal upstream requests | Keep business requests bounded. Do not automatically retry side-effect mutations. |
| `ADMIN_BFF_READINESS_TIMEOUT_MS` | Newly documented Admin server setting, default 10000 ms | Admin server runtime variable | Optional, controls only the public readiness GET | Admin readiness is retried up to six times with a two-second delay. The normal request timeout is independent. |
| `NEXT_PUBLIC_API_BASE_URL` | Current Netlify build env for Admin and Customer | Customer build/runtime endpoint decision with Customer owner | Currently used | Public endpoint only. Customer source may bake this into build. Never store credentials here. |
| Cloudinary credential names | Backend provider environment | Render Backend secrets | Required for existing media operations | Keep provider, move values only via controlled secret management. No secret values inspected. |
| `CHECKOUT_COD_ENABLED`, `CHECKOUT_FLAT_SHIPPING_FEE_VND`, `CHECKOUT_TAX_AMOUNT_VND`, `ORDER_CANCELLATION_ENABLED` | Backend config reads these names. The example template documents disabled defaults and empty unapproved amounts. | Render Backend environment | Required only when the corresponding approved flow is configured | Keep COD and cancellation disabled until approved policy values exist. |
| `PRODUCT_MEDIA_MAX_PER_PRODUCT`, `PRODUCT_MEDIA_NAMESPACE` | Backend env example and config | Render Backend environment | Optional, non-secret application settings | Preserve current behavior and namespace during provider migration. |

`DATABASE_DIRECT_URL` appears in backend docs but is not read by source. `DATABASE_MIGRATION_URL` is absent and would require an implementation change. Do not create either variable as if the app consumes it.

## Files to change in a later implementation

| File or scope | Proposed change | Classification | Dependency and test |
|---|---|---|---|
| `.github/workflows/ci.yml` | Replace Hostless/Netlify deploy job definitions with Render plus Admin/Customer Worker jobs and explicit target policies | Required | Service IDs, scoped tokens, version/SHA verification, quality remains first |
| `.github/scripts/` | Add Render exact-SHA client/verifier and Worker target/deploy verifiers with tests | Required | Test stale SHA, failed deploy, provider timeout, duplicate run, missing secret masking |
| `frontend/admin/package.json`, `frontend/admin/tsconfig.json`, lint ignore/config, app adapter config | Add chosen Next-to-Workers adapter, two compatible app scripts/config, generated types and ignore rules as needed | Required if Worker remains target | Adapter spike and Next `16.4.6` compatibility evidence |
| `frontend/admin/cloudflare.config.ts`, `frontend/admin/vite.config.ts` or OpenNext/Wrangler equivalents | Add adapter deployment config for a separate Admin Worker | Required after adapter choice | No names or bindings created in this assessment |
| `frontend/customer/**` | Customer-owned adapter scripts/config and potential server binding or BFF work | Proposed handoff only. Not changed here. | Owner review required, keep active UI work intact |
| `backend/.env.example`, `backend/core/database/tls.ts` | Initial pool sample is 3 and TLS diagnostics are provider-neutral. Existing config supports the Supabase CA through Base64. No extra migration URL or provider adapter is added. | Prepared locally | Target TLS and runtime-role check remain pending. Do not change Aiven's active connection values. |
| `frontend/admin/src/app/api/v1/[...path]/route.ts`, `frontend/admin/src/lib/backend-readiness.ts`, `frontend/admin/src/components/admin-shell.tsx` | Readiness-only route, bounded GET retries, configurable timeout and transient refresh handling | Prepared locally | Unit and browser acceptance before target routing |
| Root `AGENTS.md`, Backend/Frontend/Admin agent guidance and canonical docs | Record actual implementation/deployed states after cutover | Required at implementation completion | Provider evidence and exact SHAs, no status promotion from source alone |

## Rollback and release coordination

- During migration, keep Hostless/Netlify deploy paths and credentials until target verification and an agreed rollback window. Do not delete old services in the release PR.
- Initialize a fresh Supabase project from versioned migrations. No Aiven data export or synchronization is part of this phase. Keep Aiven unchanged.
- If Render deployment fails before DB switch, leave existing API routing and provider settings unchanged. Restore previous Render Worker/API versions through their deployment histories if already previewed.
- After the API accepts new Dev writes on Supabase, switching back to the untouched Aiven instance loses those new records unless the owner accepts them as disposable or separately exports/recreates them. No old Aiven data is copied into Supabase.
- Keep DNS/custom-domain routing as a separately approved change after Worker preview acceptance.

Official deployment references were checked 2026-12-17. Updated Render limits and Supabase connection/security references were rechecked 2026-12-18. Sources include [Render deploy docs](https://render.com/docs/deploys), [Render exact-commit API](https://api-docs.render.com/reference/create-deploy), [Cloudflare CI/CD](https://developers.cloudflare.com/workers/ci-cd/), [Workers external GitHub Actions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/), [Cloudflare Worker limits](https://developers.cloudflare.com/workers/platform/limits/), [Supabase connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres), and [Supabase Data API security](https://supabase.com/docs/guides/api/securing-your-api).

Detailed run steps are in [execution and cutover runbook](06-execution-and-cutover-runbook.md). The readiness summary is in [08-final-readiness-report.md](08-final-readiness-report.md).
