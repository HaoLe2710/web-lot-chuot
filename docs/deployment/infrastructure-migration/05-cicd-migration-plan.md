# CI/CD migration plan

**Reviewed:** 2026-12-19
**Current workflow:** `.github/workflows/ci.yml`
**Readiness:** **PROVIDER WORKFLOW VERIFIED; DEV_READY_WITH_LIMITATIONS.** Run #46 verified Render and Admin deployment jobs, including exact SHA, health/readiness and active Worker metadata. The run failed overall at the previous Customer checkout smoke assertion. Run #49 passed overall, verified Customer active deployment/version/source binding and passed Customer/Render smoke. Feature-branch manual dispatches do not persist deployment watermarks.

## Previous pipeline — historical state before provider migration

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
| Chosen adapter CLI from Actions | Reuses current quality, path filters, stale SHA guard, concurrency, and secrets control | Use the verified Vinext Vite/Cloudflare plugin configuration and Wrangler-generated Worker configuration. Record deployment ID, version ID and source SHA. | **Selected and deployed for both applications**. Run #46 verified Admin; run #49 verified Customer. Customer business integration remains incomplete. |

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
| `HOSTLESS_API_TOKEN` | Legacy GitHub secret for the retired deployment path | Not read by current workflow | Not required for current deployment | Preserve legacy service/configuration for rollback. Whether this secret remains configured is not asserted. |
| `NETLIFY_CUSTOMER_DEV_HOOK`, `NETLIFY_ADMIN_DEV_HOOK` | Legacy GitHub secrets for Netlify build hooks | Not read by current workflow | Not required for current deployment | Preserve legacy service/configuration for rollback. Whether these secrets remain configured is not asserted. |
| `NETLIFY_AUTH_TOKEN` | Legacy GitHub secret used by the old Netlify verifier | Not read by current workflow | Not required for current deployment | Preserve legacy service/configuration for rollback. Whether it remains configured is not asserted. |
| `NETLIFY_CUSTOMER_DEV_SITE_ID`, `NETLIFY_ADMIN_DEV_SITE_ID` | Legacy GitHub repository variables | Not read by current workflow | Not required for current deployment | Preserve legacy service/configuration for rollback. Whether these variables remain configured is not asserted. |
| `RENDER_API_KEY` | GitHub Actions secret used by the verified Render API deployment | Render exact-commit deployment via `commitId` | Required for backend deployment | Value is not recorded. Follow the existing secret-rotation process. |
| `RENDER_SERVICE_ID` | GitHub Actions variable used by the verified Render deployment | Render Dev Web Service identifier | Required for backend deployment | Identifier only. |
| `CLOUDFLARE_API_TOKEN` | GitHub Actions secret used by the verified Wrangler deployments | Deploy and deployment-list verification for the two Workers | Required for Worker deployments | Value is not recorded. Do not use the Global API Key. |
| `CLOUDFLARE_ACCOUNT_ID` | GitHub Actions variable used by verified Worker deployments | Cloudflare account identifier | Required for Worker deployments | Identifier only. |
| `DATABASE_URL` | Render Backend secret for Supabase `pod_runtime` through the Session Pooler | Current Dev API and Drizzle configuration | Required for API runtime | The same config variable is used by Drizzle Kit. Supply `postgres` only to a controlled operator migration/bootstrap/seed process, then keep it out of Render. Never expose it to Workers, client bundles, logs or CI outputs. |
| `QUEUE_DATABASE_URL` | Unset for the current Dev API | Keep unset while no business worker handlers are registered | Not required for current Dev runtime | Do not create a queue login or worker for this migration. |
| `PG_POOL_MAX` | Backend env, source default 4 | Render env, initial setting 3 | Runtime tuning | The source accepts 1–10. Measure against actual pooler and API use. |
| `DATABASE_SSL_CA_BASE64` | Render runtime uses Supabase CA material for strict TLS | Backend certificate input when no CA file path is supplied | Configured for the verified Render connection | Certificate values are not recorded in this document. |
| `DATABASE_SSL_CA_PATH` | Local `.env.example` points to `./certs/supabase-ca.pem` | Optional certificate file input | Local/operator use only when the file is available | The Docker image excludes local certificate files. Do not assume a workstation path exists in Render. |
| `AUTH_JWT_SECRET` | Backend environment secret | Render Backend secret | Required when DB is configured | Keep stable during provider-only move if approved. Rotation invalidates access tokens and needs its own plan. |
| `CUSTOMER_ORIGIN`, `ADMIN_ORIGIN` | Render environment values | Exact deployed Customer and Admin Worker origins | Required for origin and CSRF checks | Exact-origin CORS checks passed for both deployed origins. No custom domain or DNS change is included. |
| `API_BASE_URL` | Admin provider env, source preferred server-only name | Admin Worker runtime binding to Render preview/production-like Dev API origin | Required for Admin BFF | Keep server-side. No secret. Verify binding scope. |
| `ADMIN_BFF_UPSTREAM_TIMEOUT_MS` | Newly documented Admin server setting, default 10000 ms | Admin server runtime variable | Optional, controls normal upstream requests | Keep business requests bounded. Do not automatically retry side-effect mutations. |
| `ADMIN_BFF_READINESS_TIMEOUT_MS` | Newly documented Admin server setting, default 10000 ms | Admin server runtime variable | Optional, controls only the public readiness GET | Admin readiness is retried up to six times with a two-second delay. The normal request timeout is independent. |
| `NEXT_PUBLIC_API_BASE_URL` | Customer GitHub Actions build variable for the Render API origin | Customer Vinext Worker build | Required by Customer catalog server fetch | Public build-time value, not a credential. Admin uses `API_BASE_URL` for its BFF. |
| Cloudinary credential names | Backend provider environment | Render Backend secrets | Required for existing media operations | Keep provider, move values only via controlled secret management. No secret values inspected. |
| `CHECKOUT_COD_ENABLED`, `CHECKOUT_FLAT_SHIPPING_FEE_VND`, `CHECKOUT_TAX_AMOUNT_VND`, `ORDER_CANCELLATION_ENABLED` | Backend config reads these names. The example template documents disabled defaults and empty unapproved amounts. | Render Backend environment | Required only when the corresponding approved flow is configured | Keep COD and cancellation disabled until approved policy values exist. |
| `PRODUCT_MEDIA_MAX_PER_PRODUCT`, `PRODUCT_MEDIA_NAMESPACE` | Backend env example and config | Render Backend environment | Optional, non-secret application settings | Preserve current behavior and namespace during provider migration. |

`DATABASE_DIRECT_URL` appears in backend docs but is not read by source. `DATABASE_MIGRATION_URL` is absent and would require an implementation change. Do not create either variable as if the app consumes it.

## Status of files from the original implementation plan

| File or scope | Original proposed change | Current status | Evidence or remaining limit |
|---|---|---|---|
| `.github/workflows/ci.yml` | Replace Hostless/Netlify deploy jobs with Render plus separate Admin/Customer Worker jobs | Implemented and provider-verified | Run #46 verified Render/Admin. Run #49 verified Customer and smoke. Feature-branch dispatches skip watermark persistence. |
| `.github/scripts/` | Add provider clients, deployment verifiers, smoke tests and policy tests | Implemented and exercised | Run #49 passed the corrected Customer smoke. Local tests cover stale SHA, missing annotations, partial traffic, provider failures and timeouts. |
| Admin package/config and Worker adapter | Add a Next-to-Workers adapter and separate Worker configuration | Deployed as Admin Worker | Run #46 verified the active version and source binding. Current-version browser acceptance remains open. |
| Customer deployment configuration and dependencies | Add adapter scripts/configuration without changing Customer business behavior | Deployed without editing Customer UI/business source | Run #49 and direct read-only HTTP smoke passed. Customer auth, durable guest cart and real order flow remain incomplete. |
| `frontend/customer/src/**` | Preserve Customer-owned UI and business source | Unchanged | Keep under Customer feature ownership. |
| `backend/.env.example`, `backend/core/database/tls.ts` | Add Supabase CA support, provider-neutral diagnostics and initial pool sample of 3 | Applied and runtime verified | Render connects with `pod_runtime`, strict CA/hostname verification and `PG_POOL_MAX=3`. Aiven remains intact for rollback. |
| Admin BFF route, readiness helper and Admin shell | Add readiness-only route, bounded GET retries, configurable timeout and transient refresh handling | Deployed; Admin Worker source verified in run #46 | Browser checks apply to an earlier Worker version. Current-version browser checks remain open. Cold-start optimization is backlog. |
| `render.yaml` | Prepare a Free Docker Web Service Blueprint without credentials | Draft retained; service is verified separately | The Dashboard service is the operational deployment record. |
| Root/scoped AGENTS and canonical knowledge docs | Record actual implementation, provider state, verification and limits | Refreshed for current Dev state | Exact deployment identities and limits are in the readiness report. |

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

Each provider job checks that the remote selected branch still points to the workflow's full 40-character SHA. Per-provider concurrency groups prevent overlapping deploys. Render checks that auto-deploy is Off, creates a deployment with `commitId`, polls through terminal state, verifies the reported commit and GETs health plus readiness before updating its watermark. It does not run migrations or seeds. Cloudflare builds the checked-out source, verifies generated Worker config and source SHA, runs Wrangler dry-run, deploys separate Admin/Customer targets, then reads the REST deployment list's active first entry. It requires one version at 100%, the `annotations["workers/message"]` value `source-sha:<SHA>`, matching version metadata, and the version's `SOURCE_COMMIT_SHA` plain-text binding. It never accepts an older matching deployment behind the active entry. Customer smoke requests must pass before its watermark can be saved. `CUSTOMER_CLOUDFLARE_AUTODEPLOY_ENABLED` remains `false` in the verified Dev configuration; these feature-branch dispatches exercised the controlled manual path and did not activate automatic Customer deployment. Frontend deploys wait for Render readiness whenever Render is in the same selected deployment set.

Local policy/provider tests cover target/path selection, missing credentials/configuration, stale branch SHA, API failure, wrong or stale deployment SHA, missing annotations, partial traffic, version metadata mismatch and provider polling timeout. The previous workspace and Customer build results remain recorded in their dated sections. Run #43's Cloudflare REST schema mismatch and its skipped smoke/watermark steps are historical and were resolved by the verifier change and the subsequent run #49.

### Cloudflare verification incident and resolution — 2026-12-18

Run [#43](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50359919981) shows Wrangler reporting Customer version `e70dc10d-3885-41a6-a17c-902067e9795d` and Admin version `4543c4ba-b8e6-42d7-849a-7845f764ec09`, followed by verifier timeouts for both targets. Read-only calls to the Cloudflare REST API confirmed that deployment annotations use the literal key `workers/message`; Wrangler `--message "source-sha:<SHA>"` appears on both the deployment and version metadata.

The active deployment list entry and version metadata were checked directly. Customer is active at deployment `5e2fde21-412f-4a14-a7fa-0efe1eedc091`, version `e70dc10d-3885-41a6-a17c-902067e9795d`, at 100% traffic. Admin is active at deployment `b68620a3-2703-4818-a65e-a298b594baef`, version `4543c4ba-b8e6-42d7-849a-7845f764ec09`, at 100% traffic. Both deployment annotations, version annotations and `SOURCE_COMMIT_SHA` plain-text binding values match `d8e42a46357e580e65806425d1aa688b41108041`. Cloudflare's [List Worker Deployments API](https://developers.cloudflare.com/api/workers/deployments/methods/list/) identifies the first deployment list entry as the one actively serving traffic. Its [Get Worker Version API](https://developers.cloudflare.com/api/workers/versions/methods/get/) returns version annotations and bindings.

The verifier now reads `annotations["workers/message"]`, selects only that active entry, checks the single 100% version, retrieves that exact version's metadata, and matches its annotation and `SOURCE_COMMIT_SHA` binding. Regression coverage includes wrong SHA, an older matching deployment behind a different active SHA, stale deployment time, missing/legacy annotations, partial traffic, mismatched version ID/annotation/binding, provider errors and timeout. The deployment policy/provider suite passed 36/36 tests. The corrected verifier was also run read-only against both active Workers and returned the same deployment/version IDs and binding SHA. GitHub Actions run #44 passed the quality-only feature-push checks on verifier-fix commit `85da3d2`; it did not deploy. No cloud settings were changed. Run #43 did not save deployment watermarks or run Customer smoke tests; a future controlled Actions run must pass the corrected verifier and smoke gates before those watermarks are written.

### Customer checkout smoke correction — 2026-12-18

The Customer smoke test now validates the initial `GET /checkout` preview notice from `CheckoutPage` and the disabled “Xác nhận đơn preview” control. The separate post-submit message is conditional UI and is not expected in the initial HTML. Regression tests cover valid protected HTML, missing preview notice and an enabled confirmation control. The test is part of the GitHub Actions policy/provider test command. Commit `7c5b7cbafd8d4a261f7c5221109ec8ff441810f3` passed quality workflow run [#47](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50377618895), including the new tests and both Worker dry-runs. The workflow still deploys only for `dev` pushes or manual dispatch, so the three provider deploy jobs were skipped for this feature-branch push.

At that point, read-only GET checks of the live Customer Worker passed for 14 routes, but the full smoke was blocked by temporary Render HTTP 502 responses. This dated incident was resolved by the later run #49 and a direct smoke pass on 2026-12-19.

### Current provider acceptance — 2026-12-19

- Run #46 ([workflow](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50369530719)) ran on feature SHA `2a5c54bd5a928f7e0fa5969a4e34b0e454cc4ad0`. The quality job and Render/Admin deployment jobs passed. Render deployment `dep-dcioe7qfngtc73eb8m40` passed exact-SHA, health and readiness verification. Admin deployment/version `378a9527-ae01-42fc-9a38-feffaf72c354` / `6cd04059-7ddd-4bbc-83bc-ad6d8b8d0a86` passed active-version, 100% traffic and matching source-binding verification. The workflow failed overall because the older Customer smoke expected a post-submit notice on initial checkout HTML.
- Run #49 ([workflow](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50439347246)) ran on SHA `dbf2d5f93a44a339d0c5e0ef15bdfaef4b4d6032` and passed overall. Customer deployment/version `2b0e3850-3382-47a6-be42-78fa6bc40ede` / `3d45f052-c34e-4e1e-bc90-87cc36983ee0` was verified as the active 100% deployment, with matching version annotation and `SOURCE_COMMIT_SHA` binding. The corrected smoke passed Render health/readiness and Customer route/checkout assertions.
- Direct read-only smoke on 2026-12-19 passed Render health/readiness, all 14 listed Customer routes, checkout preview notice and disabled order-confirmation control, and hero-image content type. Product detail was unavailable because the public catalog had no linked product fixture. Exact-origin CORS passed for Admin and Customer origins; an untrusted origin received no `Access-Control-Allow-Origin` header.
- The CI workflow keeps GitHub Actions as the single deployment controller. Render auto-deploy remains Off. It does not migrate or seed the database. Old Hostless/Netlify watermarks are ignored. Feature-branch dispatches skip persistence of new provider watermarks until the supported deployment branch is used.
- These results verify infrastructure deployment, readiness and bounded HTTP behavior. They do not constitute Customer browser E2E or full commerce acceptance. Customer authentication, durable guest-cart session, real order/payment flow and product-detail data remain incomplete. Checkout/cancellation remain fail-closed. No merge or legacy service removal occurred.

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

The owner first deployed Customer through manual run #43, whose verifier timed out. Subsequent run #49 passed the corrected verification and smoke gates. `CUSTOMER_CLOUDFLARE_AUTODEPLOY_ENABLED` remains `false` because this update does not enable automatic deployments. Run #49 validates the manual path only. Retain Hostless/Netlify resources for rollback. No Cloudflare custom domain, Git integration, paid plan, or Render auto-deploy is part of this workflow.
