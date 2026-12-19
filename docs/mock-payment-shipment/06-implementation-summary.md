# Mock Payment and Shipment implementation summary

## Source implementation

Phase 4 adds a Dev-only Mock Payment provider and Mock Shipment provider, checkout support for `MOCK_PAYMENT`, payment event processing and history, shipment creation and tracking, route-level access controls, additive schema migration `0004`, Admin permission definitions, generated OpenAPI contracts, tests, and project handoff documents.

Mock flags default to false. Enabling either flag requires an explicit `DEPLOYMENT_ENVIRONMENT=dev`, including on a Render process with `NODE_ENV=production`. Payment events do not change order or inventory state. Shipment creation and pickup remain behind the existing production and consumed-reservation gates.

## Verification status

- `pnpm --filter @pod/backend lint` passed.
- `pnpm exec eslint frontend/global/src/api/schema.d.ts` passed.
- `pnpm api:types` passed and generated `backend/openapi.json` plus `frontend/global/src/api/schema.d.ts` from the TypeBox routes.
- `git diff --check` passed. Line-ending conversion warnings were reported for generated/edited files.
- Local application, build, unit tests, integration tests, browser tests, typecheck, Docker, database, and cloud mutation tests were not run under the task's execution constraints. Test cases were added for GitHub Actions.
- [GitHub Actions run #56](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50453811897) passed for the Phase 4 source SHA `2e1f974306b9c83d95cfa986995c930010ba4107`. CI lint, typechecks, unit tests, deployment-policy checks, builds, and Cloudflare Worker dry-runs passed. It verified the Render deployment at that source and both Worker deployments.
- Run #56's Render deployment was `dep-dcj25t8n74is73adfm7g`. Admin Worker deployment/version `1e07d419-f33e-4fa7-b8df-f10703625f86` / `9bc90dee-fd77-4a2f-883e-8a09d4d5bdc7` and Customer Worker deployment/version `f4f00504-5d78-45f6-8507-b3ff3279e000` / `82686e74-ea93-4274-9ee0-c1688c7a23b3` were verified at that SHA. The shared generated contract path caused both Worker deployment jobs to run. CI reported no updated asset files to upload, and no Admin or Customer UI source was changed.
- A subsequent docs commit's [run #57](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50455289025) passed quality but Render deployment `dep-dcj2dg6k1f9s739s7fn0` ended with `update_failed`. Read-only GETs to `/api/v1/health` and `/api/v1/health/ready` returned HTTP 200 afterward. The later [run #58](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50457858904) passed quality and verified Render readiness at deployment `dep-dcj2qjuc6qcc73a53c1g`, source SHA `8e65402077cc5bfdebdf70576a0f0d5e7f0bae2c`. Run #58 was documentation-only and skipped Admin/Customer deployment jobs, so the Worker versions remain those verified by run #56.
- [Run #59](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50458873776) passed quality and Render readiness at deployment `dep-dcj305ec6qcc73a5jq20`, repository SHA `39b7b782128bc748bdd71bb2d792d1d6c05371c0`. It was documentation-only, with Backend application source unchanged from Phase 4 SHA `2e1f974306b9c83d95cfa986995c930010ba4107`. Admin and Customer deployment jobs were skipped, so their latest verified versions remain those from run #56.
- [Run #61](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50467552046) passed quality and Render readiness at deployment `dep-dcj4cqrl550s73blnodg`, repository SHA `d5bba2db9ca9d06425ea12a10cda9eb677f6275f`. [Run #62](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50468110058) also passed quality and Render readiness at deployment `dep-dcj4g3eq1p3s73f8cc60`, repository SHA `7d49de8dcfb2797edc2acf33da7d38f8be2352c2`. Both were documentation-only, left Backend application source unchanged from Phase 4 SHA `2e1f974306b9c83d95cfa986995c930010ba4107`, and skipped Admin/Customer deployment jobs.
- Phase 4B read-only cloud preflight on 2026-12-19 confirmed the expected Supabase Dev target, PostgreSQL 17.12, strict client TLS, and the restricted `pod_runtime` role. The Phase 4 tables/columns are absent, the Admin role has 17 permissions, and both Phase 4 permission codes are absent. The Drizzle ledger could not be read with this runtime role (`SQLSTATE 42501`). No migration, grants, seed, Render setting change, or business endpoint call was made because the controlled `postgres` operator connection is unavailable. See [the current project status](../PROJECT_STATUS.md) and [the cloud test plan](05-cloud-test-plan.md) for observed results and the blocker.
- The migration was generated and reviewed. The Phase 4 schema effects are absent in the read-only Supabase check. The exact Drizzle ledger row could not be verified with `pod_runtime`.
- Permission definitions were added to source but no cloud permission seed was run. Grants for `pod_runtime` on the new tables are unverified. Cloud mock flag values were not checked.
- CI smoke is HTTP-level deployment evidence. No Mock Payment or Shipment business endpoint was exercised. Runtime acceptance remains `PENDING_CLOUD_VERIFICATION`.

## Remaining decisions and limitations

- Shipping/tax values and formulas remain explicit Dev configuration decisions.
- Payment retry, timeout, refunds, behavior after Mock Payment success, and reservation release after payment failure/expiry remain undefined. Existing order cancellation policy is unchanged and refuses cancellation after a successful payment.
- The existing Admin confirmation command is COD-only, so a successful Mock Payment order remains `PENDING`. No confirmation policy or command for Mock Payment was added.
- Shipment redelivery, cancellation, returns, and the production workflow remain undefined or unimplemented.
- The new table grants for `pod_runtime` must be verified after migration and before enabling flags.
- Admin and Customer UI integration belongs to a later frontend task. No UI source is changed here.
