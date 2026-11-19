# Catalog & Inventory V2 — Test Results

Ngày chạy: 2026-11-20. Branch `dev`; implementation commit `23f54771359b67894ff6f6c1407c503d1c722964` đã push. Migration `0002` đã được áp dụng lên Aiven Dev sau phê duyệt.

## Local checks

| Gate | Kết quả | Ghi chú |
|---|---|---|
| `pnpm --filter @pod/backend exec drizzle-kit check` | **PASS** | Snapshot/journal và migration order parse hợp lệ; không kết nối DB. |
| `pnpm --filter @pod/backend openapi:export` | **PASS** | Fastify routes dựng được schema sau khi legacy JSON response dùng `Type.Unknown()` (JSONB đọc nguyên trạng). |
| `pnpm --filter @pod/global exec openapi-typescript ../../backend/openapi.json -o src/api/schema.d.ts` | **PASS** | Generated frontend contract từ OpenAPI local. |
| `pnpm typecheck` | **PASS** | Backend, global, Admin, Customer. |
| `pnpm lint` | **PASS** | ESLint trên `backend frontend`. |
| `pnpm test` | **PASS** | Backend 12 files / 77 tests; global 2 / 6; Customer 4 / 9; Admin 4 / 18. Tổng 22 files / 110 tests. Các lượt đầu phát hiện test fixtures thiếu numeric precision và trùng option combo; đã sửa fixture trước lượt cuối. |
| `pnpm build` | **PASS** | Backend TypeScript build + Admin và Customer production Next builds. |
| `git diff --check` | **PASS** | Không phát hiện whitespace errors. Git in cảnh báo CRLF normalization cho một số file. |
| Secret scan | **PARTIAL** | `gitleaks` không cài trong môi trường. Không chạy scanner đầy đủ; file env không được đưa vào output/tài liệu. |

## Runtime/browser smoke

Đã chạy Next.js 16.4.6 + Turbopack local cho Admin và Customer; Next MCP compile diagnostics sau sửa import là không có issue; runtime errors không ghi nhận. `agent-browser` axe nhanh trên Admin login và Customer `/products` trả 0 violations/0 incomplete ở hai màn hình đó. Đây không phải accessibility audit toàn bộ app. Customer `/products` báo API không kết nối như mong đợi do backend không chạy; Admin catalog routes không thể xác thực nếu không có API. Screenshots nằm trong `evidence/`.

Admin catalog workflow, Product/Variant runtime với data thật, Customer tag selector runtime, Media upload, publish và full Admin-to-storefront flow **NOT RUN / NOT VERIFIED**.

### Dev Admin smoke sau deploy

GitHub Actions run [`44593578675`](https://github.com/HaoLe2710/web-lot-chuot/actions/runs/44593578675) trên đúng commit `23f5477` **SUCCESS**: quality pass; Backend Dev deploy + Hostless readiness pass; Customer/Admin Dev Build Hook jobs pass. Hook jobs chỉ xác nhận Netlify nhận yêu cầu build, không chờ build hoàn tất.

Đã mở và reload trực tiếp Admin branch deploy [`/inventory/new`](https://dev--web-lot-chuot-admin-dev.netlify.app/inventory/new). Sau reload, trang render form mới với navigation nhóm theo công việc, chọn Product Type thay cho ô Loại vật tư tự nhập, các phần “Thông tin phôi / Cấu hình phôi / Kiểm tra cấu hình trùng”, không còn textarea JSON. Các request đọc Product Type/Metadata hoàn tất và hiển thị một Product Type cũ `Lót chuột · cần nâng cấp V2`. Vì type này vẫn V1, chưa có trường metadata động để nhập cho type đó; cần nâng cấp cấu hình Product Type trước khi dùng làm schema phôi V2.

Đây chỉ là browser smoke trên Admin Dev: không tạo/cập nhật dữ liệu, không test Customer, receipt, Product/Variant save hoặc publish. Ảnh user gửi ban đầu còn hiển thị giao diện cũ; reload cùng Dev URL đã tải giao diện mới.

## PostgreSQL integration

`pnpm db:test` bị chạy nhầm **hai lần** khi env còn trỏ đến DB trong `backend/.env`; đó là sai sót vì integration fixtures ghi dữ liệu. Lần thứ hai: `database.integration.ts` 2 pass / 1 fail; test cũ kỳ vọng 45 FK / 42 checks nhưng target trả 47 / 44, `checks_valid=false`, `foreign_keys_valid=false`; catalog integration dừng ở guard `POD_DB_TEST_TARGET` thiếu. Test có cleanup/residual check và không báo lỗi cleanup, nhưng cloud state **không được xác minh độc lập**. Sau đó không có cloud DB call cho tới khi người dùng phê duyệt migration `0002`; migration đã apply thành công riêng, với preflight ledger `1,2` và postflight ledger `1,2,3`. Không có backfill hay migration khác.

Sau đó đã tạo PostgreSQL 18.7 TLS container tạm, apply migrations `0000`–`0002` và chạy integration suite **trước khi người dùng yêu cầu không dùng localhost**. Lượt đầu phát hiện:

- Schema sau ba migrations có 48 FK / 44 checks; bốn Media constraints từ `0001` là `NOT VALID`. Test được sửa để assert counts và chỉ chấp nhận đúng bốn constraint legacy này là unvalidated.
- Public Catalog contract giữ inactive variant nhưng ẩn SKU (`sku: null`); integration assertion được sửa để kiểm tra `INACTIVE` + `UNAVAILABLE`.
- Thêm kiểm thử PostgreSQL cho unique stock identity index và cập nhật migration ledger count.

Lượt suite local kế tiếp: Catalog integration pass và ba database tests pass; `afterAll` cleanup fail vì xóa Product Type trước Inventory Item khi FK mới có `ON DELETE RESTRICT`. Đã sửa thứ tự cleanup (Inventory trước Product Type), nhưng theo chỉ đạo người dùng **không chạy lại localhost test**. PostgreSQL integration sau patch cleanup **NOT VERIFIED / không được đánh dấu PASS**. Container, dữ liệu DB tạm và TLS key/certificate đã xóa; Docker Desktop đã trả về stopped.

## E2E / CI / deployment

Playwright Cloud E2E toàn luồng **NOT RUN**: không dùng localhost theo chỉ đạo. Workflow `.github/workflows/ci.yml` deploy Backend Dev sau CI + readiness và không chạy `db:migrate`; migration đã được áp dụng trước push. Run `44593578675` thành công và Admin route mới đã được xác minh bằng browser Dev smoke. E2E Customer/Admin lifecycle, dữ liệu catalog mới, media, receipt và publish vẫn **NOT VERIFIED**.

## Điều cần xác nhận tiếp theo

Để chạy full Cloud E2E cần API URL, Customer Dev URL, xác nhận API base URL của Customer/Admin và tài khoản Admin chuyên dụng trong protected environment. GitHub workflow hiện tại không tự migrate và Netlify hook job không tự xác nhận build hoàn tất.
