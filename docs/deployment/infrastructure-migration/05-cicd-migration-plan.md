# CI/CD migration plan

**Reviewed:** 2026-12-18
**Current workflow:** `.github/workflows/ci.yml`
**Readiness:** **PROVIDER DEPLOYS OBSERVED; ACTIONS VERIFICATION FIXED LOCALLY.** Render, Admin and Customer deployments have run through the new workflow. Run #43 deployed both Workers at the requested source SHA, but the old Cloudflare verifier timed out because it read the wrong REST annotation key. Live Cloudflare metadata and the corrected verifier now confirm each active version at 100%; GitHub Actions watermarks and Customer smoke checks were not saved by that failed run.

## Current pipeline

Before this phase, the GitHub Actions pipeline:

1. Runs on `main`, `dev`, pull requests, and manual dispatch with selectable Dev targets.
2. Installs root pnpm 11.9.0 and Node 22.18.0 with frozen lockfile. Runs lint, typecheck, unit tests, deployment policy tests and monorepo build.
3. Read old cached Hostless/Netlify SHA watermarks and computed per-app deployment targets from changed paths and manual selection.
4. Refused stale `dev` commits by checking the remote `dev` SHA before deployment.
5. Used concurrency groups. Backend deployed through Hostless; Admin and Customer used Netlify build hooks and published-deployment polling.
6. Saved old provider watermarks after verification. Frontend deploys waited for a selected Backend deploy to pass SHA and readiness checks.

Historical evidence includes [Run 49851918111](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/49851918111) for Netlify Admin and Customer SHA `44d4e5de510cc1aecf11934a36095306b929dd53` on 2026-12-16 and [run 46680959901](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/46680959901) for Hostless Backend SHA `2df513db6a48f7fdc57142e9548abc8744a917f0` on 2026-12-01. Those old watermark namespaces do not establish Render or Cloudflare deployment state.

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
| Chosen adapter CLI from Actions | Reuses current quality, path filters, stale SHA guard, concurrency, and secrets control | Use the verified Vinext Vite/Cloudflare plugin configuration and Wrangler-generated Worker configuration. Record deployment ID, version ID and source SHA. | **Selected for both applications**. Admin was already deployed manually; Customer compatibility/build/dry-run passed locally. Customer is a separate Worker service and remains undeployed until owner action. |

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

## Current implementation update — 2026-12-18

The new `.github/workflows/ci.yml`, committed locally as `514775b801e66d61b1ea8ba91ed4a7691f776458`, keeps GitHub Actions as the sole deployment controller. It targets Render via the Render API and separate Admin/Customer Workers via Wrangler. It restores/saves only `dev-render-backend-*`, `dev-cloudflare-admin-*` and `dev-cloudflare-customer-*` cache watermarks. It does not read Hostless or Netlify watermarks. The existing manual selections remain `backend-admin`, `all`, `backend`, `customer`, `admin` and `both`. Follow-up commits `4e24bf5ddc35ede1c18bf26b229df11fbc765a24` and `c939c94ad244c4f9b9b6a79175198602cbf49466` limit Backend Vitest workers and run quality checks on feature pushes. Feature pushes do not deploy; provider jobs remain restricted to `dev` pushes and manual dispatch.

Each provider job checks that the remote selected branch still points to the workflow's full 40-character SHA. Per-provider concurrency groups prevent overlapping deploys. Render checks that auto-deploy is Off, creates a deployment with `commitId`, polls through terminal state, verifies the reported commit and GETs health plus readiness before updating its watermark. It does not run migrations or seeds. Cloudflare builds the checked-out source, verifies generated Worker config and source SHA, runs Wrangler dry-run, deploys separate Admin/Customer targets, then reads the REST deployment list's active first entry. It requires one version at 100%, the `annotations["workers/message"]` value `source-sha:<SHA>`, matching version metadata, and the version's `SOURCE_COMMIT_SHA` plain-text binding. It never accepts an older matching deployment behind the active entry. Customer smoke requests must pass before its watermark can be saved. Customer automatic deployment remains gated by repository variable `CUSTOMER_CLOUDFLARE_AUTODEPLOY_ENABLED`, set to `false` until Customer runtime smoke acceptance. Frontend deploys wait for Render readiness whenever Render is in the same selected deployment set.

Local policy/provider tests cover target/path selection, missing credentials/configuration, stale branch SHA, API failure, wrong or stale deployment SHA, missing annotations, partial traffic, version metadata mismatch and provider polling timeout. The previous workspace and Customer build results remain recorded in their dated sections. GitHub Actions run #43 on feature SHA `d8e42a46357e580e65806425d1aa688b41108041` passed the quality job and both Wrangler deploy commands. The former Cloudflare verifier timed out, so Customer smoke and the three provider watermark-save steps were skipped. The failure was the REST schema mismatch documented below, not a deployment upload failure.

### Cloudflare verification incident and resolution — 2026-12-18

Run [#43](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50359919981) shows Wrangler reporting Customer version `e70dc10d-3885-41a6-a17c-902067e9795d` and Admin version `4543c4ba-b8e6-42d7-849a-7845f764ec09`, followed by verifier timeouts for both targets. Read-only calls to the Cloudflare REST API confirmed that deployment annotations use the literal key `workers/message`; Wrangler `--message "source-sha:<SHA>"` appears on both the deployment and version metadata.

The active deployment list entry and version metadata were checked directly. Customer is active at deployment `5e2fde21-412f-4a14-a7fa-0efe1eedc091`, version `e70dc10d-3885-41a6-a17c-902067e9795d`, at 100% traffic. Admin is active at deployment `b68620a3-2703-4818-a65e-a298b594baef`, version `4543c4ba-b8e6-42d7-849a-7845f764ec09`, at 100% traffic. Both deployment annotations, version annotations and `SOURCE_COMMIT_SHA` plain-text binding values match `d8e42a46357e580e65806425d1aa688b41108041`. Cloudflare's [List Worker Deployments API](https://developers.cloudflare.com/api/workers/deployments/methods/list/) identifies the first deployment list entry as the one actively serving traffic. Its [Get Worker Version API](https://developers.cloudflare.com/api/workers/versions/methods/get/) returns version annotations and bindings.

The verifier now reads `annotations["workers/message"]`, selects only that active entry, checks the single 100% version, retrieves that exact version's metadata, and matches its annotation and `SOURCE_COMMIT_SHA` binding. Regression coverage includes wrong SHA, an older matching deployment behind a different active SHA, stale deployment time, missing/legacy annotations, partial traffic, mismatched version ID/annotation/binding, provider errors and timeout. The deployment policy/provider suite passed 36/36 tests. The corrected verifier was also run read-only against both active Workers and returned the same deployment/version IDs and binding SHA. GitHub Actions run #44 passed the quality-only feature-push checks on verifier-fix commit `85da3d2`; it did not deploy. No cloud settings were changed. Run #43 did not save deployment watermarks or run Customer smoke tests; a future controlled Actions run must pass the corrected verifier and smoke gates before those watermarks are written.

### Customer checkout smoke correction — 2026-12-18

The Customer smoke test now validates the initial `GET /checkout` preview notice from `CheckoutPage` and the disabled “Xác nhận đơn preview” control. The separate post-submit message is conditional UI and is not expected in the initial HTML. Regression tests cover valid protected HTML, missing preview notice and an enabled confirmation control. The test is part of the GitHub Actions policy/provider test command. Commit `7c5b7cbafd8d4a261f7c5221109ec8ff441810f3` passed quality workflow run [#47](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50377618895), including the new tests and both Worker dry-runs. The workflow still deploys only for `dev` pushes or manual dispatch, so the three provider deploy jobs were skipped for this feature-branch push.

Read-only GET checks of the live Customer Worker passed for 14 routes and the hero image `HEAD` request. Both full smoke invocations remain blocked at Render's health preflight with HTTP 502; three intervening read-only health/readiness probe rounds returned the same status. No form was submitted and no data was written. Keep Customer acceptance incomplete until the integrated smoke passes.

### Actions configuration

In GitHub, open repository **Settings → Secrets and variables → Actions**. Add these repository secrets using the **Secrets** tab:

- `RENDER_API_KEY`, scoped to the Render service/deploy operation when available.
- `CLOUDFLARE_API_TOKEN`, account-scoped to only the Admin and Customer Worker resources with Workers edit/deploy permissions. Do not use the Global API Key. Cloudflare documents the Workers Editor role for deployment automation in its [Workers authorization guidance](https://developers.cloudflare.com/workers/authorization/).

Add these repository variables using the **Variables** tab:

- `RENDER_SERVICE_ID`, the service identifier from the Render service dashboard.
- `CLOUDFLARE_ACCOUNT_ID`, the account identifier for the Workers account.
- `NEXT_PUBLIC_API_BASE_URL`, exactly `https://web-lot-chuot-api-dev.onrender.com`.
- `NEXT_PUBLIC_SITE_URL`, set to `https://web-lot-chuot-customer-dev.lengochao123-27102004.workers.dev` for the deployed Customer Worker.
- `CUSTOMER_CLOUDFLARE_AUTODEPLOY_ENABLED`, set to `false` initially.

No database credentials, Admin password, JWT secret, or Customer credential belongs in GitHub Actions. GitHub's current repository UI path is documented in [GitHub Actions secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets) and [workflow variables](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables).

The owner deployed Customer through manual workflow run #43 and Wrangler confirmed the `workers.dev` URL above. Customer runtime smoke checks were skipped after the former verifier timed out, so keep automatic Customer deployment disabled until a controlled Actions run passes verification and smoke gates. Retain old Hostless/Netlify services and rollback settings until each replacement has its own accepted release window. No Cloudflare custom domain, Git integration, paid plan, or Render auto-deploy is part of this workflow.
