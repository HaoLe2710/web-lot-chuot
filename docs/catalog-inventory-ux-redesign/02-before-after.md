# So sánh trước và sau

## Quan sát bản trước

Ảnh baseline được chụp từ commit gốc của nhánh redesign, bằng cùng dữ liệu giả lập cục bộ với ảnh sau. Các điểm nhìn thấy trong browser:

- Product Type dùng danh sách và editor dài đặt cạnh nhau; một thuộc tính cần nhiều lựa chọn vai trò, có khối ví dụ và phần xem trước lặp thông tin.
- Form Product chia thành sáu bước riêng, khiến việc nhập thông tin, chọn phôi, SKU/giá và ảnh bị tách thành nhiều lượt.
- Thư viện thuộc tính trình bày thành các card lớn, trong khi form thêm thuộc tính chiếm một cột riêng.
- Bảng tồn kho hiển thị nhiều hàng cùng lúc và dùng nhãn đơn vị kỹ thuật `piece`; bộ lọc chiếm một panel lớn.
- Bố cục màn hình rộng dùng khoảng trống lớn giữa danh sách và editor; các màn hình hẹp cần cách trình bày riêng.

## Thay đổi theo màn hình

| Màn hình | Trước | Sau |
|---|---|---|
| Sản phẩm | Danh sách và luồng chỉnh sửa nhiều bước | Danh sách gọn; editor có ba tab và một lần lưu aggregate |
| Biến thể/giá | Thao tác ở bước riêng, thông số phôi nhập lại trong Product | SKU, giá, trạng thái và liên kết phôi cùng workspace; bulk price/status và gợi ý SKU cập nhật draft trước một lần lưu |
| Chọn phôi | Không có picker nhiều lựa chọn với một lần xác nhận | Tìm kiếm, lọc thông số/trạng thái, chọn nhiều và giữ lựa chọn khi đổi trang; phôi inactive/legacy bị khóa |
| Loại sản phẩm | Editor hẹp, nhiều role cards/giải thích và xem trước | Trang editor riêng, bảng thuộc tính với hai checkbox nghiệp vụ |
| Thuộc tính | Các card lớn và form song song | Bảng dữ liệu và form riêng; lựa chọn được nhập bằng điều khiển có nhãn |
| Danh mục | Form và danh sách cùng màn hình | Bảng phân cấp và form gọn riêng; quan hệ cha–con được giữ |
| Phôi và tồn kho | Bảng rộng, panel lọc lớn, hiển thị `piece` | Lọc/tìm kiếm/phân trang; card trên mobile; đơn vị được hiển thị là “cái” |
| Chi tiết phôi | Chi tiết và lịch sử khó quét nhanh | Tồn thực tế/đã giữ/khả dụng, thuộc tính và movement history có thứ bậc rõ; nhập/điều chỉnh tồn là hành động đầu tiên trên mobile |

## Ảnh browser

PNG được tạo bằng Playwright 1.65.1/Chromium, ở 1440×1000 (desktop) và 390×844 (mobile). Dữ liệu là mock cục bộ; không có thao tác lưu, nhập kho hay điều chỉnh tồn được gửi. Các ảnh baseline lấy từ commit gốc trong worktree tạm; ảnh sau lấy từ nhánh redesign.

### Desktop

| Màn hình | Trước | Sau |
|---|---|---|
| Danh sách sản phẩm | [product-list.png](screenshots/before/desktop/product-list.png) | [product-list.png](screenshots/after/desktop/product-list.png) |
| Editor sản phẩm | [product-editor.png](screenshots/before/desktop/product-editor.png) | [product-editor.png](screenshots/after/desktop/product-editor.png) |
| Tạo sản phẩm | [product-create.png](screenshots/before/desktop/product-create.png) | [product-create.png](screenshots/after/desktop/product-create.png) |
| Biến thể và giá | [product-variants.png](screenshots/before/desktop/product-variants.png) | [product-variants.png](screenshots/after/desktop/product-variants.png) |
| Ảnh sản phẩm | [product-media.png](screenshots/before/desktop/product-media.png) | [product-media.png](screenshots/after/desktop/product-media.png) |
| Chọn phôi | [inventory-step.png](screenshots/before/desktop/inventory-step.png) | [inventory-picker.png](screenshots/after/desktop/inventory-picker.png) |
| Danh sách loại sản phẩm | [product-type-list.png](screenshots/before/desktop/product-type-list.png) | [product-type-list.png](screenshots/after/desktop/product-type-list.png) |
| Cấu hình loại sản phẩm | [product-type-editor.png](screenshots/before/desktop/product-type-editor.png) | [product-type-editor.png](screenshots/after/desktop/product-type-editor.png) |
| Danh mục | [category-list.png](screenshots/before/desktop/category-list.png) | [category-list.png](screenshots/after/desktop/category-list.png) |
| Form danh mục | [category-editor.png](screenshots/before/desktop/category-editor.png) | [category-editor.png](screenshots/after/desktop/category-editor.png) |
| Thư viện thuộc tính | [attribute-list.png](screenshots/before/desktop/attribute-list.png) | [attribute-list.png](screenshots/after/desktop/attribute-list.png) |
| Form thuộc tính | [attribute-list.png](screenshots/before/desktop/attribute-list.png) | [attribute-editor.png](screenshots/after/desktop/attribute-editor.png) |
| Danh sách tồn kho | [inventory-list.png](screenshots/before/desktop/inventory-list.png) | [inventory-list.png](screenshots/after/desktop/inventory-list.png) |
| Tạo phôi | [inventory-create.png](screenshots/before/desktop/inventory-create.png) | [inventory-create.png](screenshots/after/desktop/inventory-create.png) |
| Chi tiết phôi | [inventory-detail.png](screenshots/before/desktop/inventory-detail.png) | [inventory-detail.png](screenshots/after/desktop/inventory-detail.png) |

Ảnh trước `inventory-step.png` ghi lại bước chọn phôi của wizard cũ; nó không phải một multi-select picker tương đương. Picker mới là chức năng mới nên không có ảnh cùng trạng thái ở baseline.

### Mobile

| Màn hình | Trước | Sau |
|---|---|---|
| Danh sách sản phẩm | [product-list.png](screenshots/before/mobile/product-list.png) | [product-list.png](screenshots/after/mobile/product-list.png) |
| Editor sản phẩm | [product-editor.png](screenshots/before/mobile/product-editor.png) | [product-editor.png](screenshots/after/mobile/product-editor.png) |
| Biến thể và giá | Không có cùng trạng thái | [product-variants.png](screenshots/after/mobile/product-variants.png) |
| Chọn phôi | Chưa có picker nhiều lựa chọn | [inventory-picker.png](screenshots/after/mobile/inventory-picker.png) |
| Danh sách/cấu hình loại | [product-type-list.png](screenshots/before/mobile/product-type-list.png), [product-type-editor.png](screenshots/before/mobile/product-type-editor.png) | [product-type-list.png](screenshots/after/mobile/product-type-list.png), [product-type-editor.png](screenshots/after/mobile/product-type-editor.png) |
| Tồn kho/chi tiết | [inventory-list.png](screenshots/before/mobile/inventory-list.png), [inventory-detail.png](screenshots/before/mobile/inventory-detail.png) | [inventory-list.png](screenshots/after/mobile/inventory-list.png), [inventory-detail.png](screenshots/after/mobile/inventory-detail.png) |

## Thao tác và controls

- Luồng Product chuyển từ sáu bước sang ba tab; thay đổi vẫn được lưu một lần ở aggregate.
- Cảnh báo rời Product Editor khi còn thay đổi chưa lưu; hủy cảnh báo giữ người dùng trong editor.
- Picker lọc theo thuộc tính và trạng thái; chọn nhiều phôi trong cùng lượt và giữ trạng thái lựa chọn qua các trang.
- Bulk price, trạng thái và SKU gợi ý áp dụng vào draft state trước khi lưu; không gửi mutation rời rạc. ACTIVE của Variant hiển thị là “Hoạt động”, không nhầm với Product đang được bán.
- Action bar không che nội dung khi cuộn ở màn hình hẹp.
- Browser Back khi còn thay đổi chưa lưu có cùng confirmation như các đường rời editor khác.
- Loại bỏ role cards và khối “Ví dụ để hình dung”/“Xem trước kết quả” trong Product Type.
- Loại bỏ việc nhập lại thông số vật lý ở Product; thông số đọc từ phôi được liên kết.
- Chỉ giữ mã nội bộ ở nơi cần cho phân biệt bản ghi; không đưa API/schema/database terminology vào luồng nghiệp vụ thường.

Ảnh baseline dùng mock để thể hiện cấu trúc giao diện, không xác nhận trạng thái Dev hoặc dữ liệu thật. Một số component bên dưới không có dữ liệu ảnh thật trong mock nên screenshots không đại diện cho upload Cloudinary.
