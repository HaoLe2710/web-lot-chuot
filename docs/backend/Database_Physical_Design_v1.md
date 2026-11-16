# POD E-commerce — PostgreSQL Physical Database Design v1.1

**Trạng thái:** Baseline đã được hiện thực thành 31 Drizzle tables; migration ban đầu đã áp dụng và được xác minh trên Aiven PostgreSQL Development 18.7. Constraints và các transaction primitives được kiểm thử trên PostgreSQL thật bằng fixture riêng có cleanup. **Ngày:** 16/11/2026.

**Phạm vi:** Đúng **31 bảng** đã chốt (28 nghiệp vụ + 3 hệ thống). Không bổ sung bảng mới; không viết lại `backend/AGENTS.md`.

## A. Nguyên tắc dữ liệu toàn hệ thống

- **Primary key:** `varchar(32)` = prefix theo entity + `_` + NanoID Base58 18 ký tự, do `core` sinh; unique/PK ở PostgreSQL. Bảng nối thuần dùng composite PK. Không dùng ID làm mã SKU/order_number.
- **Tên:** bảng/cột `snake_case`, TypeScript mapping `camelCase`. **Thời gian:** `timestamptz` UTC; `created_at`/`updated_at` mặc định `now()` khi khai báo, Core repository cập nhật `updated_at` khi sửa.
- **Tiền:** `numeric(18,2)` + `currency char(3)`; thao tác TypeScript bằng decimal/string, không dùng JS floating point để cộng tiền.
- **JSONB:** `metadata`, `option_config`, `specifications`, `print_config`, `customization`, snapshot dùng phiên bản schema khi có thay đổi cấu trúc; TypeBox runtime validation. JSONB không tạo FK tới product_metadata, vì vậy phải xác thực mã và giá trị trong Core.
- **FK xóa:** mặc định RESTRICT/NO ACTION cho đơn hàng, payment, kho, media đã có tham chiếu; CASCADE chỉ cho bảng nối/giỏ phù hợp. Không blanket soft-delete.
- **Cơ chế nghiệp vụ:** không giữ/trừ phôi khi thêm Cart; lúc Checkout kiểm tra lại phôi và transaction giữ đủ số lượng; các Order Item giữ snapshot bất biến. Phôi được tiêu thụ một lần lúc sản xuất/xuất hàng.
- **Security:** media khách hàng PRIVATE, quyền truy cập Guest dùng token/ownership workflow; provider URL không phải asset identity. JWT access/refresh + Google OIDC; Guest checkout không tạo user.
- **Queue:** pg-boss lưu các bảng hệ thống riêng của package; không tính vào 31 bảng ứng dụng. Job kỹ thuật không đồng nghĩa `production_jobs`.

## B. Kiến trúc quan hệ

```mermaid
erDiagram
  PRODUCT_TYPES ||--o{ PRODUCTS : defines
  PRODUCTS ||--|{ PRODUCT_VARIANTS : has
  INVENTORY_ITEMS o|--o{ PRODUCT_VARIANTS : supplies
  PRODUCTS ||--o{ PRODUCT_CATEGORIES : classified
  CATEGORIES ||--o{ PRODUCT_CATEGORIES : contains
  MEDIA_ASSETS ||--o{ PRODUCT_MEDIA : referenced
  PRODUCTS ||--o{ PRODUCT_MEDIA : gallery
  PRODUCT_VARIANTS o|--o{ PRODUCT_MEDIA : variant_gallery
  USERS o|--o{ CARTS : owns
  CARTS ||--o{ CART_ITEMS : contains
  PRODUCT_VARIANTS ||--o{ CART_ITEMS : selected
  USERS o|--o{ ORDERS : places
  ORDERS ||--|{ ORDER_ITEMS : contains
  PRODUCT_VARIANTS ||--o{ ORDER_ITEMS : purchased
  ORDERS ||--o{ PAYMENTS : has
  ORDER_ITEMS ||--o| STOCK_RESERVATIONS : holds
  INVENTORY_ITEMS ||--o{ STOCK_RESERVATIONS : allocated
  INVENTORY_ITEMS ||--o{ STOCK_MOVEMENTS : history
  ORDER_ITEMS ||--o| PRODUCTION_JOBS : produces
  USERS ||--o{ REFRESH_TOKENS : refresh
  USERS ||--o{ USER_ROLES : assigned
  ROLES ||--o{ USER_ROLES : members
  ROLES ||--o{ ROLE_PERMISSIONS : grants
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : mapped
```

> ERD mang tính tổng quan. `product_metadata` được dùng bằng `code` trong JSONB, không có FK trực tiếp. `order_items` có thể giữ ảnh riêng được trỏ FK đến `media_assets` (đã trình bày trong schema).

## C. Data dictionary cho 31 bảng

### 01 Catalog

#### `product_types`

Mẫu loại hàng; cung cấp tập thuộc tính gợi ý, không cập nhật ngược Product đã tạo.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; type-prefix `pty` + NanoID18 |
| `code` | `varchar(64)` | NOT NULL; UNIQUE; mã ổn định |
| `name` | `varchar(160)` | NOT NULL |
| `description` | `text` | NULL |
| `default_metadata` | `jsonb` | NOT NULL DEFAULT `{}`; danh sách mã metadata/gợi ý |
| `is_active` | `boolean` | NOT NULL DEFAULT true |
| `created_at` | `timestamptz` | NOT NULL; UTC |
| `updated_at` | `timestamptz` | NOT NULL; UTC |

**Ràng buộc:** UNIQUE(code). Không sửa code đã có liên kết.
**Indexes:** UNIQUE(code).

#### `product_metadata`

Danh mục định nghĩa thuộc tính dùng chung: size, thickness, material, fabric, color...

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `pmd` |
| `code` | `varchar(64)` | NOT NULL; UNIQUE; bất biến sau khi dùng |
| `name` | `varchar(160)` | NOT NULL |
| `data_type` | `varchar(24)` | NOT NULL; text/number/boolean/select/multi_select |
| `config` | `jsonb` | NOT NULL DEFAULT `{}`; options, unit, min/max/step, validation |
| `is_active` | `boolean` | NOT NULL DEFAULT true |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** UNIQUE(code); CHECK data_type thuộc tập hỗ trợ; config được TypeBox kiểm tra theo data_type. Không tạo bảng metadata_values.
**Indexes:** UNIQUE(code).
**Lưu ý:** Ví dụ `size` là định nghĩa; tập size được Product Type/Product giới hạn riêng (áo S/M/L khác lót chuột 900x400).

#### `products`

Product cha: nội dung chung, metadata cố định, các lựa chọn hợp lệ.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `prd` |
| `product_type_id` | `varchar(32)` | NOT NULL; FK -> product_types.id |
| `name` | `varchar(240)` | NOT NULL |
| `slug` | `varchar(240)` | NOT NULL; UNIQUE |
| `description` | `text` | NULL |
| `metadata` | `jsonb` | NOT NULL DEFAULT `{}`; thông số chung |
| `option_config` | `jsonb` | NOT NULL DEFAULT `{}`; values hợp lệ/role per Product |
| `base_artwork_media_id` | `varchar(32)` | NULL; FK -> media_assets.id; file gốc cho mẫu in có sẵn |
| `status` | `varchar(20)` | NOT NULL DEFAULT DRAFT; DRAFT/ACTIVE/ARCHIVED |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** FK product_type_id RESTRICT; FK base_artwork_media_id RESTRICT khi dùng; UNIQUE(slug); CHECK status. Chỉ publish nếu đã có Variant hợp lệ (service-level).
**Indexes:** UNIQUE(slug); INDEX(product_type_id,status); INDEX(status,created_at DESC).
**Lưu ý:** Không nhân bản metadata cha xuống Variant; không dùng gallery/mockup làm file in.

#### `product_variants`

SKU bán được, giá và lựa chọn cụ thể; nối 0/1 loại phôi.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `var` |
| `product_id` | `varchar(32)` | NOT NULL; FK -> products.id |
| `sku` | `varchar(100)` | NOT NULL; UNIQUE |
| `option_values` | `jsonb` | NOT NULL DEFAULT `{}`; giá trị của một tổ hợp |
| `variant_key` | `char(64)` | NOT NULL; SHA-256 của option_values được chuẩn hóa theo code/value |
| `price` | `numeric(18,2)` | NOT NULL; >=0; Core dùng decimal/string |
| `currency` | `char(3)` | NOT NULL DEFAULT VND |
| `inventory_item_id` | `varchar(32)` | NULL; FK -> inventory_items.id (phôi vật lý) |
| `print_config` | `jsonb` | NULL; thông số in, có schemaVersion |
| `artwork_media_id` | `varchar(32)` | NULL; FK -> media_assets.id; override file mẫu in |
| `is_default` | `boolean` | NOT NULL DEFAULT false |
| `status` | `varchar(20)` | NOT NULL DEFAULT ACTIVE |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** UNIQUE(sku); UNIQUE(product_id,variant_key); UNIQUE(product_id,id) để FK kép product_media; UNIQUE(product_id) WHERE is_default=true; CHECK price>=0; option_values phải thuộc option_config của Product (service transaction). Hash variant_key phải do Core tính từ JSON canonical và không thay đổi tùy tiện.
**Indexes:** INDEX(product_id,status); INDEX(inventory_item_id); UNIQUE(product_id,variant_key).
**Lưu ý:** Mọi Product tối thiểu một Variant; nếu không có lựa chọn thì dùng Variant mặc định. Không cập nhật FK phôi để làm thay đổi reservation đã tồn tại.

### 02 Categories

#### `categories`

Cây danh mục điều hướng SEO, độc lập với product_types.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `cat` |
| `parent_id` | `varchar(32)` | NULL; FK -> categories.id |
| `name` | `varchar(160)` | NOT NULL |
| `slug` | `varchar(240)` | NOT NULL; UNIQUE canonical slug |
| `description` | `text` | NULL |
| `sort_order` | `integer` | NOT NULL DEFAULT 0 |
| `status` | `varchar(20)` | NOT NULL DEFAULT ACTIVE |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** CHECK parent_id IS DISTINCT FROM id; chống chu kỳ sâu hơn trong service; không xóa cứng Category có sản phẩm.
**Indexes:** UNIQUE(slug); INDEX(parent_id,sort_order); INDEX(status).

#### `product_categories`

Quan hệ n-n Product–Category, 1 Category chính tối đa.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `product_id` | `varchar(32)` | NOT NULL; FK -> products.id |
| `category_id` | `varchar(32)` | NOT NULL; FK -> categories.id |
| `is_primary` | `boolean` | NOT NULL DEFAULT false |

**Ràng buộc:** PRIMARY KEY(product_id,category_id); UNIQUE(product_id) WHERE is_primary=true; xóa link có thể CASCADE khi xóa Product chưa từng giao dịch.
**Indexes:** INDEX(category_id,product_id); partial UNIQUE(product_id) WHERE is_primary.

### 03 Media

#### `media_assets`

Metadata file độc lập Cloudinary/NAS; phân biệt public và private.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `med` |
| `provider` | `varchar(32)` | NOT NULL; CLOUDINARY/NAS/... |
| `storage_key` | `text` | NOT NULL; key/path phía provider, không lưu URL làm ID |
| `kind` | `varchar(32)` | NOT NULL; PRODUCT/UPLOAD/PREVIEW/ARTWORK/PRINT_OUTPUT |
| `visibility` | `varchar(16)` | NOT NULL; PUBLIC/PRIVATE |
| `status` | `varchar(20)` | NOT NULL; UPLOADING/READY/FAILED/DELETED |
| `mime_type` | `varchar(120)` | NOT NULL |
| `byte_size` | `bigint` | NOT NULL; >=0 |
| `width_px` | `integer` | NULL; >0 khi có |
| `height_px` | `integer` | NULL; >0 khi có |
| `owner_user_id` | `varchar(32)` | NULL; FK -> users.id; guest vẫn có thể sở hữu qua Cart/Order |
| `sha256` | `char(64)` | NULL |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** UNIQUE(provider,storage_key); CHECK(byte_size>=0); kiểm tra content thật/ownership bằng service; không expose private asset bằng URL cố định.
**Indexes:** UNIQUE(provider,storage_key); INDEX(owner_user_id,created_at DESC); INDEX(kind,status).
**Lưu ý:** Ảnh gốc cho sản xuất giữ private; preview trên Cart/Order phải được cấp quyền; không xóa file còn được Order tham chiếu.

#### `product_media`

Ảnh gallery Product/Variant, thứ tự và ảnh chính.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `pmi` |
| `product_id` | `varchar(32)` | NOT NULL; FK -> products.id |
| `variant_id` | `varchar(32)` | NULL; FK -> product_variants.id |
| `media_id` | `varchar(32)` | NOT NULL; FK -> media_assets.id |
| `sort_order` | `integer` | NOT NULL DEFAULT 0 |
| `is_primary` | `boolean` | NOT NULL DEFAULT false |

**Ràng buộc:** Composite FK (product_id,variant_id) -> product_variants(product_id,id) nếu variant_id khác NULL; unique ảnh theo phạm vi gallery; tối đa 1 ảnh chính mỗi gallery (partial unique).
**Indexes:** UNIQUE(product_id,media_id) WHERE variant_id IS NULL; UNIQUE(variant_id,media_id) WHERE variant_id IS NOT NULL; UNIQUE(product_id) WHERE variant_id IS NULL AND is_primary; UNIQUE(variant_id) WHERE variant_id IS NOT NULL AND is_primary; INDEX(product_id,variant_id,sort_order).
**Lưu ý:** Gallery variant ưu tiên; thiếu gallery variant thì fallback gallery Product.

### 04 Identity / RBAC

#### `users`

Tài khoản khách/Admin/Staff; Guest mua không sinh users.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `usr` |
| `email` | `varchar(320)` | NOT NULL; chuẩn hóa lower-case |
| `display_name` | `varchar(160)` | NULL |
| `phone` | `varchar(32)` | NULL |
| `email_verified_at` | `timestamptz` | NULL |
| `status` | `varchar(20)` | NOT NULL DEFAULT ACTIVE |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** UNIQUE index lower(email) chống khác hoa/thường; CHECK status ACTIVE/BLOCKED/DISABLED; không auto-link tài khoản Google chỉ theo email.
**Indexes:** UNIQUE INDEX(lower(email)); INDEX(status).

#### `user_credentials`

Mật khẩu cho tài khoản Email/Password; social-only không cần dòng.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `user_id` | `varchar(32)` | PK; FK -> users.id |
| `password_hash` | `text` | NOT NULL; Argon2id |
| `password_changed_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** PK(user_id), FK RESTRICT; không bao giờ lưu mật khẩu gốc hoặc log hash.
**Indexes:** PK(user_id).

#### `user_auth_providers`

Liên kết Google OIDC và provider khác.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `uap` |
| `user_id` | `varchar(32)` | NOT NULL; FK -> users.id |
| `provider` | `varchar(40)` | NOT NULL; ví dụ GOOGLE |
| `provider_subject` | `varchar(255)` | NOT NULL; OIDC sub, không dùng email làm subject |
| `linked_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** UNIQUE(provider,provider_subject); optional UNIQUE(user_id,provider) nếu mỗi provider chỉ một liên kết trên User; link cần xác minh.
**Indexes:** UNIQUE(provider,provider_subject); INDEX(user_id).

#### `refresh_tokens`

Token ngẫu nhiên đã hash, rotation và phát hiện reuse; không phải session table.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `rft` |
| `user_id` | `varchar(32)` | NOT NULL; FK -> users.id |
| `token_hash` | `char(64)` | NOT NULL; UNIQUE; hash của token mạnh |
| `family_id` | `varchar(32)` | NOT NULL; ID nhóm rotation |
| `expires_at` | `timestamptz` | NOT NULL |
| `revoked_at` | `timestamptz` | NULL |
| `replaced_by_id` | `varchar(32)` | NULL; FK -> refresh_tokens.id |
| `created_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** UNIQUE(token_hash); rotation/reuse detection trong transaction; access JWT ngắn hạn và không kiểm tra token row mỗi request.
**Indexes:** UNIQUE(token_hash); INDEX(user_id,expires_at); INDEX(family_id).

#### `auth_action_tokens`

One-time email verification / reset password.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `act` |
| `user_id` | `varchar(32)` | NOT NULL; FK -> users.id |
| `purpose` | `varchar(32)` | NOT NULL; VERIFY_EMAIL/RESET_PASSWORD |
| `token_hash` | `char(64)` | NOT NULL; UNIQUE |
| `expires_at` | `timestamptz` | NOT NULL |
| `used_at` | `timestamptz` | NULL |
| `created_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** UNIQUE(token_hash); dùng 1 lần, hết hạn, rate limit; hash token.
**Indexes:** INDEX(user_id,purpose,expires_at); UNIQUE(token_hash).

#### `roles`

Danh mục vai trò RBAC.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `rol` |
| `code` | `varchar(60)` | NOT NULL; UNIQUE; CUSTOMER/STAFF/MANAGER/ADMIN/SUPER_ADMIN |
| `name` | `varchar(120)` | NOT NULL |
| `description` | `text` | NULL |
| `is_active` | `boolean` | NOT NULL DEFAULT true |

**Ràng buộc:** UNIQUE(code); deny-by-default, không hardcode quyền chỉ bằng role.
**Indexes:** UNIQUE(code).

#### `permissions`

Permission `resource:action` dùng chung.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `per` |
| `code` | `varchar(100)` | NOT NULL; UNIQUE (order:read, product:update...) |
| `description` | `text` | NULL |

**Ràng buộc:** UNIQUE(code); business authorization + ownership checks.
**Indexes:** UNIQUE(code).

#### `user_roles`

Bảng nối n-n User–Role.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `user_id` | `varchar(32)` | NOT NULL; FK -> users.id |
| `role_id` | `varchar(32)` | NOT NULL; FK -> roles.id |
| `assigned_by` | `varchar(32)` | NULL; FK -> users.id |
| `assigned_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** PRIMARY KEY(user_id,role_id); role changes audit; quyền admin nhạy cảm phải kiểm tra trạng thái hiện hành.
**Indexes:** INDEX(role_id,user_id).

#### `role_permissions`

Bảng nối n-n Role–Permission.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `role_id` | `varchar(32)` | NOT NULL; FK -> roles.id |
| `permission_id` | `varchar(32)` | NOT NULL; FK -> permissions.id |

**Ràng buộc:** PRIMARY KEY(role_id,permission_id).
**Indexes:** INDEX(permission_id,role_id).

### 05 Cart / Order

#### `carts`

Giỏ hàng User hoặc Guest; không tác động tồn kho.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `crt` |
| `user_id` | `varchar(32)` | NULL; FK -> users.id |
| `guest_token_hash` | `char(64)` | NULL; hash token Guest entropy cao |
| `status` | `varchar(20)` | NOT NULL DEFAULT ACTIVE; ACTIVE/CHECKED_OUT/ABANDONED |
| `expires_at` | `timestamptz` | NULL; hạn lưu giỏ, không phải hạn giữ phôi |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** CHECK đúng một trong user_id hoặc guest_token_hash khác NULL tại thời điểm ACTIVE; không cập nhật tồn trong Cart.
**Indexes:** UNIQUE(user_id) WHERE status=ACTIVE AND user_id IS NOT NULL; UNIQUE(guest_token_hash) WHERE status=ACTIVE AND guest_token_hash IS NOT NULL; INDEX(expires_at).

#### `cart_items`

Dòng giỏ: SKU + ảnh khách tải/crop; cùng SKU với ảnh khác không gộp.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `cit` |
| `cart_id` | `varchar(32)` | NOT NULL; FK -> carts.id |
| `variant_id` | `varchar(32)` | NOT NULL; FK -> product_variants.id |
| `quantity` | `integer` | NOT NULL; >0 |
| `source_media_id` | `varchar(32)` | NULL; FK -> media_assets.id; ảnh gốc |
| `preview_media_id` | `varchar(32)` | NULL; FK -> media_assets.id; đúng ảnh khách custom |
| `customization` | `jsonb` | NULL; crop/rotate/transform; schemaVersion |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** CHECK(quantity>0); không UNIQUE(cart_id,variant_id), để giữ hai thiết kế khác nhau. Không reserve khi ADD TO CART.
**Indexes:** INDEX(cart_id); INDEX(variant_id).
**Lưu ý:** Image custom khi xác nhận cart phải có nguồn/preview hợp lệ. Giá tại Cart chỉ hiển thị, checkout tính lại.

#### `orders`

Giao dịch mua; Guest user_id có thể NULL, 6 trạng thái.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `ord` |
| `order_number` | `varchar(64)` | NOT NULL; UNIQUE; mã hiển thị khác ID |
| `user_id` | `varchar(32)` | NULL; FK -> users.id |
| `status` | `varchar(20)` | NOT NULL; PENDING/CONFIRMED/PROCESSING/SHIPPED/COMPLETED/CANCELLED |
| `contact_info` | `jsonb` | NOT NULL; snapshot email/phone |
| `shipping_address` | `jsonb` | NOT NULL; snapshot địa chỉ |
| `currency` | `char(3)` | NOT NULL DEFAULT VND |
| `subtotal_amount` | `numeric(18,2)` | NOT NULL; >=0 |
| `discount_amount` | `numeric(18,2)` | NOT NULL DEFAULT 0; >=0 |
| `shipping_fee` | `numeric(18,2)` | NOT NULL DEFAULT 0; >=0 |
| `tax_amount` | `numeric(18,2)` | NOT NULL DEFAULT 0; >=0 |
| `total_amount` | `numeric(18,2)` | NOT NULL; >=0 |
| `payment_due_at` | `timestamptz` | NULL; bank transfer; COD đã xác nhận không expiry máy móc |
| `confirmed_at` | `timestamptz` | NULL |
| `shipped_at` | `timestamptz` | NULL |
| `completed_at` | `timestamptz` | NULL |
| `cancelled_at` | `timestamptz` | NULL |
| `cancellation_reason` | `text` | NULL |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** UNIQUE(order_number); CHECK amounts>=0; CHECK total=subtotal+shipping+tax-discount (MVP); chuyển trạng thái trong service/transaction; không xóa Order đã phát sinh.
**Indexes:** UNIQUE(order_number); INDEX(user_id,created_at DESC); INDEX(status,created_at DESC); INDEX(status,payment_due_at).
**Lưu ý:** Checkout tạo đơn + snapshot + giữ tồn một transaction; COD có thể CONFIRMED khi chấp nhận, payments vẫn PENDING.

#### `order_items`

Snapshot bất biến sản phẩm/variant/cấu hình in và media đã mua.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `oit` |
| `order_id` | `varchar(32)` | NOT NULL; FK -> orders.id |
| `variant_id` | `varchar(32)` | NOT NULL; FK -> product_variants.id (giữ tham chiếu lịch sử) |
| `quantity` | `integer` | NOT NULL; >0 |
| `unit_price` | `numeric(18,2)` | NOT NULL; >=0 |
| `line_total` | `numeric(18,2)` | NOT NULL; >=0 |
| `product_snapshot` | `jsonb` | NOT NULL; name, SKU, metadata, option_values, print_config tại checkout |
| `customization` | `jsonb` | NULL; crop/transform, schemaVersion |
| `source_media_id` | `varchar(32)` | NULL; FK -> media_assets.id |
| `preview_media_id` | `varchar(32)` | NULL; FK -> media_assets.id |
| `created_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** CHECK(quantity>0); CHECK(line_total=unit_price*quantity) theo MVP chưa phân bổ discount từng item; snapshot bất biến sau tạo; ảnh order không ghi đè khi Cart sửa.
**Indexes:** INDEX(order_id); INDEX(variant_id).
**Lưu ý:** Không bắt buộc User; cùng SKU khác ảnh/crop là hai dòng. Giữ source_media_id và preview_media_id sống suốt vòng đời đơn.

### 06 Payment

#### `payments`

Mỗi lần thử/ghi nhận thanh toán; COD, BANK_TRANSFER; mở cho gateway sau.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `pay` |
| `order_id` | `varchar(32)` | NOT NULL; FK -> orders.id |
| `method` | `varchar(32)` | NOT NULL; COD/BANK_TRANSFER/ONLINE (sau này) |
| `provider` | `varchar(40)` | NULL; VNPAY/MOMO/đơn vị webhook ngân hàng |
| `status` | `varchar(20)` | NOT NULL; PENDING/SUCCEEDED/FAILED/EXPIRED/CANCELLED |
| `amount` | `numeric(18,2)` | NOT NULL; >0 |
| `currency` | `char(3)` | NOT NULL |
| `provider_reference` | `varchar(200)` | NULL; mã giao dịch ngoài |
| `confirmed_by` | `varchar(32)` | NULL; FK -> users.id; admin đối soát |
| `paid_at` | `timestamptz` | NULL |
| `expires_at` | `timestamptz` | NULL |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** CHECK(amount>0); UNIQUE(provider,provider_reference) WHERE provider IS NOT NULL AND provider_reference IS NOT NULL; UNIQUE(order_id) WHERE status=SUCCEEDED (MVP chỉ một full payment thành công/đơn); xác nhận theo webhook đã verify hoặc Admin, không tin client; thay đổi Payment + Order atomically.
**Indexes:** INDEX(order_id,created_at DESC); INDEX(status,expires_at); partial UNIQUE(provider,provider_reference); partial UNIQUE(order_id) WHERE status=SUCCEEDED.
**Lưu ý:** Trạng thái Payment tách Order; COD còn pending khi Order confirmed. Refund là nghiệp vụ sau, không hủy/hoàn tiền tự động khi đã thu tiền.

### 07 Inventory

#### `inventory_items`

Một dòng cho một loại phôi vật lý (theo tổ hợp specifications); một kho MVP.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `inv` |
| `code` | `varchar(120)` | NOT NULL; UNIQUE; mã phôi nội bộ |
| `name` | `varchar(240)` | NOT NULL |
| `item_type` | `varchar(80)` | NOT NULL; mousepad_blank/shirt_blank/bag_blank... |
| `specifications` | `jsonb` | NOT NULL DEFAULT `{}`; size/thickness/material/color/... |
| `on_hand_qty` | `integer` | NOT NULL DEFAULT 0 |
| `reserved_qty` | `integer` | NOT NULL DEFAULT 0 |
| `unit` | `varchar(24)` | NOT NULL DEFAULT piece |
| `status` | `varchar(20)` | NOT NULL DEFAULT ACTIVE |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** UNIQUE(code); CHECK(on_hand_qty>=0); CHECK(reserved_qty>=0); CHECK(reserved_qty<=on_hand_qty). Mỗi loại phôi thay thông số vật lý => mã phôi mới.
**Indexes:** UNIQUE(code); INDEX(item_type,status).
**Lưu ý:** Không auto map chỉ vì JSON giống nhau; biến thể liên kết FK chính xác. Nhiều Variant chia sẻ một phôi.

#### `stock_reservations`

Giữ phôi tại checkout, từng Order Item; một phôi trên mỗi đơn vị bán ở MVP.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `res` |
| `order_item_id` | `varchar(32)` | NOT NULL; FK -> order_items.id; UNIQUE cho MVP |
| `inventory_item_id` | `varchar(32)` | NOT NULL; FK -> inventory_items.id |
| `quantity` | `integer` | NOT NULL; >0 |
| `status` | `varchar(20)` | NOT NULL; HELD/RELEASED/CONSUMED |
| `expires_at` | `timestamptz` | NULL; COD confirmed thường NULL |
| `released_at` | `timestamptz` | NULL |
| `consumed_at` | `timestamptz` | NULL |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** UNIQUE(order_item_id); CHECK(quantity>0); transition 1 lần trong cùng transaction cùng inventory_items; không giữ tại add-to-cart.
**Indexes:** INDEX(inventory_item_id,status); INDEX(status,expires_at); UNIQUE(order_item_id).
**Lưu ý:** Giữ tồn: reserved+=qty nếu available>=qty; giải phóng: reserved-=qty; tiêu thụ: reserved-=qty & on_hand-=qty.

#### `stock_movements`

Ledger biến động tồn thực tế (không ghi giữ hàng thành movement).

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `stm` |
| `inventory_item_id` | `varchar(32)` | NOT NULL; FK -> inventory_items.id |
| `movement_type` | `varchar(24)` | NOT NULL; RECEIPT/CONSUME/ADJUSTMENT/RETURN |
| `quantity_delta` | `integer` | NOT NULL; khác 0; âm khi tiêu hao |
| `reference_type` | `varchar(50)` | NULL; ví dụ ORDER_ITEM/RECEIPT |
| `reference_id` | `varchar(32)` | NULL; ID nguồn |
| `operation_key` | `varchar(160)` | NOT NULL; UNIQUE; idempotency của thao tác tồn |
| `actor_user_id` | `varchar(32)` | NULL; FK -> users.id |
| `note` | `text` | NULL |
| `created_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** CHECK(quantity_delta<>0); UNIQUE(operation_key); ghi đồng transaction khi on_hand đổi; không sửa/xóa movement.
**Indexes:** INDEX(inventory_item_id,created_at DESC); UNIQUE(operation_key).

### 08 Production

#### `production_jobs`

Lệnh sản xuất nghiệp vụ (khác pg-boss technical job); duyệt in hoàn toàn thủ công.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `pjob` |
| `order_item_id` | `varchar(32)` | NOT NULL; FK -> order_items.id; UNIQUE trong MVP |
| `quantity` | `integer` | NOT NULL; >0 |
| `status` | `varchar(24)` | NOT NULL; PENDING/NEEDS_REVIEW/READY/IN_PROGRESS/COMPLETED/CANCELLED |
| `output_media_id` | `varchar(32)` | NULL; FK -> media_assets.id; file chuẩn bị in |
| `approved_by` | `varchar(32)` | NULL; FK -> users.id |
| `approved_at` | `timestamptz` | NULL |
| `review_note` | `text` | NULL |
| `error_code` | `varchar(80)` | NULL |
| `started_at` | `timestamptz` | NULL |
| `completed_at` | `timestamptz` | NULL |
| `cancelled_at` | `timestamptz` | NULL |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** UNIQUE(order_item_id); CHECK(quantity>0); chỉ human approval mới chuyển READY (service + audit); IN_PROGRESS tiêu hao phôi idempotent.
**Indexes:** UNIQUE(order_item_id); INDEX(status,created_at).
**Lưu ý:** Không tự động duyệt khi worker render/preflight xong; READY yêu cầu approved_by + approved_at, có thể enforce bằng CHECK khi status thuộc READY/IN_PROGRESS/COMPLETED.

### 09 Blog

#### `blog_categories`

Danh mục nội dung SEO.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `bca` |
| `name` | `varchar(160)` | NOT NULL |
| `slug` | `varchar(240)` | NOT NULL; UNIQUE |
| `description` | `text` | NULL |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** UNIQUE(slug).
**Indexes:** UNIQUE(slug).

#### `blog_posts`

Bài viết CMS sử dụng Tiptap JSONB.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `blg` |
| `category_id` | `varchar(32)` | NULL; FK -> blog_categories.id |
| `author_user_id` | `varchar(32)` | NOT NULL; FK -> users.id |
| `cover_media_id` | `varchar(32)` | NULL; FK -> media_assets.id |
| `title` | `varchar(240)` | NOT NULL |
| `slug` | `varchar(240)` | NOT NULL; UNIQUE |
| `excerpt` | `text` | NULL |
| `content` | `jsonb` | NOT NULL; cấu trúc Tiptap JSON có schema validation |
| `seo_title` | `varchar(240)` | NULL |
| `seo_description` | `varchar(500)` | NULL |
| `status` | `varchar(20)` | NOT NULL; DRAFT/PUBLISHED/ARCHIVED |
| `published_at` | `timestamptz` | NULL |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** UNIQUE(slug); sanitize render; author FK RESTRICT cho lịch sử.
**Indexes:** UNIQUE(slug); INDEX(status,published_at DESC); INDEX(category_id,status).

### 10 System

#### `audit_logs`

Dấu vết thay đổi quyền, thanh toán, kho, order, duyệt sản xuất.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `aud` |
| `actor_user_id` | `varchar(32)` | NULL; FK -> users.id |
| `action` | `varchar(120)` | NOT NULL |
| `resource_type` | `varchar(80)` | NOT NULL |
| `resource_id` | `varchar(32)` | NOT NULL |
| `request_id` | `varchar(120)` | NULL |
| `details` | `jsonb` | NOT NULL DEFAULT `{}`; không token/PII thừa |
| `created_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** Append-only; dùng application/service policy để tránh sửa; không nhất thiết FK resource_id vì đa kiểu resource.
**Indexes:** INDEX(resource_type,resource_id,created_at DESC); INDEX(actor_user_id,created_at DESC); INDEX(request_id).

#### `idempotency_records`

Chống lặp Checkout và command nhạy cảm từ client; không thay thế invariants DB.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `idm` |
| `scope` | `varchar(160)` | NOT NULL; gồm action và actor/guest context |
| `key` | `varchar(160)` | NOT NULL; key client gửi |
| `request_hash` | `char(64)` | NOT NULL |
| `status` | `varchar(20)` | NOT NULL; PROCESSING/COMPLETED/FAILED |
| `response_status` | `integer` | NULL |
| `response_body` | `jsonb` | NULL; chỉ dữ liệu có thể replay, không lưu bí mật |
| `expires_at` | `timestamptz` | NOT NULL |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Ràng buộc:** UNIQUE(scope,key); cùng key khác request_hash => 409; xử lý đồng thời bằng unique/transaction; chính sách phục hồi PROCESSING bị treo.
**Indexes:** UNIQUE(scope,key); INDEX(expires_at).

#### `integration_events`

Nhận webhook đã xác minh, khử trùng sự kiện từ provider bên ngoài.

| Column | PostgreSQL type | Null / Default / Ý nghĩa |
|---|---|---|
| `id` | `varchar(32)` | PK; prefix `iev` |
| `provider` | `varchar(60)` | NOT NULL |
| `event_id` | `varchar(200)` | NOT NULL; event ID nhà cung cấp hoặc khóa ổn định |
| `event_type` | `varchar(120)` | NOT NULL |
| `status` | `varchar(20)` | NOT NULL; RECEIVED/PROCESSING/PROCESSED/FAILED |
| `payload` | `jsonb` | NULL; sanitized/minimal, không ghi secrets |
| `received_at` | `timestamptz` | NOT NULL |
| `processed_at` | `timestamptz` | NULL |
| `last_error` | `text` | NULL; đã làm sạch |

**Ràng buộc:** UNIQUE(provider,event_id); verify signature từ raw body TRƯỚC khi chấp nhận event; xử lý thay đổi Payment/Order idempotent.
**Indexes:** UNIQUE(provider,event_id); INDEX(status,received_at); INDEX(provider,received_at DESC).

## D. Các workflow có transaction bắt buộc

1. **Checkout:** xác thực Cart/Variant/ảnh; tính lại giá; kiểm tra available; tạo `orders`, `order_items`, snapshot, `payments`; update nguyên tử `inventory_items.reserved_qty` theo `on_hand_qty-reserved_qty>=qty`; tạo `stock_reservations`; enqueue pg-boss cùng transaction khi driver/adapter hỗ trợ. Nếu thiếu một phôi: ROLLBACK toàn bộ, trả 409/422 phù hợp.
2. **Bank transfer:** Order PENDING + Payment PENDING, thời hạn giữ có thể cấu hình. Chỉ CONFIRMED sau đối soát Admin hoặc webhook provider xác minh; nếu quá hạn phải kiểm tra đã nhận tiền chưa trước khi hủy/giải phóng.
3. **COD:** Khi chấp nhận COD, Order có thể CONFIRMED, Payment vẫn PENDING. Không hủy tồn chỉ vì hết thời hạn chờ chuyển khoản.
4. **Bắt đầu sản xuất:** yêu cầu `production_jobs.status=READY` và `approved_by` thực; chuyển IN_PROGRESS + khóa reservation HELD → CONSUMED + giảm đồng thời `on_hand_qty`/`reserved_qty` + insert `stock_movements` duy nhất. Retry không được trừ tồn hai lần.
5. **Hủy đơn:** khi còn phôi HELD mới RELEASE và giảm `reserved_qty`; đã CONSUMED không tự cộng `on_hand_qty`, phải có nghiệp vụ nhập lại thực tế.
6. **Webhook:** xác minh chữ ký trên raw request; ghi `integration_events` unique `(provider,event_id)`; thay đổi Payment/Order đúng 1 lần và tránh trạng thái lùi; event trùng trả kết quả an toàn.
7. **Guest custom images:** `cart_items.preview_media_id` để Cart hiển thị đúng ảnh; khi Checkout copy sang `order_items`, giữ media sống; không thay asset bằng cách ghi đè file đã dùng trong Order.
8. **Thanh toán muộn sau khi hết hạn:** webhook/đối soát có tiền thành công nhưng Order đã CANCELLED hoặc phôi đã RELEASED phải chuyển xử lý thủ công; không tự hồi sinh Order và không trừ phôi chưa được giữ lại.

## E. Ma trận indexes/constraints quan trọng cần kiểm thử

| Tình huống | Rào chắn dữ liệu |
|---|---|
| Cùng một tổ hợp Variant | UNIQUE(product_id,variant_key) + kiểm tra option_values trong option_config |
| Một SKU có nhiều sản phẩm | UNIQUE(sku) toàn hệ thống |
| Một Variant gắn ảnh của Product khác | Composite FK (product_id,variant_id) → product_variants(product_id,id) |
| Nhiều ảnh chính cùng gallery | Hai partial UNIQUE theo gallery Product và Variant |
| Hai khách tranh mua phôi cuối cùng | Conditional UPDATE + ROW LOCK trong 1 transaction; CHECK on_hand>=reserved>=0 |
| Checkout gửi lặp | UNIQUE(scope,key) trong idempotency_records + kiểm tra request_hash |
| Hệ thống xử lý webhook trùng | UNIQUE(provider,event_id) trong integration_events; UNIQUE reference payment nếu có |
| pg-boss retry tiêu thụ lại phôi | Reservation state HELD→CONSUMED và UNIQUE(stock_movements.operation_key) |
| Duyệt file in tự động ngoài ý muốn | Service transition chỉ khi actor có permission; approved_by/approved_at bắt buộc khi READY |
| Order bị thay đổi theo Product hiện tại | order_items.product_snapshot, source/preview FK; không sửa snapshot sau checkout |
| Admin đổi loại phôi | Reservation lưu inventory_item_id bất biến; không dựa vào variant mapping hiện tại |

## F. Thứ tự hiện thực Drizzle (không tạo toàn bộ một lần)

1. Identity `users` và các bảng nền cần FK; Product Metadata/Type và `inventory_items`/`media_assets`.
2. Products/Variants, Categories/Product Categories, Product Media. Migration kiểm tra UNIQUE, FK kép, JSONB runtime validation.
3. Carts/Cart Items → Orders/Order Items → Payments, Stock Reservations/Movements → Production Jobs; tích hợp transaction + idempotency + pg-boss.
4. Auth/RBAC còn lại, Blog, Audit, Webhook inbox tables theo chức năng.
5. Kiểm thử trên PostgreSQL cùng major-version target; không chạy `drizzle-kit push` làm nguồn thay đổi production. Lưu migration version trong Git; Aiven PostgreSQL là môi trường Dev, PostgreSQL tự quản lý trên VPS là phương án triển khai sau này.

## G. Vấn đề cần kiểm chứng khi triển khai (không thêm bảng)

- Mỗi Order Item dùng 0 hoặc 1 loại phôi và 1 đơn vị phôi trên sản phẩm; BOM nhiều phôi cho một SKU chỉ bổ sung khi phát sinh thực tế.
- `product_variants.inventory_item_id` NULL chỉ cho sản phẩm không quản lý phôi, cần policy kiểm tra khi publish/checkout.
- Bộ `option_config` và `product_metadata.config` cần schema version; Core canonicalize mã và giá trị rồi hash `variant_key` ổn định; sửa metadata đã bán phải giữ tính tương thích.
- Đơn hàng nội địa VND, `numeric(18,2)` là chuẩn lưu chung; quy tắc làm tròn theo currency đưa vào Core Money service. Shopify commerce giữ ownership riêng.
- Cần kiểm tra upload có gắn ảnh gốc/preview PRIVATE và bảo đảm khách Guest chỉ xem được Cart/Order của họ.
- Bảng `payments` không phải một hệ thống hoàn tiền; nếu cần hoàn tiền tự động/đơn giao một phần sẽ mở rộng khi có use case và provider.

## H. Cấu hình môi trường Dev — Aiven PostgreSQL

**Quyết định cập nhật 16/11/2026:** Chuyển Database Provider dành cho Dev từ Neon PostgreSQL sang **Aiven for PostgreSQL**. PostgreSQL vẫn là database engine chuẩn của hệ thống; việc đổi provider **không ảnh hưởng 31 bảng, Drizzle schema, Core Repository, FK, JSONB, index, transaction và API contract**. Không sử dụng khả năng riêng của Aiven làm phụ thuộc nghiệp vụ.

### H.1. Kết nối và secret

- `DATABASE_URL` lấy từ **Aiven Console → PostgreSQL Service → Connection information / Service URI**. Không lưu tài khoản, mật khẩu hoặc service URI thật trong Git.
- Mẫu cấu hình (chỉ placeholder): `postgresql://<user>:<password>@<host>:<port>/<database>?sslmode=require`.
- `backend/core/database/tls.ts` tải CA từ `DATABASE_SSL_CA_PATH`, giữ `rejectUnauthorized: true`, đặt `servername` theo hostname của URI, và yêu cầu TLS 1.2 trở lên. Các SSL query parameters xung đột chỉ bị loại khỏi URI nội bộ; giá trị gốc trong `.env` không đổi. Runtime, Drizzle Kit và các DB check scripts dùng cùng TLS helper.
- Smoke test `SELECT 1`, TLS chain và hostname verification đã PASS trước khi apply migration. File `backend/certs/aiven-ca.pem` bị `.gitignore` loại trừ.

### H.2. Hạn chế Aiven Free và cấu hình khởi điểm

- Theo tài liệu Aiven Free cập nhật tháng 09/2026: 1 node, 1 CPU, 1 GB RAM, 1 GB tổng storage; tối đa **20 connections**; **không có connection pooling tích hợp**, không VPC/static IP và không có SLA production. Gói Free không giới hạn thời gian sử dụng, nhưng dịch vụ có thể bị tạm tắt nếu không hoạt động kéo dài.
- Đề xuất ngân sách kết nối **khởi điểm Dev**: Fastify API pool `max=4`; worker/pg-boss dùng tổng tối đa `3` kết nối mỗi process; migration/test sử dụng kết nối riêng khi chạy. Đây không phải bảo đảm hiệu năng: phải đo tổng số process và connection thực tế và luôn chừa headroom dưới giới hạn 20.
- Với Dev, giữ số lượng worker ít; không mở nhiều server/tests song song cùng lúc trên cùng một Aiven Free instance; chú ý những bảng job do pg-boss tạo cũng chiếm disk.
- Không lưu ảnh nhị phân trong PostgreSQL; giữ Cloudinary cho media và chỉ lưu reference/metadata trong DB.

### H.3. pg-boss, Drizzle và kiểm thử

- Vẫn sử dụng `drizzle-orm` + `node-postgres` và `drizzle-kit` migrations chuẩn PostgreSQL.
- pg-boss lưu state/queue trong PostgreSQL. Trên Aiven Development, pg-boss 12.38.2 đã bootstrap schema `pgboss` và 13 internal tables qua migration của thư viện; worker, retry, idempotent enqueue, cleanup và quyền schema đều đã được kiểm tra. Không mặc định mọi quyền extension hoặc superuser có sẵn trên managed PostgreSQL.
- Bài kiểm thử bắt buộc: concurrent checkout cùng phôi cuối cùng; idempotent checkout/webhook; reservation expiry; worker retry không tiêu hao phôi hai lần; manual approval của production job.

### H.4. Chuyển sang PostgreSQL trên VPS khi triển khai

- Giữ mọi database migration trong Git, dùng PostgreSQL major-version tương thích giữa Dev và VPS.
- Khi cần chuyển dữ liệu, lập kế hoạch migration với `pg_dump`/`pg_restore` hoặc công cụ PostgreSQL chuẩn, kiểm tra extensions, roles, dữ liệu, sequence, FK/index, backup, thời điểm cutover và rollback; thay `DATABASE_URL` qua secret/config.
- Aiven Free chỉ được dùng để Dev/test, **không coi là production-ready**. Trước go-live cần kiểm thử hiệu năng, connection cap, uptime, worker reliability và phương án backup/restore.

**Tài liệu tham chiếu Aiven:**
- https://aiven.io/docs/products/postgresql/concepts/pg-free-tier
- https://aiven.io/docs/products/postgresql/howto/list-code-samples
- https://aiven.io/docs/products/postgresql/howto/manage-pool
- https://aiven.io/docs/products/postgresql/concepts/dba-tasks-pg

---
**Kết luận:** Tài liệu này khóa cấu trúc vật lý baseline của đúng 31 bảng. Phase 01 đã apply migration trên Aiven Development PostgreSQL 18.7. Live catalog xác nhận 31 bảng, 45 foreign keys, 72 migration indexes, 42 check constraints và 32 primary/unique constraints; transaction và hai-connection concurrency tests đã chạy trên PostgreSQL thật với fixture cleanup. Xem [Database Setup Final Report](Database_Setup_Final_Report.md). Tổng kết setup vẫn **PARTIAL** do connection role còn quyền `CREATE DATABASE`/`CREATE ROLE` không cần cho runtime và hydration mismatch trong Edge profile chưa được xác nhận trên profile sạch.
