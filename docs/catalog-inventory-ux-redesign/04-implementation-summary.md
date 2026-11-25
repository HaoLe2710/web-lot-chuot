# Tóm tắt triển khai

## Nhóm file

- **Backend catalog:** `backend/ecommerce/catalog/product-service.ts`, `rules.ts`, `taxonomy-service.ts`.
- **Backend tests:** `backend/test/catalog-rules.test.ts`, `product-metadata-ownership.test.ts`, `taxonomy-service.test.ts`.
- **Admin routes:** danh sách Product, Product Type, Metadata, Category và trang edit Product.
- **Admin components:** shell, Product editor, Inventory Picker, variant inventory selector, Inventory list/form/detail.
- **Shared frontend tokens:** tăng độ tương phản muted và thêm semantic danger text token sau Axe review; brand palette giữ nguyên.
- **Admin tests:** Product metadata ownership, SKU suggestion, Inventory Picker, Inventory list/detail and unsaved-change guards.
- **Evidence:** `docs/catalog-inventory-ux-redesign/01-design-direction.md` đến `04-implementation-summary.md` và thư mục `screenshots/`.

## Kết quả kiểm tra

Xem [03-business-and-functional-verification.md](03-business-and-functional-verification.md) để biết số test và giới hạn môi trường. Latest Admin run: 6 files / 24 tests, typecheck, lint và production build đều đạt. Backend run: 14 files / 83 tests, typecheck và lint đạt. Hallmark app sweep trên 13 file: 0 FAIL, 0 REFLEX, 0 WARN; bốn Reflex 7b được waiver cho màu Bright White đã xác nhận. Browser sweep tập trung sau lượt sửa cuối: 30 layout checks, 10 Axe checks, zero overflow/violations, unsaved-change guard hoạt động; screenshots được tạo trên production-local bằng dữ liệu mock cục bộ.

## Giới hạn và quyết định còn mở

- Không có migration; chưa chạy migration cloud và không ghi database Dev/Aiven.
- Upload thật, Inventory write path, transaction rollback với PostgreSQL thật và customer storefront flow còn cần kiểm tra ở môi trường chuyên dụng.
- Brand name/logo, print specifications, pricing/promotion, inventory reservation policy, Shopify synchronization và các quyết định TBD khác giữ nguyên như `AGENTS.md`.
- Dữ liệu fixture trong ảnh/test chỉ dùng cho QA; không hardcode vào production.
- Cả sáu kích thước viewport yêu cầu đều đã qua kiểm tra tràn ngang; bộ screenshots được lưu ở 1440×1000 và 390×844 thay vì chụp riêng ở mọi chiều cao viewport.

## Independent review

Review ban đầu tìm được năm điểm cần sửa: cảnh báo thay đổi chưa lưu; filter thông số/trạng thái ở Inventory Picker; thứ bậc stock actions trên mobile; gợi ý SKU; và copy lặp. Follow-up phát hiện browser Back bypass guard và nhãn “Đang bán” sai nghĩa cho Variant ACTIVE; đã thêm history guard và đổi nhãn thành “Hoạt động”. Reviewer cuối xác nhận các điểm đã sửa, không còn P1/P2 và không có finding P3 còn mở sau khi cập nhật tài liệu này. Reviewer không chạy lại browser harness; lượt Playwright cuối trong worktree độc lập đạt 30 layout checks, 10 Axe checks và cả hai nhánh Browser Back.

## Git và triển khai

Nhánh worktree: `refactor/catalog-inventory-admin-ux`. Chưa commit, push, merge hoặc deploy.
