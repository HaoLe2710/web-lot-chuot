# Catalog & Inventory V2 — Implementation Summary

## Đã triển khai trong source

- Metadata definitions mở rộng validation numeric precision và option/unit constraints; Product Type cấu hình schema-versioned V1/V2, ba vai trò thuộc tính và compatibility guards.
- Canonical stock identity SHA-256 có version, Product Type ID, code/type/unit/value; chuẩn hóa chuỗi/numeric value. Duplicate exact bị chặn, near matches chỉ gợi ý review.
- Inventory Item V2 nối Product Type, bảo toàn specifications legacy, hiển thị configuration review status, dynamic form theo metadata và không cho sửa quantities trong master API.
- Variant V2 được derive option values từ Inventory Item đã chọn; aggregate Product save có optimistic concurrency, khóa Inventory links theo thứ tự ổn định, transaction, validation, shared Inventory links và trạng thái Variant.
- Customer selector dùng tag/chip dependency matching, hiển thị active/inactive/out-of-stock, không tự chọn sai SKU và không lộ số lượng kho.
- Admin Metadata/Product Type/Inventory/Product Editor được làm theo guided forms, pagination/search, shared-stock notice và grouped navigation. Generated OpenAPI + API type bindings cập nhật.

## Các nhóm file chính

- Backend: `backend/ecommerce/catalog/{contracts,rules,product-service,taxonomy-service,routes}.ts`, `backend/ecommerce/inventory/{contracts,inventory-service,routes}.ts`.
- Core persistence: `backend/core/database/schema/tables.ts`, `backend/core/repositories/{catalog-store,inventory-store,drizzle-catalog-store,drizzle-inventory-store}.ts`, `backend/core/shared/stock-identity-key.ts`.
- Admin: Metadata/Product Type pages, Product Editor, Inventory form/list/detail, variant inventory selector và navigation.
- Customer: Product detail/variant selector cùng `variant-selector-logic.ts`.
- Contract: `backend/openapi.json`, `frontend/global/src/api/schema.d.ts`, API type bindings.
- Tests: catalog rules, schema, inventory routes/service, product service, Admin inventory components và Customer variant selection.

## Migration

Tạo additive migration `backend/core/database/migrations/0002_catalog_inventory_v2.sql` + Drizzle snapshot/journal. Đã apply thành công trên PostgreSQL 18.7 container tạm và, sau phê duyệt riêng, trên Aiven Dev. Preflight ledger `1,2`; postflight `1,2,3`. Không backfill, gộp stock hay thay Variant mappings.

## Trạng thái acceptance

| Hạng mục | Trạng thái |
|---|---|
| Source implementation và Admin forms không yêu cầu raw JSON | **IMPLEMENTED**; unit/component tests pass. |
| Local typecheck/lint/unit tests/build/OpenAPI/migration syntax | **LOCAL TEST PASS**. |
| PostgreSQL migration/integration/concurrency | Migration trên disposable local PostgreSQL **PASS**; migration `0002` trên Aiven Dev **PASS** sau phê duyệt. Integration assertions nghiệp vụ đã pass nhưng hook cleanup fail ở thứ tự xóa. Thứ tự cleanup đã sửa nhưng theo chỉ đạo mới chưa chạy lại (**NOT VERIFIED**). |
| Admin/Customer full E2E, Accessibility full flow | **NOT RUN / NOT VERIFIED**. |
| CI, push, Dev deploy, Dev functional | **PARTIAL PASS**. Commit `23f5477` pushed; GitHub Actions `44593578675` success; Hostless readiness pass; Admin Dev route `/inventory/new` trực tiếp render UI V2 sau reload. Customer runtime và Netlify build status ngoài việc hook nhận yêu cầu chưa xác minh đầy đủ. |
| Full definition of done | **Chưa đạt xác nhận đầy đủ**: Product Type `Lót chuột` hiện vẫn V1; Customer/Admin-to-storefront E2E, receipt, Product/Variant save, media và publish trên Dev chưa chạy. |

## Giới hạn và bước tiếp theo trước Cart/Checkout

1. Không triển khai Checkout, Payment, Shipping, order lifecycle, finished-stock, BOM, production renderer hoặc Shopify sync.
2. Migration `0002` đã được phê duyệt và áp dụng lên Aiven Dev; workflow CI không tự migrate.
3. Đã push branch `dev`; Backend readiness pass và Admin Dev UI V2 đã được xác minh sau reload.
4. Chạy Playwright Admin/Customer toàn workflow trên Dev: metadata → Product Type → blank → receipt → Product/Variants → Gallery → publish → customer selection; kiểm tra fixture cleanup.
5. Trước khi chạy cloud fixtures, xác nhận cloud state sau integration-test incident bằng quy trình read-only; cloud E2E tạo records `E2E_DEV_*` và không có delete API để dọn chúng.

Sáu audit gốc trong `docs/reviews/` thuộc working tree đã có từ trước và được giữ nguyên, không chỉnh sửa hoặc stage.
