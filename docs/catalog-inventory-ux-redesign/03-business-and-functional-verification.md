# Kiểm chứng nghiệp vụ và chức năng

## Quyền sở hữu dữ liệu

| Thực thể | Trách nhiệm giữ nguyên |
|---|---|
| Product Metadata | Định nghĩa thuộc tính và lựa chọn hợp lệ |
| Product Type | Chọn thông số phôi và tập lựa chọn khách có thể dùng |
| Inventory Item | Giá trị thông số vật lý và số lượng tồn |
| Product | Nội dung, mẫu thiết kế, danh mục, ảnh và metadata mô tả thực sự thuộc thiết kế |
| Product Variant | SKU, giá, trạng thái và liên kết Inventory Item |

Một Inventory Item có thể được dùng bởi nhiều Product Variant. Tồn kho vẫn thuộc Inventory Item; MVP không tạo tồn cho thành phẩm đã in.

## Thay đổi domain

- `product-service` chỉ lưu/phát metadata thuộc Product; thuộc tính có vai trò `stock_identity` không còn là nguồn nhập độc lập trong Product.
- Metadata legacy không thuộc Product được giữ nguyên khi cập nhật thay vì bị xóa âm thầm.
- Save, publish và public serialization dùng cùng quy tắc ownership để không xuất thông số phôi như Product metadata.
- Kiểm tra tương thích metadata chạy theo ngữ cảnh thực sự sở hữu trường, tránh bắt Product đáp ứng required field chỉ áp dụng cho Inventory.
- Product Type tiếp tục kiểm tra cấu hình physical identity; khách được chọn là tập con phù hợp theo validation backend hiện có.
- Product aggregate save vẫn chạy trong transaction, kiểm tra `expectedUpdatedAt`, khóa mapping phôi liên quan và yêu cầu Inventory Item đang hoạt động cho Variant đang hoạt động.
- Variant key/customer option values tiếp tục được dẫn xuất hoặc kiểm tra từ thông số Inventory; shared Inventory vẫn là nguồn của số lượng tồn.
- Điều chỉnh token muted từ tỷ lệ pha Deep Ink 62% sang 65% để đạt AA trên Ice White; dùng token semantic danger có tương phản đủ cho chữ lỗi/thao tác xóa. Sáu màu thương hiệu chính không đổi.
- Không thay đổi inventory stock engine, transaction boundaries, movement/idempotency flow hoặc cấu trúc database.

## Regression checks đã chạy

- Backend Vitest: 14 test files, 83 tests passed; bao gồm catalog rules, taxonomy và Product metadata ownership.
- Admin Vitest: 6 test files, 24 tests passed; có SKU suggestion, Inventory Picker, Inventory list/detail và unsaved-change behavior.
- Backend và Admin TypeScript typecheck: passed.
- Backend và Admin lint: passed.
- Admin production build: passed.
- `git diff --check`: passed; Git chỉ báo nhắc chuyển LF sang CRLF cho `admin-shell.tsx` trên Windows.
- Browser: 60 tổ hợp route/viewport trong lượt audit tổng thể, sau đó 30 tổ hợp tập trung vào Product Editor, Biến thể và giá, Inventory Picker, Inventory Detail và Product Type qua 1920×1080, 1440×900, 1280×720, 1024×768, 768×1024 và 390×844; không có tràn ngang. Playwright/Chromium chụp ảnh trước/sau bằng mock cục bộ; không gửi thao tác ghi.
- axe-core/WCAG 2 A/AA và 2.1 AA: audit tổng thể 18 lượt trên 9 màn hình, cộng 10 lượt cho năm trạng thái vừa chỉnh ở desktop/mobile; không có violation.
- Unsaved guard: Hủy giữ người dùng ở editor; xác nhận từ header điều hướng tới danh sách; Browser Back qua App Router được kiểm tra cả hủy (giữ nguyên giá trị nháp) và xác nhận (quay về danh sách). Không có write request hoặc mock API GET chưa xử lý trong lượt browser cuối.
- Hallmark `sloplint --scope app` trên 13 file: `0 FAIL, 0 REFLEX, 0 WARN`, `4 WAIVED` cho Reflex 7b theo palette Bright White đã xác nhận trong root `AGENTS.md`. Đã thử render tier nhưng môi trường thiếu `puppeteer-core`; screenshots được tạo bằng Playwright.

## Phạm vi chưa được kiểm chứng

- Mock browser không chứng minh API thật, PostgreSQL, RBAC/CSRF, upload Cloudinary, stock movement, retry hoặc transaction rollback trên môi trường Dev. Không chạy migration hoặc ghi Dev/Aiven. Backend unit suite đã chạy; real PostgreSQL integration suite chưa chạy.
- Customer Variant Selector không được redesign; không chạy storefront E2E trong lượt này. Backend ownership và compatibility có regression tests, nhưng tổ hợp tag/SKU/availability chưa được xác nhận trên UI khách.
- Các kích thước 1920/1440/1280/1024/768/390 đều được kiểm tra tràn ngang; bộ screenshots lưu tại 1440×1000 và 390×844. Keyboard manual review đầy đủ chưa chạy. Hallmark render tier bị chặn vì môi trường thiếu Puppeteer.
- Giá trị dùng trong screenshots là dữ liệu giả lập; không đại diện số liệu thương mại thật.

Không có migration mới. Không drop cột, remap dữ liệu, merge Product Type hoặc thay đổi semantics descendant của Category.
