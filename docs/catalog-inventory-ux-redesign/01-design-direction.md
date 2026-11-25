# Thiết kế Catalog & Inventory

## Hướng thiết kế

**Modern Commerce Workbench** dành cho chủ cửa hàng và nhân viên vận hành hằng ngày. Ưu tiên tìm đúng bản ghi, chỉnh sửa theo lô, hiểu rõ quan hệ phôi–biến thể và nhìn thấy trạng thái lưu. Giao diện dùng chrome trung tính, bảng ở màn hình rộng và bố cục thẻ có thứ bậc ở màn hình hẹp.

## Hệ thống thị giác

Tuân theo palette đã được xác nhận ở `AGENTS.md`: Bright White `#FFFFFF`, Ice White `#F5F8FF`, Deep Ink `#1B2130`, Vivid Cobalt `#2359DE`, Vibrant Coral `#FF6A4A` và Sunny Yellow `#FFE681`. Màu trạng thái lấy từ token hiện có khi có thể. Task attachment có đề cập Emerald Mint, nhưng màu này không được áp dụng vì xung đột với palette đã xác nhận ở root `AGENTS.md`.

Quy tắc áp dụng:

- Dùng cobalt cho hành động chính và trạng thái điều hướng đang chọn.
- Dùng nền trắng/ice white, đường viền mảnh, kiểu chữ và số liệu có thứ bậc rõ.
- Có focus-visible, hover và trạng thái nhấn cho các điều khiển thao tác.
- Giữ nội dung tiếng Việt; mã và SKU chỉ dùng kiểu chữ đơn cách khi có ích.
- Dùng bảng cho cấu hình nhiều bản ghi; chuyển sang hàng/card gọn trên màn hình nhỏ.

## Cấu trúc màn hình

- **Sản phẩm:** danh sách có tìm kiếm/trạng thái; form sản phẩm chia thành Thông tin, Biến thể và giá, Ảnh.
- **Loại sản phẩm:** danh sách riêng; editor toàn chiều rộng với một dòng cho mỗi thuộc tính và hai lựa chọn nghiệp vụ: dùng trong kho, khách được chọn.
- **Thuộc tính:** thư viện dạng bảng; form tạo/sửa riêng, cấu hình lựa chọn bằng input có nhãn thay vì JSON.
- **Danh mục:** cây phân cấp trong bảng; form ngắn để thêm/sửa.
- **Phôi và tồn kho:** lọc, tìm kiếm và phân trang; thẻ ở mobile; trang chi tiết hiển thị số lượng và lịch sử; biểu mẫu nhập kho/điều chỉnh vẫn giữ xác nhận và idempotency hiện có.
- **Chọn phôi:** picker có tìm kiếm, phân trang, chọn nhiều và một lần xác nhận; chọn vẫn được giữ khi đổi trang.

## Skills đã dùng

- **Hallmark 2.0.0:** đọc hướng dẫn app-screen và các quy tắc liên quan; sweep `sloplint --scope app` trên 13 file kết thúc với `0 FAIL, 0 REFLEX, 0 WARN`, `4 WAIVED` cho Reflex 7b. Ngoại lệ giữ `#FFFFFF` được ghi trong token stylesheet vì root `AGENTS.md` xác nhận Bright White; không tự đổi palette. Đã thử `--render`, nhưng môi trường thiếu `puppeteer-core`; browser screenshots được tạo riêng bằng Playwright.
- **Unslop:** đã đọc `SKILL.md` tại `C:\Users\LEGION\.codex\skills\unslop`; bản cài không khai báo version/commit, license CC BY 4.0. Áp dụng audit/copy/layout/tokens để giảm khối giải thích lặp lại, badge và panel trang trí. Không sao chép asset hoặc code của skill.
- **Taste Skill 2.5.1:** đã đọc hướng dẫn/reference phù hợp; dùng các quy tắc về nhịp khoảng cách, phân cấp typography, token, focus/active state và responsive.

Marketing-specific patterns như hero, CTA quảng bá, ảnh stock, WebGL/shader, choreography khi cuộn và animation trang trí được ghi là **NOT APPLICABLE** vì đây là màn hình quản trị thao tác, không phải trang marketing. Không import starter HTML/CSS hay thư viện asset của skill. Palette Emerald Mint trong task attachment cũng **NOT APPLICABLE** theo quy tắc ưu tiên đã nêu ở trên.
