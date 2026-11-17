# Product Catalog Cloud E2E Report

**Run date:** 2026-11-17 · **Branch:** `dev`
**Result:** **BLOCKED** — this run did not reach a Cloud environment. It is not an application FAIL and it is not a Cloud E2E PASS.

## Scope and safeguards

Added an isolated Playwright Cloud Development configuration and suite. It does not import or run the local `global-setup.ts` / `global-teardown.ts`, does not connect to PostgreSQL directly, does not run migrations, and does not call any catalog endpoint until Cloud preflight and Admin session checks pass. Existing local E2E files are unchanged.

The suite accepts explicit `E2E_CLOUD_API_URL`, `E2E_CLOUD_CUSTOMER_URL`, and `E2E_CLOUD_ADMIN_URL` values. The API URL must identify Hostless app `web-lot-chuot-api-dev`; Netlify URLs must identify the `dev` branch deploy. Netlify's documented default branch URL contains the branch prefix, such as `dev--<site>.netlify.app`; a configured custom dev branch subdomain is also accepted ([Netlify branch deploy URLs](https://docs.netlify.com/deploy/deploy-types/branch-deploys/), [custom branch domains](https://docs.netlify.com/manage/domains/manage-domains/manage-domains-for-branch-deploys/)). The suite does not infer or substitute any deployment URL.

Before Admin login or catalog writes, the suite also requires `E2E_CLOUD_CUSTOMER_API_URL` and `E2E_CLOUD_ADMIN_API_URL` to match the Hostless Dev API origin. These are non-secret confirmations copied from the Netlify Dev site's `NEXT_PUBLIC_API_BASE_URL` and the Admin BFF's resolved `API_BASE_URL` (or supported fallback) settings. This gate prevents the test from writing through a Dev branch site whose BFF is configured to another API environment.

Admin credentials are read only from `E2E_CLOUD_ADMIN_EMAIL` and `E2E_CLOUD_ADMIN_PASSWORD`. No credentials, cookies, JWTs, authorization headers, raw error messages, or stack traces are written to the diagnostics attachment. Traces, screenshots, and video are disabled. There are no delete endpoints in the catalog route set, so a future run will record created IDs and final state rather than attempt unsafe cleanup.

## Current run results

| Case | Status | Expected | Actual / evidence | HTTP / URL |
|---|---|---|---|---|
| Explicit Cloud target configuration | **BLOCKED** | Three valid HTTPS Dev deployment URLs | `E2E_CLOUD_API_URL`, `E2E_CLOUD_CUSTOMER_URL`, and `E2E_CLOUD_ADMIN_URL` are absent from the process and local `.env` files. No URL was inferred. | No request |
| Netlify app API base URL configuration | **BLOCKED** | Customer `NEXT_PUBLIC_API_BASE_URL` and Admin resolved API base URL confirmations match the explicit Hostless Dev API | `E2E_CLOUD_CUSTOMER_API_URL` and `E2E_CLOUD_ADMIN_API_URL` are absent from the process and local `.env` files. | No login or write |
| API readiness and PostgreSQL | **BLOCKED** | HTTP 200, `data.status=ready`, `data.dependencies.postgresql=available` | Not replayed because the explicit API URL is missing. Prior user-provided evidence reported HTTP 200 and PostgreSQL available; that is not a result from this run. | No URL / no request |
| Public product listing | **BLOCKED** | HTTP 200 public listing envelope | Not replayed because the explicit API URL is missing. Prior user-provided evidence reported HTTP 200 and `total=0`; that is not a result from this run. | No URL / no request |
| Customer `/products` | **BLOCKED** | HTTP 200 on the supplied Customer Dev origin and catalog page rendered | No Customer Dev URL supplied; no navigation. | No URL / no request |
| Admin `/login` | **BLOCKED** | HTTP 200 on the supplied Admin Dev origin and login form rendered | No Admin Dev URL supplied; no navigation. | No URL / no request |
| Anonymous Admin route protection | **BLOCKED** | `/products` redirects to same-origin `/login` | No Admin Dev URL supplied; no navigation. | No URL / no request |
| Admin BFF availability | **BLOCKED** | Unauthenticated `/api/v1/admin/auth/me` returns HTTP 401 `UNAUTHORIZED` | No Admin Dev URL supplied; no request. | No URL / no request |
| Customer browser CORS and Hostless request target | **BLOCKED** | Browser fetch succeeds; response origin equals the explicit Hostless Dev API origin | Neither frontend nor API URL was available; no browser request. | No URL / no request |
| Admin test account availability | **BLOCKED** | Dedicated E2E Admin account supplied through environment or secret store | `E2E_CLOUD_ADMIN_EMAIL` and `E2E_CLOUD_ADMIN_PASSWORD` are absent. No credential was read or entered. | No URL / no request |
| Admin login and token non-disclosure | **BLOCKED** | Login succeeds; response exposes no access/refresh tokens to JavaScript | No URL or account; no login request. | No URL / no request |
| Admin cookie policy | **BLOCKED** | Access/refresh cookies are HttpOnly, Secure, SameSite=Lax, path `/api/v1/admin` | No authenticated session; no cookies inspected. | No URL / no request |
| Admin refresh rotation | **BLOCKED** | BFF refresh returns 200 and rotates the refresh cookie | No authenticated session; no refresh request. | No URL / no request |
| Admin reload persistence | **BLOCKED** | Reload retains authenticated Admin shell | No authenticated session; no reload. | No URL / no request |
| Admin logout and post-logout route protection | **BLOCKED** | Logout returns 200, clears auth cookies, and `/products` redirects to `/login` | No authenticated session; no logout request or route navigation. | No URL / no request |
| Admin BFF → Hostless target consistency | **BLOCKED** | BFF identity/permissions match read-only authentication against the explicit Hostless Dev API | No target URL or Admin credentials; read-only parity check not run. | No URL / no request |
| Create Product Metadata | **BLOCKED** | Create unique `E2E_DEV_` metadata through authenticated Admin BFF | Preflight/auth gates did not pass; no write. | No URL / no request |
| Create Product Type | **BLOCKED** | Create unique Product Type referencing the test metadata | Metadata was not created; no write. | No URL / no request |
| Create Category | **BLOCKED** | Create unique active `E2E_DEV_` category | Product Type was not created; no write. | No URL / no request |
| Create draft Product and two Variants | **BLOCKED** | Create DRAFT product with two distinct SKUs and prices | Taxonomy and auth prerequisites did not pass; no write. | No URL / no request |
| Draft invisibility | **BLOCKED** | Draft absent from public API listing/detail and Customer `/products` | No test product was created. | No URL / no request |
| Publish checklist and publish | **BLOCKED** | Checklist is publishable; product transitions to ACTIVE | No test product was created. | No URL / no request |
| Published API listing/detail and variant data | **BLOCKED** | Product is public with both variants and distinct prices | No test product was published. | No URL / no request |
| Customer runtime API/data parity | **BLOCKED** | Customer Dev returns the uniquely published Hostless test product | No test product was created; runtime API parity not checked. | No URL / no request |
| Customer detail and variant switching | **BLOCKED** | Product detail renders; choosing each variant updates SKU and price | No test product was published; no navigation. | No URL / no request |
| Unpublish and public visibility | **BLOCKED** | Product returns to DRAFT and disappears from public API and Customer listing | No test product was created; no unpublish request. | No URL / no request |
| Database consistency and cleanup | **BLOCKED** | Read-only verification of created IDs/final state; cleanup only if safe API exists | No data created; no database query or cleanup was performed. | No database access |

The Admin BFF does not expose its server-side `API_BASE_URL` to the browser. Before any future catalog write, the suite compares an authenticated read-only identity/permission response from that BFF with one from the explicitly validated Hostless Dev API. This is a runtime parity guard; it does not replace inspection of the Netlify site's server environment configuration.

The diagnostics captured by this run contain the missing variable names and blocked cases only. No browser navigation occurred, so there are no application console errors or failed browser requests to report. The Playwright CLI reported one skipped Cloud test and exited successfully; the skip is an environment block, not a passing E2E result.

## Playwright scripts and verification

Run the Cloud suite from the repository root after setting the five URL/config values from Hostless/Netlify Dev settings and the two Admin credentials in a protected shell or secret store:

```powershell
pnpm exec playwright test --config=frontend/e2e/cloud.playwright.config.ts
```

Results and sanitized diagnostics are written under the ignored `test-results/cloud-e2e/` output directory. The Cloud config has no `webServer`, global setup, or global teardown; it does not affect local E2E behavior.

Current workspace verification:

- Cloud URL/config guard and diagnostic-sanitizer tests: 8 passed.
- Playwright Cloud test discovery: 1 test found.
- Cloud CLI without URLs: 1 skipped with the missing-target block; exit code 0.
- Chromium: installed and available in this workspace.
- `pnpm lint`: passed.
- `pnpm typecheck`: passed for backend, shared frontend, Customer, and Admin.
- `pnpm test`: passed — 48 unit tests across backend (40), shared frontend (6), and Customer (2).
- Secret-pattern scan of the added Cloud E2E scripts and report: no JWT/private-key/database-URL patterns found.
- Existing changed-path policy tests: 18 passed; Playwright-only and docs-only changes select no Netlify or Hostless deploy target.
- App-level Cloud preflight, Admin authentication, and catalog lifecycle: not run.
- No direct Hostless API or Netlify Build Hook request was sent. The post-push GitHub Actions run could not be inspected because the GitHub CLI is unavailable in this workspace.

## Remaining manual inputs

1. Copy the Hostless Dev API base URL from the deployed `web-lot-chuot-api-dev` environment.
2. Open each Netlify site's **Open branch deploy** for `dev` and set the exact Customer and Admin URLs from those deployments. Do not use production domains or Deploy Preview URLs.
3. Copy the Customer Dev `NEXT_PUBLIC_API_BASE_URL` and Admin Dev `API_BASE_URL` values from their Netlify environment settings into `E2E_CLOUD_CUSTOMER_API_URL` and `E2E_CLOUD_ADMIN_API_URL`; both must match the Hostless Dev API.
4. Provide a dedicated Admin E2E account through protected environment variables or a secret store. Do not bootstrap or reset an account for this test.
5. Rerun the Playwright command above. Review the sanitized JSON attachment and update this report with actual status codes, deployment origins, Admin resource IDs/final states, and any cleanup action.

No CI/CD workflow, Dockerfile, production deployment, catalog business logic, schema, migration, or database data was changed by this task.
