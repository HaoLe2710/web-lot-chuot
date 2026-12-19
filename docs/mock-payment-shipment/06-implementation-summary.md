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
- [GitHub Actions run #56](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50453811897) passed for source SHA `2e1f974306b9c83d95cfa986995c930010ba4107`. CI lint, typechecks, unit tests, deployment-policy checks, builds, and Cloudflare Worker dry-runs passed. Render readiness, Customer/Render smoke, and both Worker deployment verifications passed.
- Render deployment `dep-dcj25t8n74is73adfm7g` serves the same SHA. Admin Worker deployment/version `1e07d419-f33e-4fa7-b8df-f10703625f86` / `9bc90dee-fd77-4a2f-883e-8a09d4d5bdc7` and Customer Worker deployment/version `f4f00504-5d78-45f6-8507-b3ff3279e000` / `82686e74-ea93-4274-9ee0-c1688c7a23b3` were verified at that SHA. The shared generated contract path caused both Worker deployment jobs to run. CI reported no updated asset files to upload, and no Admin or Customer UI source was changed.
- A later documentation-status commit triggered [run #57](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/50455289025). Quality passed, while Render deployment `dep-dcj2dg6k1f9s739s7fn0` ended with `update_failed`; Admin and Customer jobs were skipped. Direct read-only GETs to `/api/v1/health` and `/api/v1/health/ready` returned HTTP 200 afterward. Run #56 remains the last successful Render deployment verification. The exact active Render SHA after the failed attempt was not independently checked.
- The migration was generated and reviewed but has not been applied to Supabase.
- Permission definitions were added to source but no cloud permission seed was run. Grants for `pod_runtime` on the new tables are unverified. Cloud mock flag values were not checked.
- CI smoke is HTTP-level deployment evidence. No Mock Payment or Shipment business endpoint was exercised. Runtime acceptance remains `PENDING_CLOUD_VERIFICATION`.

## Remaining decisions and limitations

- Shipping/tax values and formulas remain explicit Dev configuration decisions.
- Payment retry, timeout, refunds, behavior after Mock Payment success, and reservation release after payment failure/expiry remain undefined. Existing order cancellation policy is unchanged and refuses cancellation after a successful payment.
- The existing Admin confirmation command is COD-only, so a successful Mock Payment order remains `PENDING`. No confirmation policy or command for Mock Payment was added.
- Shipment redelivery, cancellation, returns, and the production workflow remain undefined or unimplemented.
- The new table grants for `pod_runtime` must be verified after migration and before enabling flags.
- Admin and Customer UI integration belongs to a later frontend task. No UI source is changed here.
