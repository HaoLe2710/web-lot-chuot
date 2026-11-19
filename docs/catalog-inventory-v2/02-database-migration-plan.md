# Catalog & Inventory V2 — Database Migration Plan

## Migration được tạo

`backend/core/database/migrations/0002_catalog_inventory_v2.sql` là migration PostgreSQL additive. Nó thêm vào `inventory_items`:

- `product_type_id varchar(32)` nullable và FK `ON DELETE RESTRICT` đến `product_types.id`.
- `legacy_specifications jsonb` nullable.
- `stock_identity_key char(64)` nullable.
- Partial unique index trên `(product_type_id, stock_identity_key)` khi `stock_identity_key IS NOT NULL`.
- Index `(product_type_id, status)` cho filter Admin.

Drizzle snapshot/journal đã cập nhật. `drizzle-kit check` offline đã báo `Everything's fine`. Sau phê duyệt riêng của người dùng, chỉ migration `0002_catalog_inventory_v2.sql` đã được áp dụng thành công lên Aiven Dev.

## Legacy mapping và tương thích

Không backfill `product_type_id`, `legacy_specifications` hay identity key bằng suy đoán. Các bản ghi cũ giữ `item_type`, `specifications` và mọi khóa/value ban đầu. Khi API serialize hàng chưa mapping, nó hiện Product Type null, giữ specifications và expose dữ liệu legacy để Admin review. V2 Inventory mới yêu cầu Product Type schema V2 với Stock Identity đã khai báo.

Không có bước tự động gộp hàng, cộng tồn, sửa ledger, hoặc chuyển `product_variants.inventory_item_id`. Similar configurations chỉ xuất hiện như gợi ý review. Các hàng V1 tiếp tục đọc qua API; V1 Product Type chưa chuyển sang schema V2 không bị tự động sửa.

## Thứ tự và kiểm tra Dev

Read-only preflight xác nhận PostgreSQL 18.7 và ledger chỉ có migrations `1,2`; sau phê duyệt `0002` được chạy bằng `pnpm db:migrate`, kết quả thành công. Read-only postflight xác nhận ledger `1,2,3`. Không chạy migration nào khác, không backfill, không gộp hàng, không thay đổi tồn kho hoặc Product/Variant mappings trong bước này. CI không tự chạy migration; đây là lý do migration được áp dụng trước khi push code.

Trạng thái hiện tại: migration syntax/snapshot check **PASS**; migrations `0000`–`0002` đã được áp dụng thành công lên PostgreSQL 18.7 container tạm trên máy local, sau đó container và TLS files đã được xóa. Integration suite local phát hiện assertion baseline cũ và thứ tự cleanup chưa tương thích FK mới; đã sửa code/test nhưng theo chỉ đạo mới không chạy lại qua localhost. PostgreSQL integration sau thay đổi cuối **NOT VERIFIED**.

Tôi đã chạy nhầm `pnpm db:test` hai lần khi env còn trỏ đến DB cấu hình trong `backend/.env`. Lần thứ hai báo 47 FK / 44 checks so với test cũ kỳ vọng 45 / 42. Cleanup không báo lỗi, nhưng cloud state **không được kiểm tra độc lập**. Sau incident đó không có cloud DB call nào cho đến khi người dùng phê duyệt riêng migration `0002`; lần apply chỉ chạy migration được phê duyệt, sau đó chỉ đọc ledger để xác nhận `1,2,3`.

## Rollback / forward recovery

Migration không có down migration tự động. Migration đã được áp dụng, nhưng chưa có xác nhận tạo dữ liệu V2 hoặc backfill. Không rollback tự động. Nếu rollback được cân nhắc, trước tiên xác minh bằng truy vấn chỉ đọc rằng không có `product_type_id`, legacy mapping hoặc identity key đang dùng; nếu có dữ liệu V2 thì không drop cột vì sẽ làm mất dữ liệu. Không rollback các cột cũ, stock ledger, Product/Variant mapping hay dữ liệu lịch sử.

SQL reverse tham khảo chỉ dùng khi xác nhận không có dữ liệu V2:

```sql
DROP INDEX IF EXISTS public.inventory_items_stock_identity_uq;
DROP INDEX IF EXISTS public.inventory_items_product_type_status_idx;
ALTER TABLE public.inventory_items
  DROP CONSTRAINT IF EXISTS inventory_items_product_type_id_product_types_id_fk;
ALTER TABLE public.inventory_items
  DROP COLUMN IF EXISTS stock_identity_key,
  DROP COLUMN IF EXISTS legacy_specifications,
  DROP COLUMN IF EXISTS product_type_id;
```

## Compatibility rollout order

1. Đã hoàn tất: preflight, phê duyệt riêng, apply `0002` duy nhất và read-only ledger postflight.
2. Đang chờ push/deploy backend hỗ trợ V1/V2 và cột mới.
3. CI deploy Admin/Customer sau Backend readiness.
4. Thực hiện mapping Legacy theo từng batch được review; không tự gộp kho.
5. Sau đó mới cân nhắc policy deprecate V1; policy này chưa được chọn.

Commit `23f54771359b67894ff6f6c1407c503d1c722964` đã được push lên `dev`. GitHub Actions run `44593578675` thành công; Hostless xác nhận đúng commit và readiness. Netlify Admin Dev đã được tải lại trực tiếp và render form V2. Build Hook job báo đã nhận yêu cầu build; CI không chờ kết quả deploy Netlify, vì vậy xác nhận Admin route trực tiếp là bằng chứng runtime hiện có. Customer runtime chưa kiểm tra.
