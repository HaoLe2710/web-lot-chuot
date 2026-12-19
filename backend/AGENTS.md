# AGENTS.md — Backend Architecture & Engineering Standard | v1.1 (Root-synced)

> **Target path:** `backend/AGENTS.md`.
> **Project:** Print-on-Demand / E-commerce — website Việt Nam và các tích hợp liên quan.
> **Status:** Các mục đánh dấu **CONFIRMED** là quyết định đã được thống nhất; **CONDITIONAL** chỉ áp dụng khi tính năng cần; **TBD** không được tự quyết.
> **Scope:** Backend API, Core, business modules, database, queue/workers, auth, media, tests. Không thay thế `frontend/AGENTS.md`.
> **Read order:** Đọc root `AGENTS.md` v2.0 → file này → code/config thực tế trước khi thay đổi. Root đã đồng bộ các quyết định Backend; nếu tài liệu FE/prototype cũ còn ghi “Backend TBD” thì đó là metadata đã lỗi thời.

## 1. Purpose & non-negotiable principles

Hệ thống phục vụ **sản phẩm in sẵn và in theo thiết kế khách hàng** (ban đầu: tranh nhôm, túi in, mousepad/desk mat, ốp lưng). Product Type/Option/Variant/SKU/Print Template phải mở rộng dựa trên cấu hình; không hardcode theo bốn loại hàng. Có storefront Việt Nam tùy biến, admin, guest checkout và kênh Shopify quốc tế dự kiến; đồng bộ với Shopify chưa chốt contract.

1. **Simplicity first.** Giải pháp đơn giản nhất đáp ứng đúng nghiệp vụ, an toàn dữ liệu và dễ kiểm thử; không tự tạo Microservices, CQRS, Event Sourcing, Redis hay framework DI khi chưa có yêu cầu rõ.
2. **Correctness first.** Order, Payment, Inventory, giá tiền, quyền truy cập và file riêng tư phải đúng trước khi tối ưu throughput.
3. **Core-Centric Modular Monolith.** Core tập trung mô hình dữ liệu, CRUD/persistence cơ bản, hợp đồng và truy cập hạ tầng. Business rules ở module sở hữu nghiệp vụ.
4. **Provider-independent boundaries.** Module không truy cập trực tiếp database/ORM/Cloudinary/queue SDK; chỉ dùng public contract/service phù hợp. Tránh khóa hệ thống vào Aiven và Cloudinary.
5. **Honest status.** Không coi mock/test giả là API thật; không ghi “PASS” hoặc production-ready nếu chưa chạy xác minh.

## 2. Technology decisions — CONFIRMED

| Concern | Standard | Notes |
|---|---|---|
| Runtime | **Node.js** | Chọn phiên bản LTS tương thích tại thời điểm setup, pin bằng tooling của repo; số phiên bản chưa khóa |
| Language | **TypeScript Strict** | `strict: true`; không lạm dụng `any`, `@ts-ignore` |
| Package manager | **pnpm** | Commit `pnpm-lock.yaml`; dùng một package manager |
| HTTP framework | **Fastify** | Không thêm NestJS/Express song song |
| Validation | **TypeBox + JSON Schema** | Dùng cho HTTP request/response schemas |
| API | **REST + OpenAPI** | Tạo contract từ route schemas, dùng cho FE codegen |
| ORM & migrations | **Drizzle ORM + Drizzle Kit** | Migration được version hóa |
| PostgreSQL driver | **node-postgres (`pg`)** | Core quản lý connection pools và transactions |
| Database (Development) | **Supabase Free PostgreSQL 17.12** | Migrations `0000`–`0003`, Admin/RBAC seed and restricted `pod_runtime` were verified. Phase 4 migration `0004` is generated but unapplied. The prior Aiven instance was not changed or accessed. Supabase is a PostgreSQL host only. |
| Backend hosting (Development) | **Render Free Web Service** | Docker deployment `dep-dcj25t8n74is73adfm7g` is live in Singapore at `https://web-lot-chuot-api-dev.onrender.com`, source SHA `2e1f974306b9c83d95cfa986995c930010ba4107`. Run #56 verified deployment and health/readiness. Phase 4 migration and business acceptance remain pending. Auto-deploy is Off. |
| CI/CD (Development) | **GitHub Actions** | Run #56 passed quality checks, Render deployment/readiness, Admin and Customer deployment verification, and Customer/Render HTTP smoke. Quality gates, path selection, exact-SHA/stale-branch checks, per-target concurrency and provider-specific watermark namespaces are active. Feature-branch runs skip watermark persistence. |
| Database (future Production) | **PostgreSQL self-hosted trên VPS** | Chỉ là định hướng vận hành, không yêu cầu triển khai ngay |
| Architecture | **Core-Centric Modular Monolith** | Không Microservices ở hiện tại |
| Async jobs | **pg-boss** | Durable queue, bounded retry, backoff, idempotency, xử lý job lỗi |
| Media (current) | **Cloudinary** | Ảnh sản phẩm và ảnh khách custom; kiểm soát public/private |
| Media (future) | **NAS tự xây dựng** | Thông qua storage adapter; chưa chọn giao thức, topology hoặc CDN |
| Entity IDs | **NanoID 18 ký tự Base58 + prefix** | Sinh tại Core, dùng PK cho entity nghiệp vụ chính |
| Authentication | **JWT access + rotating refresh token** | Email/password; Google OAuth/OIDC cho customer; provider khác có thể bổ sung |
| Authorization | **Permission-based RBAC + object ownership** | Deny by default; không tin role do client gửi |
| Checkout | **Guest checkout** | Mua hàng không yêu cầu tài khoản |
| Logging / tests | **Pino; Vitest; Fastify `inject()`; PostgreSQL integration tests** | Theo gate ở mục 12 |
| DI | **Explicit constructor/factory injection** | Một Composition Root, chưa cần DI container |

**Không tự chốt:** payment gateway, shipping provider, inventory state machine, queue retry cụ thể cho từng job, caching provider, font/UI, thông số in/bleed/DPI thật, Shopify data ownership/synchronization, NAS deployment, backup/monitoring operation và Production hosting. Separate Admin and Customer Dev Workers are deployed through the approved GitHub Actions workflow. Customer commerce integration remains incomplete. See the readiness report for exact deployments, verification evidence and limitations.

## 3. Existing repository modules & ownership

Các thư mục Backend hiện có do người dùng cung cấp; **không tự xóa, đổi tên hoặc di chuyển chúng**:

```text
backend/
├── blog/
├── caching/
├── core/
├── ecommerce/
├── event-manager/
├── facility/
├── log-tracking/
└── media-storage/
```

| Module | Responsibility boundary |
|---|---|
| `core` | Entity/Drizzle schema, repository/CRUD primitives, transaction, shared contracts, integration adapters, kỹ thuật dùng chung |
| `ecommerce` | Catalog, pricing, cart, checkout, order, payment, inventory **business use cases** |
| `blog` | Nội dung/blog/CMS use cases; dùng Core persistence |
| `event-manager` | Đăng ký handler/worker, dispatch/orchestration, retry/failure policy; không chứa toàn bộ nghiệp vụ Order |
| `media-storage` | Upload/asset lifecycle, media permissions, transform/preflight workflow; dùng Core storage contracts |
| `caching` | Chính sách cache/invalidation khi có yêu cầu; không áp đặt Redis |
| `log-tracking` | Audit trail, application event observability theo nhu cầu; không ghi secret/PII thừa |
| `facility` | **TBD:** phải kiểm tra code hoặc hỏi về trách nhiệm thực tế; không tự coi là production module nếu chưa xác minh |

Nghiệp vụ Identity/Access cần có module/service sở hữu login, user registration, refresh, role assignment; **tên/thư mục cuối cùng TBD**. Không tự thêm module cấp cao hoặc di chuyển code nếu chưa được yêu cầu. Tạo `app/` hoặc bootstrap/composition root ở vị trí phù hợp sau khi khảo sát cấu trúc repo thật.

## 4. Five Core/Module architecture rules — CONFIRMED

1. **Core là shared foundation:** tập trung entities, schemas, repository contracts + implementations, CRUD cơ bản, transaction manager, queue/storage/cache/logging contracts và infrastructure adapters.
2. **Core không phụ thuộc business modules:** cấm `core` import `ecommerce`, `blog`, `facility`, `media-storage`... hoặc chứa quy trình nghiệp vụ đặc thù của các module này.
3. **Module chỉ dùng Core public APIs/contracts:** business services/controllers không import `drizzle-orm`, `pg`, Cloudinary SDK, `pg-boss`, internal Core implementation hoặc private SQL helpers trực tiếp. Composition Root được import implementations để wiring.
4. **Business rules thuộc module sở hữu:** checkout, pricing, order transitions, inventory reservation, print approval, quyền thay đổi dữ liệu... không đẩy vào generic Core CRUD.
5. **Không cho phép CRUD vượt quyền sở hữu:** module khác không tự cập nhật entity do module sở hữu. Gọi public business service/allowed read contract, hoặc một use case phối hợp có transaction rõ ràng.

Các quy tắc này là **ranh giới phụ thuộc trong cùng một process**, không bắt buộc tạo các npm packages riêng. Core có thể đặt repository và entity cùng một nơi nhưng **Drizzle row/schema ≠ public API DTO ≠ domain model**; tách mapping nếu ngữ nghĩa khác nhau.

### 4.1 Suggested internal organization (reference, not forced migration)

```text
backend/
  core/
    entities/                 # domain/entity definitions
    database/                 # Drizzle schemas, config, migrations
    repositories/             # contracts + Drizzle implementations
    transactions/             # Unit of Work / tx-scoped ports
    contracts/                # queue/storage/security/shared interfaces
    infrastructure/           # pg, pg-boss, Cloudinary, logging adapters
    shared/                   # errors, id, types, safe utilities
  ecommerce/                  # controllers, application services, policies
  blog/
  media-storage/
  event-manager/
  facility/
  caching/
  log-tracking/
```

Tên file/namespace căn cứ convention thực tế. Không sinh hàng chục lớp rỗng chỉ để giống sơ đồ.

## 5. Dependency Injection & lifecycle — CONFIRMED

- Dùng **constructor injection/factory injection**, không dùng service locator hoặc dependency globals trong business logic.
- **Composition Root** chịu trách nhiệm `createCore()` → `createBusinessServices(core.ports)` → `registerRoutes(fastify, services)` và đăng ký workers; tách HTTP entrypoint với worker entrypoint khi cần.
- Pool PostgreSQL, pg-boss client, storage adapter và logger là instance quản lý ở app lifecycle; **không tạo pool trong mỗi request**.
- Service thông thường stateless; request/user identity, correlation ID, permission context không lưu trên biến mutable dùng chung.
- Shutdown đóng HTTP intake, hoàn thành/nhường job đúng cách, đóng queue/pool; fail startup nếu config quan trọng không hợp lệ.
- Fastify plugin encapsulation dùng để nhóm routes/hooks, **không thay Core DI contracts bằng `request.db`**.
- Inject mocks/stubs cho unit test; chỉ integration test mới cần DB/provider thật.

## 6. Database, CRUD & identifier conventions — CONFIRMED

### 6.1 IDs

- Entity nghiệp vụ chính: `{prefix}_{18-char Base58 NanoID}` (ví dụ `prd_K7mQ9xP2vT4aB8sR`). Prefix do **Core quản lý bằng allowlist**, không để module nhận prefix tùy ý từ request.
- Core dùng CSPRNG, sinh ID **trước INSERT**; PK/unique constraint ở PostgreSQL bắt trùng, retry **chỉ với collision đúng constraint** và có giới hạn. Không catch mọi DB error rồi sinh lại ID.
- PostgreSQL: `VARCHAR(32)` làm mặc định cho ID và FK đồng kiểu; prefix dài hơn phải kiểm soát để không vượt giới hạn. ID không đổi sau khi tạo.
- Bảng join thuần túy có thể dùng composite PK; technical/event logs cực lớn có thể có ngoại lệ được ghi rõ.
- **ID ≠ SKU ≠ order number ≠ SEO slug ≠ auth token**. ID khó đoán không thay thế ownership/authorization.
- ID không dùng để tính số record hoặc suy luận tuần tự thời gian.

### 6.2 Persistence & transactions

- Drizzle schema, migrations, repo implementation và client/pool config quản lý tập trung tại Core. Không query raw table từ business module.
- Schema changes: `drizzle-kit generate` và kiểm tra/commit migration; áp dụng qua migration workflow. Không chạy `push` tùy tiện trên production DB.
- `createdAt`, `updatedAt` có ở entity phù hợp; soft delete **không phải mặc định**. `deletedAt`, auditing, immutable histories theo yêu cầu nghiệp vụ.
- Các thao tác read/filter/sort phải whitelist thuộc tính; dùng parameterized queries; index theo truy vấn đo được.
- Giá tiền dùng **minor units integer hoặc decimal chính xác theo currency**; không dùng JS floating-point cho tính tiền. Store `currency` rõ ràng; snapshot giá trên order items.
- PostgreSQL `JSONB` phù hợp với cấu hình Product Type/options/print template; các khóa, FK, giá, tồn kho và trường filter quan trọng cần mô hình quan hệ/lập chỉ mục thích hợp.
- Định nghĩa transaction boundary cho nhiều thay đổi liên quan: tạo đơn, giữ tồn, điều chỉnh stock, xác nhận payment. **Không mở transaction chờ gọi Cloudinary/payment/email**.
- Core cung cấp repository/UnitOfWork ở transaction scope; module điều phối use case. Không sử dụng một `GenericCRUDService` công khai cho phép tùy tiện sửa order status, paid flag hoặc inventory.
- PostgreSQL là chuẩn portable: tránh phụ thuộc Aiven-only APIs trong business code; kiểm tra version/extension tương thích Aiven và PostgreSQL VPS sau này.

## 7. HTTP API, validation & contracts — CONFIRMED

- Public HTTP prefix: **`/api/v1`**; REST resources dùng danh từ, phân biệt public/customer/admin routes theo nhu cầu. `admin` prefix **không** thay authorization.
- TypeBox schema là nguồn định nghĩa request/response cho Fastify; validate input tại HTTP boundary. Kiểm tra nghiệp vụ/permissions trong service, không gắn DB queries vào JSON Schema validation.
- OpenAPI sinh từ route schemas; `operationId` ổn định và duy nhất, tags, documented success/error responses, auth requirements và pagination khi phù hợp. Frontend sinh types qua `openapi-typescript`; **không tự đoán endpoint/DTO**.
- Response thành công: `{ "data": ... }`, kèm `"meta"` cho pagination/extra metadata khi cần; `204` không có body. Không bọc lỗi dưới HTTP 200.
- Error: **RFC 9457 Problem Details**, content type `application/problem+json`, gồm `type`, `title`, `status`, `detail` khi an toàn, `code` ổn định và `requestId`. Không expose SQL, stack trace hoặc secrets.
- Sử dụng đúng HTTP semantics: `200` read/update, `201` create, `202` accepted async, `204` no content; `400/401/403/404/409/422/429` theo nguyên nhân.
- List APIs hỗ trợ filter/sort/pagination với whitelist; giới hạn kích thước page và payload; stable ordering. Cursor pagination cho dữ liệu lớn nếu cần.
- Mutations nhạy cảm (tạo order, payment, fulfillment) cần idempotency; không chấp nhận số tiền/discount do client tự quyết. All timestamps ISO 8601 UTC on the wire (offset chuẩn), display theo locale ở frontend.
- Route schema, service, repository và docs phải đồng bộ; không tự cập nhật OpenAPI riêng bằng tay rồi để lệch runtime.

## 8. Authentication, Authorization & Guest Checkout — CONFIRMED

### 8.1 Authentication

- **Email/password + Google OAuth/OpenID Connect** cho Customer; provider khác chỉ tích hợp khi có yêu cầu cụ thể. Social login xác minh identity/provider subject, rồi cấp token **của hệ thống**; không dùng Google access token làm token truy cập Backend.
- **JWT Access Token ngắn hạn (mặc định 15 phút)** + **opaque Refresh Token xoay vòng (mặc định 30 ngày)**. Access token xác thực stateless; **không xây hệ quản lý server-side session truyền thống**.
- Refresh token sinh bằng CSPRNG, lưu **hash** trong PostgreSQL; rotate/consume atomically, thu hồi khi logout, xử lý token reuse an toàn. Không dùng NanoID Entity làm secret.
- Password hash **Argon2id**, không lưu plaintext; rate limiting/login throttling; email verification và password reset theo token một lần có hạn dùng.
- Web: ưu tiên refresh token trong `HttpOnly`, `Secure`, `SameSite` cookie; access token không lưu `localStorage` theo mặc định. Cookie-authenticated endpoints cần CSRF protection, CORS/credential config có allowlist khi khác origin.
- Không buộc Google login cho Admin/Staff. MFA cho quyền nhạy cảm/production là hạng mục cần đánh giá theo mức rủi ro, **chưa triển khai bắt buộc trong Dev**.
- Không tạo Redis, OAuth authorization server, SSO, session dashboard phức tạp chỉ để phục vụ baseline auth.

### 8.2 Authorization

- Permission-based RBAC: `resource:action`, role ↔ permissions, user ↔ roles; role names cụ thể có thể khai báo seed sau theo mô hình vận hành thực tế.
- **Deny by default**, kiểm tra role/permission ở application layer; **object-level ownership** với order, artwork, media, address, customer data. Không tin `userId` do client gửi để xác nhận quyền sở hữu.
- JWT claims có thể cũ đến khi expiry: các hành động Admin/Staff nhạy cảm hoặc khóa tài khoản cần kiểm tra trạng thái/quyền mới nhất bằng cơ chế thích hợp; đừng coi chữ ký JWT là đủ authorization mọi lúc.
- Logs không chứa raw JWT/refresh token, password, provider secrets hoặc PII dư thừa.

### 8.3 Guest checkout

- **Khách không bắt buộc đăng nhập để mua hàng.** `orders.customerId` có thể `NULL`; snapshot contact/shipping/billing/item/price và reference bản thiết kế theo nghiệp vụ.
- Không tạo user giả cho guest order. Customer đăng nhập vẫn dùng cùng order/checkout workflow với guest.
- Guest lookup cần cơ chế xác minh/secret một lần hoặc token giới hạn thời gian/phạm vi; **không** mở API xem Order chỉ bằng NanoID.
- Chỉ liên kết guest order vào tài khoản sau khi đã xác minh quyền sở hữu, không tự nối chỉ vì email trùng.
- Shopify international customer authentication/checkout dùng native platform khi phù hợp; không tái sử dụng tùy tiện JWT/session của web Việt Nam.

## 9. Queue, events, retry & order concurrency — CONFIRMED

- **pg-boss** là durable job queue trên PostgreSQL. API process và worker process có thể tách runtime nhưng vẫn là **một Modular Monolith**, không phải Microservices.
- `core/infrastructure/queue` sở hữu adapter/connectivity; `core/contracts` công khai publish/enqueue ports; `event-manager` đăng ký workers, routing, orchestration/retry/failure policy; module sở hữu thực hiện business use cases.
- Event/job names ổn định, có payload version, `eventId` hoặc `jobId`, `correlationId`, entity ID, trace metadata cần thiết. Payload nhỏ, tránh chứa ảnh gốc, token, PII nhạy cảm hoặc toàn bộ Order object.
- **At-least-once semantics:** worker idempotent; dedupe ở business/database level; không kỳ vọng exactly-once side effects. Có retry giới hạn, exponential backoff (jitter khi phù hợp), timeout, concurrency limit và quan sát job lỗi.
- Lỗi transient (network/timeout/rate limit phù hợp) được retry; lỗi validation/invariant/permanent failure không retry vô hạn. Sau ngưỡng lỗi: job ở trạng thái thất bại/dead-letter strategy có thể tra cứu, cảnh báo và chạy lại thủ công **an toàn**.
- **Order correctness:** tạo order, snapshot giá, hold inventory và enqueue tác vụ nội bộ cần cùng transaction **khi adapter/flow hỗ trợ**; nếu không, triển khai outbox/recovery phù hợp. Không claim atomicity với email, payment gateway hay Cloudinary.
- Hoạt động độc lập có thể chạy song song (email, analytics, artwork preflight) sau event thích hợp; **production readiness** phải kiểm tra đủ điều kiện (ví dụ thanh toán/ảnh/vật tư) trước khi chuyển trạng thái.
- Không để worker trực tiếp sửa bảng qua Drizzle ngoài Core repos/transaction contracts; không tạo duplicate payment, stock movement hoặc print job khi retry.
- Supabase Free PostgreSQL 17.12 is the current Dev database, initialized from checked-in Drizzle migrations with no Aiven data copied. Keep the existing Aiven instance intact and out of scope.
- Render uses the Supabase Shared Session Pooler on port 5432 with restricted `pod_runtime`, `sslmode=verify-full` and `PG_POOL_MAX=3`. Preserve strict TLS and hostname verification.
- Dev database logins are Supabase `postgres` for setup, migrations, bootstrap, permission seed and role provisioning, plus restricted `pod_runtime` for Fastify. Never place the `postgres` connection in Render runtime. Do not add `pod_migrator` or `pod_queue` for this phase. No queue worker is needed while business handler registrations are empty.
- Disable the Supabase Data API if the application does not use it. Do not add Supabase Auth, SDK, Storage or frontend database access.

### Phase 4 Mock Payment and Shipment boundaries

- `backend/ecommerce/payments` and `backend/ecommerce/shipments` contain Dev-only provider contracts and business services. The mock flags default to false and require `DEPLOYMENT_ENVIRONMENT=dev`, independently of `NODE_ENV`.
- Payment event processing uses exact integer VND units and provider reference checks. Payment success does not confirm an order or alter inventory. Failure and expiration do not release reservations. Refunds, retries, and timeout policy remain TBD.
- Shipment creation requires a confirmed order, completed approved production jobs for every item, and matching consumed reservations. Do not bypass this gate. No current Production Management workflow creates those records.
- Shipment delivery transitions order status only through the checked `PICKED_UP` and `DELIVERED` events. Delivery failure has no redelivery, return, or cancellation transition until those policies are approved.
- The API permissions `payment:mock` and `shipment:mock` are defined in the source permission seed. Shared Dev permission seed has not been run for Phase 4.
- Migration `0004` is additive and generated in source. It has not been applied to Supabase. Before enabling either feature flag, apply it through the approved operator process and verify `pod_runtime` CRUD grants on the new tables. Never run DDL through the runtime role.
- Backend API and generated contracts are in scope for this phase. Admin and Customer UI code is outside the task boundary.

## 10. Media, custom artwork & print boundaries — CONFIRMED BASELINE

- Cloudinary là provider **hiện tại**; NAS sau này được thay qua **Core Storage Port/Adapter**, không sửa business services. Không xem Cloudinary URL là primary identifier của media.
- Core lưu media `id`, `provider`, `storageKey/providerAssetId`, access policy, owner/reference, mime, size, dimensions/checksum và trạng thái nếu cần. Không public private storage key/URL gốc trong API.
- **Public product imagery** và **private customer originals/custom designs** có chính sách truy cập riêng; kiểm tra quyền trước khi cấp signed URL hoặc stream asset.
- Kiểm tra giới hạn upload, file signature/MIME, kích thước/tài nguyên; preview và original tách biệt; làm sạch metadata nếu phù hợp; xử lý file/thumbnail nặng qua worker.
- Browser canvas/mockup **không phải file in cuối**. Order liên kết design/template version bất biến; renderer/preflight in phải dựa vào ảnh gốc, thông số in được nhà sản xuất xác nhận. Chưa chốt DPI, bleed, ICC, định dạng file cuối.
- Không xóa original hoặc asset đang gắn Order/Production chỉ vì record UI bị xóa; retention/backup/cleanup policy theo nghiệp vụ được xác nhận.

## 11. Coding conventions & reliability

- `strict: true`, typed public contracts, `unknown` ở untrusted boundaries; không dùng `any`, unsafe casts, `@ts-ignore` để che lỗi tùy tiện.
- Components: `*.controller.ts` / `*.routes.ts` chỉ HTTP mapping; `*.service.ts` thực hiện use case; repository trong Core chỉ persistence. Ưu tiên convention thực tế của repository.
- Không tạo circular import, deep import vào internals module khác, magic strings phân tán, global mutable singletons. Dùng public `index.ts`/contracts có chủ đích, không barrel file khổng lồ gây cycle.
- Input validation ở HTTP; business invariants ở service; DB constraints bảo đảm integrity; không xem validation FE là authoritative.
- Handle errors với code rõ, không swallow exception; phân biệt business error, transient infra error, unexpected error. Log structured + correlation/request/job IDs; redaction secrets.
- Pagination/limits, timeouts, cancellation, graceful shutdown, rate limiting phù hợp. Chỉ thêm cache khi truy vấn/traffic chứng minh cần, và có invalidation strategy.
- Không thêm package chồng nhiệm vụ, dependency hoặc abstraction thiếu use case. Kiểm tra tương thích Fastify/TypeBox/Drizzle/pg-boss thực tế trước khi cài.

## 12. Logging, testing & quality gates — CONFIRMED

- **Pino**: structured logs, levels thích hợp, `requestId`/`correlationId`/`jobId`; redact Authorization/Cookie/Set-Cookie/password/tokens/PII nhạy cảm. `log-tracking` có thể quản lý audit use cases, không duplicate toàn bộ logger infrastructure.
- **Vitest** unit tests: use cases, value mapping, permission checks, validation edges, idempotency logic bằng mocked ports.
- **Fastify `inject()`** API tests: HTTP code, TypeBox request/response, auth, RBAC/ownership, Problem Details, OpenAPI contract.
- **Real PostgreSQL integration tests**: Drizzle migration/repositories, FK/unique, transaction rollback, concurrent inventory holds, queue enqueue + retries. Có thể dùng container/local test DB; **không đụng Aiven dev đang có dữ liệu** trừ khi môi trường riêng được bảo đảm.
- **Critical end-to-end scenarios** theo phạm vi: guest checkout, social login, upload private artwork, create order, job retry không trùng, admin permission.
- Quality gate khi thay đổi: `pnpm` install frozen lockfile (CI) → lint → typecheck → unit → integration/E2E liên quan → build/OpenAPI contract check. Không nói PASS nếu chưa chạy; nêu rõ cái chưa kiểm tra.

## 13. Environment, provider transition & portability

- Supabase Free PostgreSQL 17.12 is the current Dev database, initialized from migrations `0000`–`0003`. Aiven remains unchanged. Do not copy Aiven data, reset Aiven, or treat its DNS connectivity as a dependency. Future Production PostgreSQL self-hosted on a VPS remains a separate direction.
- The exact PostgreSQL version, migration ledger, tables, indexes, foreign keys and constraints were verified on the fresh target. Do not edit historical migrations to fit a target and never use `drizzle-kit push`.
- Dev uses exactly two database login roles. Supabase `postgres` is an operator account for project setup, migrations, Admin bootstrap, permission seed and runtime-role provisioning. Restricted `pod_runtime` is used by the Fastify API. Do not store `postgres` credentials in Render runtime. Do not create `pod_migrator` or `pod_queue` in this phase.
- Grant `pod_runtime` `LOGIN`, database `CONNECT`, application-schema `USAGE`, required application-table CRUD, and sequence privileges only if generated objects require them. Add appropriate default privileges for future application tables created by `postgres`. Do not grant `SUPERUSER`, `CREATEDB`, `CREATEROLE`, unnecessary schema creation, or access to unrelated Supabase-managed schemas.
- The existing runtime role guard disables Admin writes if the connected role is superuser or has `CREATEDB`/`CREATEROLE`, and also disables writes when role inspection fails. Keep this guard unchanged and verify it with `pod_runtime`.
- Supabase is PostgreSQL hosting only. Disable Data API and automatic exposure of application tables when unused. Do not add Supabase Auth, SDK, Storage, Realtime, or frontend database access.
- Existing source reads `DATABASE_URL`, `QUEUE_DATABASE_URL`, `PG_POOL_MAX`, `DATABASE_SSL_CA_PATH` and `DATABASE_SSL_CA_BASE64`. `drizzle.config.ts` reuses `DATABASE_URL`. `DATABASE_DIRECT_URL` appears in older guidance but is not read by source. No separate `DATABASE_MIGRATION_URL` is implemented. During operator-run migrations or seed, temporarily provide the `postgres` URL to the command process. After setup, Render receives only the `pod_runtime` URL. Do not add a second credential setting without a demonstrated need.
- Use the exact Supabase project CA, strict certificate and hostname verification, and TLS. Never use `rejectUnauthorized=false`. `DATABASE_SSL_CA_BASE64` supports an ephemeral Render container. Retain the existing Aiven CA file only for rollback/legacy setup until separately retired.
- Keep Drizzle ORM, Drizzle Kit, `node-postgres`, `pg.Pool`, repositories, and transaction boundaries. Supabase Shared Session Pooler on port 5432 is the initial Render runtime choice when IPv6 reachability is unverified. `PG_POOL_MAX=3` is the starting Dev value. The source default remains 4 and accepts 1–10.
- Supabase Free has a 500 MB database-size quota, shared compute, no automatic backups and may pause after low activity. Render Dashboard showed 512 MB memory and 0.15 CPU for the Free service. Warm API medians were about 98–116 ms. Two isolated wake observations were 24.4 seconds with log confirmation and 28.8 seconds after a long gap without matching log inspection. Render Free does not expose application memory/CPU graphs. These are Dev limits and not a service-level commitment.
- Backend runs on Render Free Docker Web Service in Singapore at source SHA `2e1f974306b9c83d95cfa986995c930010ba4107`, deployment `dep-dcj25t8n74is73adfm7g`; run #56 verified liveness and readiness. Keep auto-deploy Off and checkout/cancellation fail-closed. Migration `0004`, permission seed, new table grants, cloud flag values, and Phase 4 business endpoint acceptance remain unverified. Do not deploy a pg-boss worker while no business handlers exist.
- Cloudinary remains the media provider. GitHub Actions is the single deployment controller for Render API and separate Cloudflare Admin/Customer Workers. Run #56 passed quality, Render deployment/readiness, both Worker deployment verifiers, and Customer/Render HTTP smoke. Worker watermarks are not persisted by feature-branch runs. Admin deployment/version are `1e07d419-f33e-4fa7-b8df-f10703625f86` / `9bc90dee-fd77-4a2f-883e-8a09d4d5bdc7` at source SHA `2e1f974306b9c83d95cfa986995c930010ba4107`. Customer deployment/version are `f4f00504-5d78-45f6-8507-b3ff3279e000` / `82686e74-ea93-4274-9ee0-c1688c7a23b3` at the same source SHA. Both UI source trees were unchanged, and CI reported no updated asset files to upload. Current-version Admin browser acceptance and Customer commerce functionality remain incomplete. Long cold-start optimization is backlog, not a Dev readiness blocker.
- Do not add keep-alive logic to Backend business code or a Render Cron Job to prevent sleep. A Cloudflare scheduled Worker that calls only the public liveness endpoint is an optional later proposal. It requires measured cold-start evidence, a policy/quota/cost review and explicit owner approval. It must not create records or trigger business mutations.
- Cloudinary → NAS cũng là kế hoạch tương lai: giữ `mediaId`/metadata và storage adapter để có thể migration; không tự chọn NAS protocol hay thiết kế mạng khi chưa cần.
- Mọi dịch vụ ngoài phải qua Core adapter, nhưng việc gắn third-party provider vào một module **không cấp phép** module đó import SDK trực tiếp.

## 14. Agent execution protocol

1. Đọc root `AGENTS.md`, file này và kiểm tra source/config/lockfile/module hiện có. Không giả định cây thư mục tham khảo đã được triển khai.
2. Xác nhận scope của nhiệm vụ, module sở hữu dữ liệu/use case, contract Core cần dùng và rủi ro (Order, Payment, Inventory, Auth, Media).
3. Phân biệt **CONFIRMED / CONDITIONAL / TBD**. Không tự chọn payment, shipping, Shopify sync, caching provider, NAS, print geometry, Customer adapter hay Production deployment.
4. Giữ thay đổi nhỏ, tái dùng Core/public ports, không bypass authorization/domain rules qua generic CRUD. Khi cần thêm dependency, kiểm tra hiện trạng và giải thích lý do.
5. Với API change, cập nhật TypeBox schemas, OpenAPI, tests và FE contract nếu cần. Với schema change, tạo migration và tests. Với async change, kiểm tra idempotency/retry/failure/recovery.
6. Handoff ngắn: **đã thay đổi gì / kiểm thử thực tế gì / điều gì chưa chốt hoặc còn rủi ro**. Không tự tạo thêm một chồng tài liệu/phase nếu không được yêu cầu.

---

**Decision boundary:** File này là tiêu chuẩn kỹ thuật Backend đã chốt. **Không** tự khẳng định toàn bộ nghiệp vụ E-commerce, model chi tiết, provider thanh toán/vận chuyển, media production hay Shopify synchronization đã được thiết kế hoàn chỉnh. Chỉ triển khai chúng theo requirement/contract được duyệt từng phần.
