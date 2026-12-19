# Hostless Backend Dev CI/CD Report

> Historical deployment record. Hostless is retained for rollback and is not the current Dev Backend deployment target. Current Render and Cloudflare state is in the [final readiness report](infrastructure-migration/08-final-readiness-report.md). This file documents prior Hostless behavior only.

## Workflow behavior

`.github/workflows/ci.yml` now runs the existing frozen install, lint, typecheck, unit tests, deployment-policy tests, and build before deployment decisions. `deploy-backend-dev` is limited to successful `dev` push runs with backend-related changes. Pull requests, `main`, and other branches cannot deploy the Hostless app.

The changed-path policy compares the complete push range (`before..after`) and selects Hostless for:

- `backend/**`, including the Dockerfile, API, identity, worker, database code and backend configuration.
- Root files used by the shared backend Docker build: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, Node version pins, `.dockerignore`, and pnpm hooks.
- The Hostless workflow and its deployment policy/client, so changes to the release process are exercised against the exact commit.

An unavailable diff selects Hostless as a safe fallback. Frontend-only, Netlify-only and docs-only changes do not select it.

Before sending a deployment request, the job compares `GITHUB_SHA` with `origin/dev` and refuses stale commits. It sends `POST https://api.hostless.cloud/v1/apps/web-lot-chuot-api-dev/deployments` with `{ "commit": "<GITHUB_SHA>" }`, then polls the documented deployment detail endpoint until success, failure or a 30-minute timeout. The Authorization header contains only `HOSTLESS_API_TOKEN`; logs include neither the token nor response bodies. The app deploy job exports deployment ID, commit, terminal status and readiness for downstream jobs.

Both Netlify jobs now depend on the Hostless job. When backend and frontend paths change together, Frontend Build Hooks are eligible only after Hostless deployment and readiness succeed. When no backend deployment is selected, the existing Netlify path policy remains in effect. The existing quality gates and Netlify policies are unchanged.

The Hostless key was present in GitHub Actions Secrets. The successful create and status calls verified that the key can deploy and read deployment status for the configured app. Hostless API keys require `deployments:write` for deployment creation and `deployments:read` for status polling. API endpoint, request body and scopes follow the current [Hostless deployment guide](https://docs.hostless.cloud/app/deployments) and [API scope reference](https://docs.hostless.cloud/developers).

## Verified GitHub Actions and Hostless deployment

| Item | Result |
|---|---|
| GitHub Actions run | [44120713877](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/44120713877) — completed successfully |
| Branch | `dev` |
| Deployed commit | `bb7d61add37ef20e3a3894174a47572dfe8d90a1` |
| Quality job | PASS |
| `deploy-backend-dev` | PASS |
| Hostless app | `web-lot-chuot-api-dev` |
| Hostless deployment ID | `6afc7a7ea8786ca7d6d2148c` |
| Hostless terminal status | `DEPLOYMENT_SUCCESSFUL` |
| Readiness | PASS — Hostless reported successful deployment after its configured health check; the API was polled to that terminal status |
| Customer/Admin Netlify jobs | Both skipped; this commit changed no Frontend paths |

Hostless documents that an app deployment builds the selected revision, starts it, checks health, and routes traffic only to a healthy release ([app lifecycle](https://docs.hostless.cloud/app/overview), [health checks](https://docs.hostless.cloud/app/healthcheck)). The GitHub job log recorded the deployment ID and exact commit, then recorded Hostless health-check readiness only after the final status poll. This result is stronger than accepting the POST response alone.

## Local validation

- `actionlint` on `.github/workflows/ci.yml`: passed.
- `pnpm install --frozen-lockfile`: passed.
- `pnpm lint`: passed.
- `pnpm typecheck`: passed.
- `pnpm test`: 48 passed on the standalone rerun. The first combined local run hit the existing startup test's 5-second timeout; the immediate standalone rerun passed all backend, global and customer tests.
- `pnpm build`: passed for backend, Customer and Admin.
- Workflow policy and API helper tests: 29 passed, including exact SHA, stale-path ranges, failure/timeout handling, readiness gating and secret-safe errors.
- Gitleaks staged scan: zero findings.
- No migrations, live database writes, schema changes, or Hostless settings changes were made.

## Operational notes

- GitHub Actions Secret: `HOSTLESS_API_TOKEN`; its value is never printed.
- Hostless deployment serialization uses a dedicated concurrency group with stale-commit validation before each API request.
- No Netlify Build Hook was called by this run; the Customer and Admin deploy jobs were skipped.
- The Hostless dashboard settings were not edited. This integration relies on the user-provided `dev` deploy branch, disabled push auto-deploy and `backend/Dockerfile` configuration.
