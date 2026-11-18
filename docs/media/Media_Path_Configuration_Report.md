# Centralized Media Path Configuration Report

## Status

- Source implementation and local quality gates: **PASS**.
- Cloudinary upload on Customer Dev: **BLOCKED**. No real Cloudinary upload or browser view was performed, and the additive Aiven migration has not been applied.
- Hostless Dev deployment and readiness: **PASS** for commit `4810ba07ce4849d25a640d95354fb4143ba1e4cb` (deployment `6afd64636a2363a7e2360ebf`).
- Netlify Dev Build Hook requests: **accepted** for both sites; Netlify build/publish success was not independently verified.
- Production: unchanged.

## Configuration and resolver

The versioned source of truth is `backend/config/media-paths.json`:

| Purpose | Folder template | Single image | Multiple images | Visibility |
|---|---|---|---|---|
| `designed` | `designed/products/{productId}` | `{mediaId}` | `{mediaId}_{sequence:2}` | public |
| `custom` | `custom/{MMDDYYYY}` | `{orderCode}` | `{orderCode}_{sequence:2}` | authenticated |
| `blog` | `blog/{postId}` | `{mediaId}` | `{mediaId}_{sequence:2}` | public |
| `web-content` | `web-content/{section}` | `{mediaId}` | `{mediaId}_{sequence:2}` | public |

Every path uses `pod-commerce/{namespace}`. The configuration fixes the timezone to `Asia/Ho_Chi_Minh` and `overwrite` to `false`. Custom folder dates are derived from the order creation timestamp in that timezone.

`MediaPathResolver` validates the exact purpose set and config keys, allowed placeholders, required identity placeholders, visibility, prefix, safe path segments, dates, and image numbering. Traversal, malformed templates, extra context keys, missing identity values, and unsupported purposes are rejected. Runtime startup loads and validates the JSON; the Docker build copies it to `dist/config/media-paths.json`.

## Product Media and Cloudinary

Only `designed` uploads are wired to the current Product Media flow. New upload intents persist `media_purpose`, `target_product_id`, `target_variant_id`, and `asset_folder`; Product and Variant identity no longer comes from the new physical `public_id`. Variant ownership is checked by the service before association. The upload client submits the signed fields returned by the API.

For Cloudinary Dynamic Folders, the upload signs `asset_folder`, `public_id`, `allowed_formats`, `overwrite`, `timestamp`, and `type`. `folder` is not sent. Finalization fetches provider metadata and compares the returned public ID, asset folder, access type, resource type, format, dimensions, byte size, and creation time to the stored upload intent. The no-overwrite setting makes a colliding public ID fail rather than replace an asset.

Cloudinary documents that Dynamic Folders use `asset_folder` for the Media Library location while `public_id` remains the delivery identifier, and that signed uploads must include all posted parameters in the signature. [Folder modes](https://cloudinary.com/documentation/folder_modes), [folder modes in integrations](https://cloudinary.com/documentation/folder_modes_in_integrations), and [authentication signatures](https://cloudinary.com/documentation/authentication_signatures).

Custom, Blog, and Web Content are configuration/resolver definitions only. Custom resolves to authenticated delivery and the Cloudinary adapter maps private visibility to Cloudinary `authenticated`; there is no Order, Blog, or CMS upload implementation in this change, and no customer upload URL was exposed by the Product Media API.

## Hostless environment

No new secret is required. Keep the existing Cloudinary variables (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`) and set `PRODUCT_MEDIA_NAMESPACE=dev` on the Hostless Dev app. The namespace is independent of `NODE_ENV=production`. The migration must be applied to the Dev database before Product Media routes can use the new columns. No migration was run against Aiven.

## Migration and backward compatibility

The generated migration is additive: nullable metadata/identity columns, foreign keys, and `NOT VALID` constraints on `media_assets`. It does not rename, copy, or delete rows and has not been applied. New folder templates affect new upload intents only. Existing ready media continues to resolve through its saved `storage_key` and Product Media relation; pending legacy intents are resolved through the retained legacy templates in the JSON. No Cloudinary assets were renamed or moved.

For future folder changes, update the purpose template for new uploads and retain the legacy templates for prior intents. Keep the common prefix, purpose visibility, and required identity placeholders intact; bump the JSON version and add explicit validation/tests if the configuration schema itself changes.

## Verification

| Check | Result |
|---|---|
| `pnpm lint` | PASS |
| `pnpm typecheck` | PASS |
| `pnpm test` | PASS — Backend 61, Global 6, Admin 5, Customer 6 |
| `pnpm build` | PASS |
| Clean Docker build (`--no-cache`) | PASS; Linux native dependency build succeeded |
| Runtime image config check | PASS; JSON present and valid with four purposes |
| Deployment-policy tests | PASS — 29/29 |
| Gitleaks changed-file scan | PASS — 0 findings in 27 changed files |
| Full workspace Gitleaks scan | 25 findings outside the changed-file set; values were redacted and not copied into this report |

Cloudinary real upload and Customer Dev image display are not reported as PASS. Hostless readiness passed, but media endpoints still require the pending database migration. The Netlify hook response is distinguished from a published deployment below.

## Deployment results

| Item | Result |
|---|---|
| Commit pushed to `dev` | `4810ba07ce4849d25a640d95354fb4143ba1e4cb` (`feat(media): centralize media path configuration`); no force push |
| GitHub Actions | [Run 44268662864](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/44268662864) — quality, Hostless, Customer hook, and Admin hook jobs all succeeded |
| Hostless | Deployment ID `6afd64636a2363a7e2360ebf`; status `DEPLOYMENT_SUCCESSFUL`; exact commit matched; readiness passed |
| Customer Netlify Dev hook | HTTP 200 accepted after CI and Hostless readiness; a Netlify build/published deployment was not confirmed |
| Admin Netlify Dev hook | HTTP 200 accepted after CI and Hostless readiness; a Netlify build/published deployment was not confirmed |
| Database migration | Generated but not applied to Aiven; apply to the Dev database before using the new Product Media columns |

No real Cloudinary upload or Customer Dev image view was performed. The Cloud Media acceptance state remains **BLOCKED** until the Dev database migration is applied and a real upload is verified through Customer Dev. Netlify build/deployment verification also remains pending because the workflow output confirms only the Build Hook POST and does not include a Netlify build or deployment ID/status.
