# Product Catalog Implementation Report

**Ngày:** 2026-11-17

**Implementation:** PASS (local, PostgreSQL Dev, browser E2E)

**GitHub Actions:** PASS for implementation commit

**Cloud runtime:** NOT VERIFIED

**Production ready:** NO

## 1. Tổng quan

Đã triển khai catalog chạy qua PostgreSQL thật, REST API Fastify/TypeBox, Admin Next.js và Customer Next.js. Admin có thể quản lý Product Types, Metadata, Categories, Products và Variants; Customer chỉ đọc sản phẩm `ACTIVE`. Publish có checklist backend và giao dịch cập nhật trạng thái. Không thêm bảng hay migration.

## 2. Tổ chức source

- `backend/core/repositories/`: port và Drizzle adapter cho catalog, identity, transaction và truy vấn theo schema hiện có.
- `backend/ecommerce/catalog/`: contracts, validation, taxonomy và product services, publish policy, routes.
- `backend/identity/`: đăng nhập Admin, JWT, refresh-token rotation, RBAC và permission seed idempotent.
- `backend/src/`: composition root, cấu hình Fastify, database-role guard và lifecycle.
- `backend/scripts/`: xuất OpenAPI, bootstrap Admin có kiểm soát, fixture E2E có cleanup chính xác.
- `frontend/admin/src/`: BFF same-origin, login, shell và các màn catalog.
- `frontend/customer/src/`: product listing, product detail, variant selector và trạng thái API lỗi.
- `frontend/global/src/`: OpenAPI-generated types/client, slugify và định dạng VND dùng chung.
- `frontend/e2e/`: Playwright config và catalog acceptance flow.
- `backend/Dockerfile`: bổ sung các module đã biên dịch `ecommerce` và `identity` vào runtime image.

## 3. PostgreSQL tables

Catalog dùng `product_types`, `product_metadata`, `products`, `product_variants`, `categories` và `product_categories`. Auth/RBAC dùng `users`, `user_credentials`, `refresh_tokens`, `roles`, `permissions`, `user_roles` và `role_permissions`. Public catalog chỉ đọc media đã `PUBLIC` và `READY` từ `product_media`/`media_assets`.

Không tạo bảng, migration, seed tự chạy hoặc thay đổi schema. Không ghi dữ liệu demo cố định vào Dev database.

## 4. API thực tế

**Admin Auth**

- `POST /api/v1/admin/auth/login`
- `POST /api/v1/admin/auth/refresh`
- `POST /api/v1/admin/auth/logout`
- `GET /api/v1/admin/auth/me`

**Admin Catalog**

- Product Types: `GET/POST /api/v1/admin/catalog/product-types`, `GET/PATCH /api/v1/admin/catalog/product-types/:id`
- Metadata: `GET/POST /api/v1/admin/catalog/metadata`, `GET/PATCH /api/v1/admin/catalog/metadata/:id`
- Categories: `GET/POST /api/v1/admin/catalog/categories`, `GET/PATCH /api/v1/admin/catalog/categories/:id`
- Products: `GET/POST /api/v1/admin/catalog/products`, `GET/PATCH /api/v1/admin/catalog/products/:id`
- Assign categories: `PUT /api/v1/admin/catalog/products/:id/categories`
- Variants: `GET/POST /api/v1/admin/catalog/products/:id/variants`, `PATCH /api/v1/admin/catalog/products/:id/variants/:variantId`, `POST /api/v1/admin/catalog/products/:id/variants/:variantId/set-default`
- Lifecycle: `GET /api/v1/admin/catalog/products/:id/publish-checklist`, `POST .../:id/publish`, `POST .../:id/unpublish`, `POST .../:id/archive`

**Public Catalog**

- `GET /api/v1/products` — pagination, search, category, Product Type and allowlisted sort.
- `GET /api/v1/products/:slug`
- `GET /api/v1/categories`
- `GET /api/v1/product-types`

The category filter matches the selected category exactly; it does not include descendants. Errors use `application/problem+json`; OpenAPI is generated from route schemas at `backend/openapi.json`.

## 5. Authentication and authorization

- Passwords use Argon2id. Access JWTs use HS256, issuer/audience checks, a 15-minute lifetime and signature verification.
- Refresh tokens are opaque random values; only SHA-256 hashes are stored. Rotation is transactional, uses a row lock and revokes the token family on reuse.
- Login is rate-limited to 5 attempts per 15 minutes. Admin routes check `catalog:read`, `catalog:create`, `catalog:update`, `catalog:publish`, `catalog:archive` or `catalog:metadata:manage` on the backend.
- The Admin BFF stores access/refresh tokens in HttpOnly cookies, marks production cookies Secure/SameSite=Lax, proxies only `/admin/*`, and enforces origin/fetch-metadata/referer checks on mutations. Browser JavaScript receives only the user summary.
- `pnpm --filter @pod/backend admin:bootstrap` requires environment-provided credentials and an explicit confirmation variable; production additionally requires a second opt-in. No password is embedded in source.
- Production API startup fails closed for catalog writes when the PostgreSQL role is superuser, has `CREATEDB`/`CREATEROLE`, or role inspection fails.

## 6. Business rules

- Product Type and metadata codes are normalized and validated. Metadata uses versioned JSONB contracts; required values, data types, allowed choices, text limits and numeric range/step are enforced at the service boundary.
- Category parent changes are locked transactionally and reject cycles or inactive parents. A category with active children or product assignments cannot be hidden.
- Product create/update, variants and category assignments use a unit-of-work transaction. SKU and option-combination uniqueness are enforced; `variantKey` is SHA-256 of the canonicalized option values, generated only by the backend.
- A product can publish only with an active Product Type, valid metadata/options, active variants and exactly one active default variant. Failed publish returns 422 with violations. Active product changes that break publish rules are rejected.
- Price remains a decimal string, is non-negative, VND-only and whole đồng. The API does not calculate prices from dimensions and does not update inventory.
- `printConfig` accepts only version 1 and optional internal notes. No DPI, bleed, safe-area or other unconfirmed print specification is accepted.
- Public APIs filter out drafts, archived products and inactive variants, and do not expose internal print notes or private media.

## 7. Admin screens

- `/login`, `/`, `/products`, `/products/new`, `/products/[id]/edit`
- `/product-types`, `/metadata`, `/categories`

Forms use the real BFF/API, dynamic metadata definitions, category tree/primary assignment, option and variant editors, VND validation, publish checklist, accessible confirmation dialogs, loading/error/empty states and unsaved-change protection.

## 8. Customer screens

- `/` — product-first landing page using catalog data.
- `/products` — real API grid, search, category/Product Type filters, sorting, pagination and empty/error states.
- `/products/[slug]` — canonical metadata and structured product data, categories, metadata, active variants and selected-variant price/SKU.

No cart, checkout, stock promise, customizer or fake purchase action was added. Cloudinary credentials/public-media URL support are not configured in Dev, so the UI shows an explicit placeholder instead of inventing image URLs.

## 9. Kiểm thử

| Check | Result |
|---|---|
| `pnpm install --frozen-lockfile` | PASS |
| `pnpm api:types` | PASS |
| `pnpm lint` | PASS |
| `pnpm typecheck` | PASS |
| `pnpm test` | PASS — 43 tests across the workspace: Backend 35, Global 6, Customer 2 |
| `pnpm db:test` | PASS — 2 integration files, 4 tests, 114.72s |
| `pnpm test:e2e` | PASS — 1 Playwright flow against the local apps and Aiven Dev |
| `pnpm build` | PASS — Backend, Admin and Customer production builds |
| `git diff --cached --check` | PASS — no whitespace errors |

The browser flow creates the metadata definition, Product Type and Category through Admin UI; creates and publishes a product with two variants; verifies customer visibility and selected-variant pricing; switches variants; unpublishes and verifies removal. It also checks cross-site login rejection, axe WCAG 2.1 AA on Admin/editor and Customer detail, and page overflow at 390, 768 and 1440 CSS pixels.

Unit/security coverage includes metadata type and allowed-value checks, variant-key stability, VND negative/fraction rejection, no-default publish rejection, anonymous/permission-limited Admin access, write-disabled behavior, login throttle, refresh rotation/reuse, duplicate SKU/slug, transaction rollback and API-unavailable customer state.

## 10. Database integration and role status

The final `pnpm db:test` run used the existing Aiven PostgreSQL Development database with guarded unique fixtures and targeted cleanup. `pnpm db:check` also passed against PostgreSQL 18.7 with encrypted TLS and Aiven CA/hostname verification. The current Development role is not superuser but has `CREATE DATABASE=true` and `CREATE ROLE=true`; the production write guard therefore rejects using that role for Admin catalog mutations. No production database was modified.

## 11. CI, Docker and cloud

- GitHub Actions `CI` passed for implementation commit `17e0b2168fa5494512ddd30604737fac9a9f26ee`: [workflow run 44022696821](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/44022696821).
- Docker image build was **not tested**: the Docker CLI could not connect to the local Docker Desktop Linux engine (`dockerDesktopLinuxEngine` pipe was unavailable).
- Hostless, Netlify Customer and Netlify Admin runtime status were **not verified**. No connected Hostless/Netlify access or deployed endpoint was available in this workspace. No cloud deployment was triggered. Production environment values, CORS origins, runtime database role, Admin `API_BASE_URL`, Customer `NEXT_PUBLIC_API_BASE_URL` and deployed storefront behavior still need direct provider-side verification.
- `gitleaks` is not installed. A redacted high-confidence credential-pattern scan of staged implementation files found no matches; environment files and certificates remain ignored and no environment values were written to this report.

## 12. Blockers and limits

Cloud runtime verification and Docker image verification remain incomplete. Before enabling production catalog writes, provision and verify a least-privilege PostgreSQL runtime role and production JWT secret, then verify Hostless/Netlify environment configuration and deployed endpoints. Cloudinary media URLs are not available, so products without public media use the approved placeholder behavior. Cart, checkout, inventory reservation, upload and customizer remain out of scope.

## 13. Git status

- Implementation commit: `17e0b2168fa5494512ddd30604737fac9a9f26ee` (`feat: implement product catalog end to end`).
- Push: successful fast-forward to `origin/main`; no force push.
- This report is committed in a separate documentation follow-up after the implementation commit.
