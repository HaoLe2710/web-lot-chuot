# Netlify Dev CI/CD Report

> Historical deployment record. Netlify is retained for rollback and is not the current Dev Admin/Customer deployment target. Current Worker IDs, versions and smoke evidence are in the [final readiness report](infrastructure-migration/08-final-readiness-report.md). This file documents prior Netlify behavior only.

## Workflow

Commit `23363fd` on `dev` extends `.github/workflows/ci.yml`. Pushes to `main` and `dev`, pull requests, and manual dispatch run the existing frozen install, lint, typecheck, unit tests, and build gates. Manual dispatch offers Customer, Admin, or both.

The `quality` job computes site targets only after every gate passes. Deploy jobs also require a successful quality job, `refs/heads/dev`, and an eligible push or manual dispatch. Pull requests, `main`, and other branches cannot call either Dev hook.

## Changed paths

- `frontend/customer/**` selects Customer; `frontend/admin/**` selects Admin.
- `frontend/global/**`, shared frontend packages, root workspace manifests, `.npmrc`, and shared build config select both.
- Generated API client changes follow the package that contains the generated file; the shared generated client currently lives in `frontend/global` and selects both.
- `frontend/e2e/**` is test-only and does not affect either Next.js build, so it selects neither.
- Backend, Worker, database, docs, and workflow-only changes select neither.
- Push diff compares the event's `before` and `after` SHAs, covering all commits in a push. If the diff cannot be read, both sites are selected as a safe fallback.

Unit tests cover these path rules, CI/branch gating, manual selection, stale path ranges, and the unavailable-diff fallback.

## Hooks and deployment result

Only these GitHub Actions Secrets are read by the deploy jobs:

- `NETLIFY_CUSTOMER_DEV_HOOK`
- `NETLIFY_ADMIN_DEV_HOOK`

The POST helper fails if the selected secret is missing or empty, sends the stored URL unchanged, and does not log it. It reports success only for an accepted HTTP response. Per-site concurrency and a latest-`dev` SHA check prevent stale runs from requesting a deploy after `dev` advances.

GitHub Actions run [`44102605654`](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/44102605654) passed. Both `deploy-customer-dev` and `deploy-admin-dev` ran, passed the freshness check, and completed their Build Hook POST steps. This confirms hook acceptance; it does not prove that a Netlify build started or that a deployment completed successfully.

## Netlify settings and remaining verification

Added `frontend/customer/netlify.toml` and `frontend/admin/netlify.toml`, each containing only `[build] ignore = "exit 0"`; existing build and publish settings are not overridden. Netlify documents that exit code 0 skips ordinary Git-triggered builds while Build Hook-triggered builds bypass the ignore command. Its monorepo guidance uses the repository root as the base and each app directory as the package directory ([ignore builds](https://docs.netlify.com/build/configure-builds/ignore-builds/), [monorepos](https://docs.netlify.com/build/configure-builds/monorepos/)).

The user-provided Netlify settings are Base directory `/`, Customer package directory `frontend/customer`, Admin package directory `frontend/admin`, and Build Hook branch `dev`. No Netlify account/API connection was available to independently inspect those settings or verify the resulting branch deployments. The GitHub branch-protection API returned 404 for `dev`, so repository-side branch protection could not be confirmed; workflow deploy conditions remain enforced regardless.

Remaining manual check: in Netlify, confirm each site still has the stated base/package/branch settings, then verify both resulting deployments appear as `dev` branch deploys and no Production deploy was created.

## Local validation

- `actionlint`: passed.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build`: passed.
- Netlify workflow-policy and Build Hook client tests: 14 passed.
- Gitleaks 8.30.1 staged-change scan: zero findings.
