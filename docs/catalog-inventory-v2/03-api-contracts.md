# Catalog & Inventory V2 — API Contracts

Các route vẫn ở REST `/api/v1`, đăng ký trong Catalog/Inventory business modules và sử dụng TypeBox schemas để sinh OpenAPI. Success trả envelope `{ data }` hoặc `{ data, meta }`; lỗi dùng Problem Details hiện hữu. Contract đã export sang `backend/openapi.json`; typed client sinh bằng `openapi-typescript` sang `frontend/global/src/api/schema.d.ts`.

## Admin Catalog

| Method / path | Contract / behavior |
|---|---|
| `GET /api/v1/admin/catalog/metadata` | Trang danh sách definition và usage counts theo Product Type/Product/Inventory. |
| `POST /api/v1/admin/catalog/metadata` | Tạo code/label/type/config đã validate; config hỗ trợ required, unit, min/max/step, precision, text limits và options. |
| `GET`, `PATCH /api/v1/admin/catalog/metadata/:id` | Đọc/cập nhật metadata. Không cho deactivate hoặc đổi definition theo cách làm hỏng dữ liệu đang sử dụng. |
| `GET`, `POST /api/v1/admin/catalog/product-types` | List/create Product Type; create input dùng versioned `defaultMetadata`. |
| `GET`, `PATCH /api/v1/admin/catalog/product-types/:id` | Đọc/update Product Type; validate references, roles, existing Product/Inventory/Variant usage. |
| `GET`, `POST /api/v1/admin/catalog/products` | List/create Product; Product mới mặc định draft. |
| `GET`, `PATCH /api/v1/admin/catalog/products/:id` | Read/update thông tin Product theo schema hiện có. |
| `PUT /api/v1/admin/catalog/products/:id/aggregate` | Lưu Product + set Variants trong transaction, yêu cầu `expectedUpdatedAt`; V2 options derive từ inventory item. Concurrent stale save trả conflict. |
| `PUT /api/v1/admin/catalog/products/:id/categories` | Gán Categories riêng. |
| `GET /api/v1/admin/catalog/products/:id/publish-checklist`, `POST .../publish`, `POST .../unpublish`, `POST .../archive` | State transitions và checklist hiện có; publish kiểm tra default active variant, stock link/identity và cấu hình. |

Variant-level create/update/default routes tiếp tục tương thích; với Product Type V2, service áp dụng các kiểm tra phôi/options của V2. Client không được tự ghi `option_values` mâu thuẫn.

## Admin Inventory

| Method / path | Contract / behavior |
|---|---|
| `GET /api/v1/admin/inventory/items` | Pagination, search, status/Product Type/specification filters, sort. |
| `POST /api/v1/admin/inventory/identity-check` | Request `productTypeId` + typed `specifications` (+ optional exclude ID). Response SHA-256 identity key, exact matches và similar candidates có matching/differing attributes. Không ghi dữ liệu. |
| `POST /api/v1/admin/inventory/items` | Tạo Inventory Item cấu hình V2 từ Product Type + metadata values; tồn khởi tạo 0; duplicate identity/code conflict. Compatibility input V1 còn hỗ trợ. |
| `GET /api/v1/admin/inventory/items/:id` | Item + Product Variants liên kết để thể hiện shared inventory. |
| `PATCH /api/v1/admin/inventory/items/:id` | Sửa metadata/status; không nhận quantity. Thay identity có usage bị chặn; legacy mappings được chỉ định rõ. |
| `GET /api/v1/admin/inventory/items/:id/movements` | Đọc movement ledger có pagination. |
| `POST /api/v1/admin/inventory/items/:id/receipts` | Receipt hiện có, idempotency key bắt buộc. |
| `POST /api/v1/admin/inventory/items/:id/adjustments` | Adjustment hiện có, reason + idempotency key bắt buộc; reserved stock được bảo vệ. |

## Public storefront

`GET /api/v1/products`, `GET /api/v1/products/:slug`, `GET /api/v1/categories`, `GET /api/v1/product-types` giữ public discovery. Public Product chứa option config/values cùng variant status và availability (`AVAILABLE`, `OUT_OF_STOCK`, `UNAVAILABLE`); không trả on-hand/reserved counts. Chỉ active variant còn available mới có thể được chọn/mua.

## Validation và lỗi

TypeBox schema validation bắt đầu ở route boundary; domain service validate metadata, Product Type role/usage, inventory identity, option combinations, duplicate codes/SKUs và transition invariants. Thường gặp:

- `400`: request/schema không hợp lệ.
- `404`: entity không tồn tại.
- `409`: duplicate identity/SKU, state/usage conflict, optimistic concurrency conflict, invalid transition.
- `422`: business value không đáp ứng metadata/identity rules.

Response lỗi là RFC 9457 Problem Details, có code để UI hướng người dùng sửa. Không tạo response/mock API riêng trong frontend.

## Migration contract

V1 Product Type configs và Inventory rows chưa mapping vẫn đọc được. V2 field roles schema-versioned. API thay đổi được công bố qua generated OpenAPI/client. Migration `0002` đã áp dụng lên Aiven Dev; commit `23f5477` đã deploy lên Hostless sau readiness. Admin Dev đã tải được Product Type/Metadata và render form mới; Customer runtime chưa xác minh.
