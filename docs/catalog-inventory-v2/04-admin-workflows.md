# Catalog & Inventory V2 — Admin Workflows

## Luồng chuẩn

1. **Metadata** — Tạo thuộc tính một lần: tên, code kỹ thuật, kiểu, required/unit/range/precision/options và trạng thái. Select/multi-select được cấu hình bằng từng dòng option. Usage cho biết Product Type/Product/Inventory nào đang dùng; cảnh báo hiện khi thay definition có ảnh hưởng.
2. **Product Type** — Chọn metadata từ danh sách tìm kiếm. Với từng thuộc tính, chọn required và các vai trò Descriptive, Stock Identity, Customer Selectable. Form preview mô tả field sẽ xuất hiện khi tạo phôi; trường numeric identity yêu cầu unit + precision.
3. **Inventory / phôi** — Chọn Product Type, điền các controls phát sinh (number/select/multi-select/boolean/text) theo metadata. Hệ thống kiểm tra exact/similar identity trước khi tạo; hàng mới bắt đầu với on-hand 0. Hàng legacy mở ra với thông tin còn giữ, trạng thái cần review và UI map fields rõ ràng, không nhập JSON.
4. **Stock operations** — Receipt/adjustment tiếp tục hiện qua stock ledger. Master Item form không có trường sửa on-hand/reserved; adjustment cần lý do, receipt/adjustment giữ idempotency controls.
5. **Product** — Product Editor hướng dẫn theo bước: thông tin, Product Type/metadata mô tả, Categories, phôi/Variants, review/publish. V2 Product chọn một hoặc nhiều Inventory Items bằng search/pagination. SKU và giá nhập trên Variant; options lấy từ phôi. UI thông báo: “Các sản phẩm sử dụng chung phôi này sẽ chia sẻ cùng số lượng tồn kho.”
6. **Gallery & publish** — Sau khi draft được tạo, dùng luồng Product Media hiện có để thêm ảnh. Checklist publish cho biết cấu hình còn thiếu và trạng thái variant; không tuyên bố browser preview là production file.
7. **Customer selection** — Storefront hiển thị từng thuộc tính selectable dưới dạng tag/chip. Giá trị không có tổ hợp active tương thích sẽ disabled sau mỗi lần chọn. Chưa chọn đủ thì không chọn SKU; inactive/out-of-stock hiện trạng thái, không bán.

Navigation Admin được gom theo Catalog, Inventory, Content/Media và Settings. Category manager hiện có vẫn được dùng; Product Editor cung cấp category assignment theo tree.

## Validation, loading và recovery

- Metadata/Product Type prerequisites không có: empty state có hướng dẫn tạo trước.
- Catalog/API hoặc request thất bại: hiển thị lỗi có hành động retry; form không báo thành công.
- Exact identity trùng: Admin quay lại Item hiện có để dùng chung thay vì tạo stock silo mới. Similar candidate chỉ để review, không tự merge.
- Legacy mapping: giữ dữ liệu gốc bên cạnh giá trị đã map; mapping không xóa raw legacy. Nếu không đủ thông tin, để trạng thái Legacy/Needs review và không tạo Variant V2 từ cấu hình thiếu.
- Aggregate save stale/concurrent: backend trả conflict theo `expectedUpdatedAt`; UI cần reload/review rồi lưu lại, không giả thành công.
- Deactivate metadata/Product Type khi đang được dùng: backend trả conflict/validation; Admin cần giữ definition active hoặc thực hiện kế hoạch migration ngoài task.
- Inactive/default/out-of-stock: Product Editor hiển thị status; Customer không chọn inactive combination, quantity không lộ ra.

## Đánh giá usability và bằng chứng hiện có

Metadata, Product Type, Inventory và Product Editor dùng controls hướng nghiệp vụ; component tests kiểm tra các form, pagination, shared inventory message và selector. Browser smoke hiện chỉ xác nhận Admin login route và storefront catalog error state khi backend/API không chạy. Không có admin authentication/API kết nối nên chưa hoàn tất workflow trực tiếp trên browser, chưa xác nhận Gallery upload/publish/customer product detail runtime.

Screenshot local:

- [Admin login smoke](evidence/admin-login.png) — màn hình login, không phải catalog admin workflow.
- [Customer catalog API unavailable](evidence/customer-catalog-api-unavailable.png) — lỗi kết nối API được hiển thị tường minh, không phải catalog data.

Do đó UX full workflow chưa thể đánh dấu E2E PASS.
