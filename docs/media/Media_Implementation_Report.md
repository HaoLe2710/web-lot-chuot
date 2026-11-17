# Product Media Management Implementation Report

**Repository:** `HaoLe2710/web-lot-chuot`
**Branch:** `dev`
**Date:** 2026-11-18

## Status

The Product Media source implementation and local quality gates pass. Cloudinary upload and deployed UI behavior remain **BLOCKED** until Cloudinary credentials are configured in the Hostless Development runtime and a real upload is verified. No Cloudinary credentials were available in the local process or `backend/.env` during implementation.

## Architecture and lifecycle

- The existing Core `StoragePort` contract is implemented by the Cloudinary adapter under `backend/core/infrastructure/storage/`; the Catalog module depends on the port rather than the Cloudinary SDK.
- Uploads go directly from the authenticated Admin browser to Cloudinary. The API signs a fixed `image/upload` request with a generated, environment-namespaced public ID, allowed image formats, `overwrite=false`, and a timestamp. The API secret remains server-side.
- On completion, the backend looks up the asset through Cloudinary's authenticated Admin API and checks the exact public ID, image resource type, public upload type, allowed MIME type, actual size, dimensions, and creation time. It does not trust a URL, public ID, MIME type, or size supplied at completion by the browser.
- `media_assets` records the upload intent as `UPLOADING`. Only after provider verification, one PostgreSQL transaction changes the asset to `READY` and inserts the `product_media` association. Pending assets are counted against the per-product limit, but are not attached to Product or Variant galleries.
- Repeated completion is idempotent. An upload that reached Cloudinary but failed during the database transaction stays `UPLOADING`, so a retry can verify the existing provider object and commit again.
- Detach/reorder/primary changes only affect `product_media`. They never delete the Cloudinary object. No permanent-delete API was added because `media_assets` can be referenced by artwork, orders, carts, blog content, and other existing foreign keys.
- No Worker, scheduled cleanup job, table, column, index, migration, Aiven query, or Aiven write was added or run.

### Existing data structures reused

- `media_assets`: provider/storage key, kind, visibility, status, MIME, byte size, image dimensions, owner, and timestamps.
- `product_media`: Product/Variant association, order, and primary flag. Existing unique indexes continue to enforce one primary image per Product gallery and per Variant gallery.
- `products.base_artwork_media_id` and `product_variants.artwork_media_id` remain reserved for production artwork. Gallery operations do not set or change either field.

## API

Admin routes require the existing Identity service and `catalog:read` or `catalog:update` permissions. Write routes retain the production least-privileged-role guard. Upload-intent creation is rate limited to 20 requests/minute. Admin media responses use `Cache-Control: private, no-store`.

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/v1/admin/catalog/products/{id}/media` | List existing attachments and active `UPLOADING` intents for the Product |
| POST | `/api/v1/admin/catalog/products/{id}/media/upload-intents` | Create a constrained signed upload intent |
| POST | `/api/v1/admin/catalog/products/{id}/media/upload-intents/{mediaId}/complete` | Verify Cloudinary metadata and finalize atomically |
| POST | `/api/v1/admin/catalog/products/{id}/media/upload-intents/{mediaId}/cancel` | Mark an active, owned intent failed; never deletes a provider object |
| PUT | `/api/v1/admin/catalog/products/{id}/media/gallery` | Set gallery membership/order and first-image primary for a Product or its Variant |

Public Product list/detail responses now include only `READY`, `PUBLIC`, Cloudinary images, with fixed display and thumbnail URLs. Product cards prefer the Product primary image and then the active default Variant primary image. Product detail uses the selected Variant gallery when present and falls back to the Product gallery otherwise.

OpenAPI was exported from the registered Fastify routes and `frontend/global` API declarations were regenerated.

## UI changes

- Admin Product Editor embeds a gallery manager for persisted Products; a new Product prompts the Admin to save a draft first. It supports multi-file selection, previews, per-file progress/retry, base and Variant galleries, reusing a Product image for a Variant, primary/reorder controls, detach confirmation, pending-intent cancellation, and lightbox viewing.
- Customer `/products` uses a thumbnail rendition and stable card ratio with a placeholder. `/products/[slug]` has a responsive gallery, thumbnail selection, lightbox/keyboard controls, Variant-specific imagery/fallback, delivery-error fallback, and Open Graph/Twitter image metadata when a public image exists.
- Product gallery images remain separate from print-ready artwork.

## Configuration and manual setup

Configure these values in the Hostless Development application's environment; do not place real values in Git:

```text
CLOUDINARY_CLOUD_NAME
CLOUDINARY_API_KEY
CLOUDINARY_API_SECRET
PRODUCT_MEDIA_NAMESPACE=dev
PRODUCT_MEDIA_MAX_PER_PRODUCT=20
```

All three Cloudinary credentials must be set together. If Cloudinary is configured without `PRODUCT_MEDIA_NAMESPACE`, startup fails with a safe allowlisted diagnostic. Use a distinct namespace for each environment; do not reuse `dev` in Production. The new defaults and variable names are documented in `backend/.env.example`.

The Hostless runtime role must already have least-privilege CRUD access to the existing `media_assets` and `product_media` tables. This was not verified against Aiven and no database role or grant was changed. The Admin and Customer Next.js configurations allow the HTTPS `res.cloudinary.com` image host; no Cloudinary secret is needed on Netlify.

After setting Hostless variables, redeploy/restart the Development API, verify `/health/ready`, then perform a real Admin upload, finalize it, and confirm its public thumbnail/detail URLs on the Customer Dev deployment. Check the Netlify branch deployments separately; a successful frontend build alone does not prove Cloudinary delivery.

## Limits and recovery

- The application accepts JPG, PNG, and WebP, caps declared size before signing and verifies the actual provider size at finalization (10 MiB), limits dimensions to 12,000 px, and defaults to 20 images per Product. Because the file is sent directly to Cloudinary, the 10 MiB application check does **not** cap bytes received by Cloudinary before finalization. Apply account-level usage/upload limits and monitor Cloudinary usage to control ingress/quota exposure.
- The local intent/finalization window is 10 minutes. Cloudinary timestamp signatures can remain provider-valid for up to about one hour and cannot be revoked by this API; `overwrite=false`, a generated unique ID, namespace checks, and the local completion window reduce replay impact. An unused signed upload may still create an orphan until the provider signature expires.
- There is no automatic orphan cleanup. Reconcile `UPLOADING` rows older than 10 minutes against Cloudinary resources under `pod-commerce/<namespace>/product-media/`; retry finalization where appropriate, have the intent owner mark abandoned intents failed through the Admin API, and separately remove provider objects only after verifying they are not referenced. Do not delete a Cloudinary object merely because one gallery association was detached.
- A detached asset remains in `media_assets` and Cloudinary for later reuse or manual reference review. No permanent deletion is exposed.
- Real Cloudinary upload, Aiven database-role access, Hostless runtime variables, Customer/Admin Netlify branch publication, and browser-based cloud E2E were not verified locally. Unit tests use a fake provider and do not consume Cloudinary quota.

Cloudinary references: [Node image and video upload](https://cloudinary.com/documentation/node_image_and_video_upload), [authentication signatures](https://cloudinary.com/documentation/authentication_signatures), and [Image Upload API reference](https://cloudinary.com/documentation/image_upload_api_reference).

## Verification

| Check | Result |
|---|---|
| `pnpm api:types` | PASS |
| `pnpm lint` | PASS |
| `pnpm typecheck` | PASS |
| `pnpm test` | PASS — backend 52, global 6, Admin 5, Customer 6 tests |
| `pnpm build` | PASS — backend, Admin, and Customer |
| Product Media tests | PASS — provider signature/transform, auth, validation, pending/READY lifecycle, retry/idempotency, gallery ordering, public filtering, and safe errors |
| Secret pattern scan | PASS — changed and untracked files scanned; values suppressed; synthetic test-only fixtures excluded |
| `git diff --check` | PASS |
| Live Cloudinary / cloud browser E2E | BLOCKED — Cloudinary credentials and deployed runtime verification unavailable |
| Database migration / Aiven writes | NOT RUN |

## Deployment record

The implementation is intended for `dev` only and did not modify the existing CI/CD policy or any Production configuration.

| Check | Result |
|---|---|
| GitHub Actions run | [Run 44158665707](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/44158665707) for commit `f65f4b2e1b4a84c003912926cfd796cc7a7d2817` on `dev` completed with **failure**. |
| Quality job | **PASS** — lint, typecheck, unit tests, deploy-policy/client tests, build, and target detection succeeded. |
| Hostless Dev deployment job | **FAIL** — `deploy-backend-dev` failed in “Deploy exact commit and wait for Hostless readiness”. The Hostless deployment ID, terminal status, and failure detail could not be retrieved from the available Actions log endpoint. This confirms the workflow did not establish a readiness pass; it does not establish whether Hostless accepted the request or what runtime error occurred. |
| Customer/Admin Netlify hooks | **SKIPPED** — both deploy jobs were gated on successful Hostless readiness for this combined backend/frontend change. No Build Hook POST or Netlify publication is claimed. |
| Production | **NOT TRIGGERED** — this was a push to `dev`; `main` was unchanged. |
| Cloudinary live upload | **BLOCKED / NOT VERIFIED** — no real upload was run against the deployed API. |

The implementation commit is on `origin/dev` and the local branch was clean after the push. To complete cloud acceptance, inspect the Hostless deployment for this exact commit, record its deployment ID/status/error, provide the required Hostless Cloudinary variables if absent, and verify `/health/ready` plus a real Admin upload/finalization and Customer image delivery. Only then can the media flow or the Netlify branch deployments be reported as successful. A successful CI job alone does not establish deployment readiness or Cloudinary behavior.
