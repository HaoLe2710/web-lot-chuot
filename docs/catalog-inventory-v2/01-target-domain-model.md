# Catalog & Inventory V2 — Target Domain Model

## Phạm vi nghiệp vụ

Inventory Item là **phôi vật lý chưa in**, đơn vị `piece`. Một piece có thể được nhiều Product Variant dùng chung. Artwork, tên bán hàng, giá và nội dung Product không làm thay đổi cấu hình phôi. Task này không thêm kho thành phẩm in sẵn, BOM, vị trí kho, luồng sản xuất, thanh toán, giao hàng hay Shopify sync.

Product là mẫu thiết kế được bán. Product sở hữu Product Type, nội dung, Categories, Gallery references, các Product Variant và trạng thái công bố; Product không sở hữu số lượng tồn. Variant giữ SKU, giá, lựa chọn hiển thị và một liên kết `inventory_item_id`. Số tồn khả dụng luôn lấy từ Inventory Item dùng chung.

## Ownership và nguồn dữ liệu chuẩn

| Dữ liệu | Nguồn sở hữu | Quy tắc |
|---|---|---|
| Attribute code, label, data type, validation, unit, options, active state | `product_metadata` | Không tạo thư viện thuộc tính riêng ở Inventory/Product. |
| Thuộc tính áp dụng, required, vai trò | `product_types.default_metadata` | Đọc được schema V1 cũ; cấu hình mới dùng schema V2. |
| Cấu hình của phôi và tồn | `inventory_items` + stock ledger | Cấu hình mới được backend kiểm tra theo Product Type. Số lượng chỉ đổi qua stock operations. |
| Tên, mô tả, artwork, categories, giá, SKU | Product / Product Variant / Media | Không định danh phôi. |
| Lựa chọn của khách | Product Variant option values được suy ra từ phôi | Product Type định nghĩa thuộc tính selectable; Product Editor không cho nhập tự do ở V2. |

Product Type V2 dùng ba vai trò: `descriptive`, `stock_identity`, `customer_selectable`. Một thuộc tính có thể có nhiều vai trò. `customer_selectable` phải lấy được từ cấu hình phôi; stock identity cần giá trị chuẩn hóa và validation rõ ràng. Metadata số dùng đơn vị chuẩn (không tự đổi đơn vị), `precision` từ 0 đến 12 và min/max/step tương thích với precision. Select values dùng value/label đã định nghĩa. Không phải mọi metadata đều tạo SKU.

## Tương thích schema và cấu trúc vật lý

- Product Type V1 (`schemaVersion: 1`, `fields: string[]`) vẫn đọc/ghi theo đường tương thích cũ. Quy tắc V2 chỉ áp dụng khi chuyển Product Type sang schema V2.
- Product Type V2 (`schemaVersion: 2`, `attributes[]`) tham chiếu code hiện có trong `product_metadata`; backend yêu cầu definition active khi cấu hình mới.
- Trước migration, Inventory Item dùng `item_type` và JSONB `specifications`. Sau migration, các cột cũ vẫn giữ nguyên; ba cột mới là `product_type_id` (nullable FK), `legacy_specifications` (nullable JSONB) và `stock_identity_key` (nullable SHA-256 hex). Unique partial index ngăn trùng identity đã được chuẩn hóa trong cùng Product Type.
- Không backfill hoặc đoán ánh xạ dữ liệu cũ. Hàng cũ giữ Product Type null và được API/UI đánh dấu Legacy để review. Dữ liệu JSON cũ được bảo toàn; đổi trường mô tả không xóa legacy values.
- Inventory Item V2 được tạo với tồn ban đầu bằng 0. Receipt, adjustment, reservation, release và consume tiếp tục qua ledger hiện có.

## Stock identity

Backend lấy các metadata có vai trò `stock_identity`, áp dụng type validation, chuẩn hóa string theo NFKC + trim, chuẩn hóa number theo precision cấu hình, sort theo metadata code, gắn Product Type ID và SHA-256 version 1. Unit là một phần của canonical identity; không có chuyển đổi đơn vị tự động. Key dùng để phát hiện cấu hình đã được xác nhận là cùng một blank trong Product Type.

Exact match bị từ chối ở create/update. Similar match chỉ là gợi ý review. Hệ thống không merge Inventory Items, không cộng tồn, không chuyển Variant mappings theo JSON trùng nhau. Đổi Product Type hoặc stock identity bị chặn khi có tồn, movement, reservation hoặc Variant link; thay đổi cấu hình Metadata/Product Type có compatibility checks.

## Invariants

1. Product/Variant không sở hữu on-hand hay reserved count.
2. Một đơn vị đơn hàng tiêu thụ một piece của Inventory Item được liên kết.
3. Nhiều Variant/Product có thể cùng trỏ đến một Inventory Item và chia sẻ cùng nguồn tồn.
4. V2 Variant option values được suy ra từ phôi và phải khớp cấu hình hiện tại khi lưu/publish; không có write path V2 cho mismatch.
5. Product aggregate save kiểm tra `expectedUpdatedAt`, khóa các Inventory Item được dùng theo thứ tự ID ổn định, và lưu Product + Variant trong một transaction. Retry trùng nội dung được xử lý idempotently; cập nhật cạnh tranh nhận conflict.
6. Stock Item master API không sửa quantity; ledger remains append-only, có idempotency và concurrency controls hiện có.
7. Browser/customer variant selector không hiển thị quantity chính xác và không bán inactive/out-of-stock variant.

## Đường biên còn giữ nguyên

Gallery tiếp tục dùng luồng Product Media hiện hữu. Product artwork không phải production print file. Các quyết định print geometry, profile, DPI/bleed, Checkout, Payment, Shipping, production renderer, Shopify và đồng bộ tồn kho vẫn ngoài phạm vi/TBD.
