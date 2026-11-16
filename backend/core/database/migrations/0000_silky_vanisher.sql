CREATE TABLE "audit_logs" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"actor_user_id" varchar(32),
	"action" varchar(120) NOT NULL,
	"resource_type" varchar(80) NOT NULL,
	"resource_id" varchar(32) NOT NULL,
	"request_id" varchar(120),
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_action_tokens" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"user_id" varchar(32) NOT NULL,
	"purpose" varchar(32) NOT NULL,
	"token_hash" char(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_action_tokens_purpose_ck" CHECK ("auth_action_tokens"."purpose" IN ('VERIFY_EMAIL', 'RESET_PASSWORD'))
);
--> statement-breakpoint
CREATE TABLE "blog_categories" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"name" varchar(160) NOT NULL,
	"slug" varchar(240) NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blog_posts" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"category_id" varchar(32),
	"author_user_id" varchar(32) NOT NULL,
	"cover_media_id" varchar(32),
	"title" varchar(240) NOT NULL,
	"slug" varchar(240) NOT NULL,
	"excerpt" text,
	"content" jsonb NOT NULL,
	"seo_title" varchar(240),
	"seo_description" varchar(500),
	"status" varchar(20) NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blog_posts_status_ck" CHECK ("blog_posts"."status" IN ('DRAFT', 'PUBLISHED', 'ARCHIVED'))
);
--> statement-breakpoint
CREATE TABLE "cart_items" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"cart_id" varchar(32) NOT NULL,
	"variant_id" varchar(32) NOT NULL,
	"quantity" integer NOT NULL,
	"source_media_id" varchar(32),
	"preview_media_id" varchar(32),
	"customization" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cart_items_quantity_ck" CHECK ("cart_items"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "carts" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"user_id" varchar(32),
	"guest_token_hash" char(64),
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "carts_owner_ck" CHECK ("carts"."status" <> 'ACTIVE' OR (("carts"."user_id" IS NOT NULL) <> ("carts"."guest_token_hash" IS NOT NULL))),
	CONSTRAINT "carts_status_ck" CHECK ("carts"."status" IN ('ACTIVE', 'CHECKED_OUT', 'ABANDONED'))
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"parent_id" varchar(32),
	"name" varchar(160) NOT NULL,
	"slug" varchar(240) NOT NULL,
	"description" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_no_self_parent_ck" CHECK ("categories"."parent_id" IS DISTINCT FROM "categories"."id")
);
--> statement-breakpoint
CREATE TABLE "idempotency_records" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"scope" varchar(160) NOT NULL,
	"key" varchar(160) NOT NULL,
	"request_hash" char(64) NOT NULL,
	"status" varchar(20) NOT NULL,
	"response_status" integer,
	"response_body" jsonb,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idempotency_records_status_ck" CHECK ("idempotency_records"."status" IN ('PROCESSING', 'COMPLETED', 'FAILED'))
);
--> statement-breakpoint
CREATE TABLE "integration_events" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"provider" varchar(60) NOT NULL,
	"event_id" varchar(200) NOT NULL,
	"event_type" varchar(120) NOT NULL,
	"status" varchar(20) NOT NULL,
	"payload" jsonb,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"last_error" text,
	CONSTRAINT "integration_events_status_ck" CHECK ("integration_events"."status" IN ('RECEIVED', 'PROCESSING', 'PROCESSED', 'FAILED'))
);
--> statement-breakpoint
CREATE TABLE "inventory_items" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"code" varchar(120) NOT NULL,
	"name" varchar(240) NOT NULL,
	"item_type" varchar(80) NOT NULL,
	"specifications" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"on_hand_qty" integer DEFAULT 0 NOT NULL,
	"reserved_qty" integer DEFAULT 0 NOT NULL,
	"unit" varchar(24) DEFAULT 'piece' NOT NULL,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_items_on_hand_ck" CHECK ("inventory_items"."on_hand_qty" >= 0),
	CONSTRAINT "inventory_items_reserved_ck" CHECK ("inventory_items"."reserved_qty" >= 0),
	CONSTRAINT "inventory_items_available_ck" CHECK ("inventory_items"."reserved_qty" <= "inventory_items"."on_hand_qty")
);
--> statement-breakpoint
CREATE TABLE "media_assets" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"provider" varchar(32) NOT NULL,
	"storage_key" text NOT NULL,
	"kind" varchar(32) NOT NULL,
	"visibility" varchar(16) NOT NULL,
	"status" varchar(20) NOT NULL,
	"mime_type" varchar(120) NOT NULL,
	"byte_size" bigint NOT NULL,
	"width_px" integer,
	"height_px" integer,
	"owner_user_id" varchar(32),
	"sha256" char(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_assets_byte_size_ck" CHECK ("media_assets"."byte_size" >= 0),
	CONSTRAINT "media_assets_width_ck" CHECK ("media_assets"."width_px" IS NULL OR "media_assets"."width_px" > 0),
	CONSTRAINT "media_assets_height_ck" CHECK ("media_assets"."height_px" IS NULL OR "media_assets"."height_px" > 0),
	CONSTRAINT "media_assets_kind_ck" CHECK ("media_assets"."kind" IN ('PRODUCT', 'UPLOAD', 'PREVIEW', 'ARTWORK', 'PRINT_OUTPUT')),
	CONSTRAINT "media_assets_visibility_ck" CHECK ("media_assets"."visibility" IN ('PUBLIC', 'PRIVATE')),
	CONSTRAINT "media_assets_status_ck" CHECK ("media_assets"."status" IN ('UPLOADING', 'READY', 'FAILED', 'DELETED'))
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"order_id" varchar(32) NOT NULL,
	"variant_id" varchar(32) NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price" numeric(18, 2) NOT NULL,
	"line_total" numeric(18, 2) NOT NULL,
	"product_snapshot" jsonb NOT NULL,
	"customization" jsonb,
	"source_media_id" varchar(32),
	"preview_media_id" varchar(32),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_items_quantity_ck" CHECK ("order_items"."quantity" > 0),
	CONSTRAINT "order_items_unit_price_ck" CHECK ("order_items"."unit_price" >= 0),
	CONSTRAINT "order_items_line_total_ck" CHECK ("order_items"."line_total" >= 0),
	CONSTRAINT "order_items_line_equation_ck" CHECK ("order_items"."line_total" = "order_items"."unit_price" * "order_items"."quantity")
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"order_number" varchar(64) NOT NULL,
	"user_id" varchar(32),
	"status" varchar(20) NOT NULL,
	"contact_info" jsonb NOT NULL,
	"shipping_address" jsonb NOT NULL,
	"currency" char(3) DEFAULT 'VND' NOT NULL,
	"subtotal_amount" numeric(18, 2) NOT NULL,
	"discount_amount" numeric(18, 2) DEFAULT '0' NOT NULL,
	"shipping_fee" numeric(18, 2) DEFAULT '0' NOT NULL,
	"tax_amount" numeric(18, 2) DEFAULT '0' NOT NULL,
	"total_amount" numeric(18, 2) NOT NULL,
	"payment_due_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"shipped_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancellation_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_status_ck" CHECK ("orders"."status" IN ('PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'COMPLETED', 'CANCELLED')),
	CONSTRAINT "orders_subtotal_ck" CHECK ("orders"."subtotal_amount" >= 0),
	CONSTRAINT "orders_discount_ck" CHECK ("orders"."discount_amount" >= 0),
	CONSTRAINT "orders_shipping_fee_ck" CHECK ("orders"."shipping_fee" >= 0),
	CONSTRAINT "orders_tax_ck" CHECK ("orders"."tax_amount" >= 0),
	CONSTRAINT "orders_total_ck" CHECK ("orders"."total_amount" >= 0),
	CONSTRAINT "orders_total_equation_ck" CHECK ("orders"."total_amount" = "orders"."subtotal_amount" - "orders"."discount_amount" + "orders"."shipping_fee" + "orders"."tax_amount")
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"order_id" varchar(32) NOT NULL,
	"method" varchar(32) NOT NULL,
	"provider" varchar(40),
	"status" varchar(20) NOT NULL,
	"amount" numeric(18, 2) NOT NULL,
	"currency" char(3) NOT NULL,
	"provider_reference" varchar(200),
	"confirmed_by" varchar(32),
	"paid_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_amount_ck" CHECK ("payments"."amount" > 0),
	CONSTRAINT "payments_method_ck" CHECK ("payments"."method" IN ('COD', 'BANK_TRANSFER', 'ONLINE')),
	CONSTRAINT "payments_status_ck" CHECK ("payments"."status" IN ('PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED', 'CANCELLED'))
);
--> statement-breakpoint
CREATE TABLE "permissions" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"code" varchar(100) NOT NULL,
	"description" text
);
--> statement-breakpoint
CREATE TABLE "product_categories" (
	"product_id" varchar(32) NOT NULL,
	"category_id" varchar(32) NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	CONSTRAINT "product_categories_pk" PRIMARY KEY("product_id","category_id")
);
--> statement-breakpoint
CREATE TABLE "product_media" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"product_id" varchar(32) NOT NULL,
	"variant_id" varchar(32),
	"media_id" varchar(32) NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_metadata" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"code" varchar(64) NOT NULL,
	"name" varchar(160) NOT NULL,
	"data_type" varchar(24) NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_metadata_data_type_ck" CHECK ("product_metadata"."data_type" IN ('text', 'number', 'boolean', 'select', 'multi_select'))
);
--> statement-breakpoint
CREATE TABLE "product_types" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"code" varchar(64) NOT NULL,
	"name" varchar(160) NOT NULL,
	"description" text,
	"default_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_variants" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"product_id" varchar(32) NOT NULL,
	"sku" varchar(100) NOT NULL,
	"option_values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"variant_key" char(64) NOT NULL,
	"price" numeric(18, 2) NOT NULL,
	"currency" char(3) DEFAULT 'VND' NOT NULL,
	"inventory_item_id" varchar(32),
	"print_config" jsonb,
	"artwork_media_id" varchar(32),
	"is_default" boolean DEFAULT false NOT NULL,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_variants_product_id_uq" UNIQUE("product_id","id"),
	CONSTRAINT "product_variants_price_ck" CHECK ("product_variants"."price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "production_jobs" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"order_item_id" varchar(32) NOT NULL,
	"quantity" integer NOT NULL,
	"status" varchar(24) NOT NULL,
	"output_media_id" varchar(32),
	"approved_by" varchar(32),
	"approved_at" timestamp with time zone,
	"review_note" text,
	"error_code" varchar(80),
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "production_jobs_quantity_ck" CHECK ("production_jobs"."quantity" > 0),
	CONSTRAINT "production_jobs_status_ck" CHECK ("production_jobs"."status" IN ('PENDING', 'NEEDS_REVIEW', 'READY', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
	CONSTRAINT "production_jobs_manual_approval_ck" CHECK ("production_jobs"."status" NOT IN ('READY', 'IN_PROGRESS', 'COMPLETED') OR ("production_jobs"."approved_by" IS NOT NULL AND "production_jobs"."approved_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"product_type_id" varchar(32) NOT NULL,
	"name" varchar(240) NOT NULL,
	"slug" varchar(240) NOT NULL,
	"description" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"option_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"base_artwork_media_id" varchar(32),
	"status" varchar(20) DEFAULT 'DRAFT' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_status_ck" CHECK ("products"."status" IN ('DRAFT', 'ACTIVE', 'ARCHIVED'))
);
--> statement-breakpoint
CREATE TABLE "refresh_tokens" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"user_id" varchar(32) NOT NULL,
	"token_hash" char(64) NOT NULL,
	"family_id" varchar(32) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"replaced_by_id" varchar(32),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "role_permissions" (
	"role_id" varchar(32) NOT NULL,
	"permission_id" varchar(32) NOT NULL,
	CONSTRAINT "role_permissions_pk" PRIMARY KEY("role_id","permission_id")
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"code" varchar(60) NOT NULL,
	"name" varchar(120) NOT NULL,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_movements" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"inventory_item_id" varchar(32) NOT NULL,
	"movement_type" varchar(24) NOT NULL,
	"quantity_delta" integer NOT NULL,
	"reference_type" varchar(50),
	"reference_id" varchar(32),
	"operation_key" varchar(160) NOT NULL,
	"actor_user_id" varchar(32),
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_movements_nonzero_ck" CHECK ("stock_movements"."quantity_delta" <> 0),
	CONSTRAINT "stock_movements_type_ck" CHECK ("stock_movements"."movement_type" IN ('RECEIPT', 'CONSUME', 'ADJUSTMENT', 'RETURN'))
);
--> statement-breakpoint
CREATE TABLE "stock_reservations" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"order_item_id" varchar(32) NOT NULL,
	"inventory_item_id" varchar(32) NOT NULL,
	"quantity" integer NOT NULL,
	"status" varchar(20) NOT NULL,
	"expires_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_reservations_quantity_ck" CHECK ("stock_reservations"."quantity" > 0),
	CONSTRAINT "stock_reservations_status_ck" CHECK ("stock_reservations"."status" IN ('HELD', 'RELEASED', 'CONSUMED'))
);
--> statement-breakpoint
CREATE TABLE "user_auth_providers" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"user_id" varchar(32) NOT NULL,
	"provider" varchar(40) NOT NULL,
	"provider_subject" varchar(255) NOT NULL,
	"linked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_credentials" (
	"user_id" varchar(32) PRIMARY KEY NOT NULL,
	"password_hash" text NOT NULL,
	"password_changed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_roles" (
	"user_id" varchar(32) NOT NULL,
	"role_id" varchar(32) NOT NULL,
	"assigned_by" varchar(32),
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_roles_pk" PRIMARY KEY("user_id","role_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"email" varchar(320) NOT NULL,
	"display_name" varchar(160),
	"phone" varchar(32),
	"email_verified_at" timestamp with time zone,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_status_ck" CHECK ("users"."status" IN ('ACTIVE', 'BLOCKED', 'DISABLED'))
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_action_tokens" ADD CONSTRAINT "auth_action_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_category_id_blog_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."blog_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_cover_media_id_media_assets_id_fk" FOREIGN KEY ("cover_media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cart_id_carts_id_fk" FOREIGN KEY ("cart_id") REFERENCES "public"."carts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_source_media_id_media_assets_id_fk" FOREIGN KEY ("source_media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_preview_media_id_media_assets_id_fk" FOREIGN KEY ("preview_media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "carts" ADD CONSTRAINT "carts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_categories_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_source_media_id_media_assets_id_fk" FOREIGN KEY ("source_media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_preview_media_id_media_assets_id_fk" FOREIGN KEY ("preview_media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_confirmed_by_users_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_media" ADD CONSTRAINT "product_media_media_id_media_assets_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_media" ADD CONSTRAINT "product_media_product_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_media" ADD CONSTRAINT "product_media_variant_product_fk" FOREIGN KEY ("product_id","variant_id") REFERENCES "public"."product_variants"("product_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_inventory_item_id_inventory_items_id_fk" FOREIGN KEY ("inventory_item_id") REFERENCES "public"."inventory_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_artwork_media_id_media_assets_id_fk" FOREIGN KEY ("artwork_media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_jobs" ADD CONSTRAINT "production_jobs_order_item_id_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_jobs" ADD CONSTRAINT "production_jobs_output_media_id_media_assets_id_fk" FOREIGN KEY ("output_media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_jobs" ADD CONSTRAINT "production_jobs_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_product_type_id_product_types_id_fk" FOREIGN KEY ("product_type_id") REFERENCES "public"."product_types"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_base_artwork_media_id_media_assets_id_fk" FOREIGN KEY ("base_artwork_media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_replaced_by_id_refresh_tokens_id_fk" FOREIGN KEY ("replaced_by_id") REFERENCES "public"."refresh_tokens"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_permissions_id_fk" FOREIGN KEY ("permission_id") REFERENCES "public"."permissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_inventory_item_id_inventory_items_id_fk" FOREIGN KEY ("inventory_item_id") REFERENCES "public"."inventory_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_order_item_id_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_inventory_item_id_inventory_items_id_fk" FOREIGN KEY ("inventory_item_id") REFERENCES "public"."inventory_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_auth_providers" ADD CONSTRAINT "user_auth_providers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_credentials" ADD CONSTRAINT "user_credentials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_resource_created_idx" ON "audit_logs" USING btree ("resource_type","resource_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_logs_actor_created_idx" ON "audit_logs" USING btree ("actor_user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_logs_request_idx" ON "audit_logs" USING btree ("request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_action_tokens_token_hash_uq" ON "auth_action_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "auth_action_tokens_user_purpose_expires_idx" ON "auth_action_tokens" USING btree ("user_id","purpose","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "blog_categories_slug_uq" ON "blog_categories" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "blog_posts_slug_uq" ON "blog_posts" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "blog_posts_status_published_idx" ON "blog_posts" USING btree ("status","published_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "blog_posts_category_status_idx" ON "blog_posts" USING btree ("category_id","status");--> statement-breakpoint
CREATE INDEX "cart_items_cart_idx" ON "cart_items" USING btree ("cart_id");--> statement-breakpoint
CREATE INDEX "cart_items_variant_idx" ON "cart_items" USING btree ("variant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "carts_active_user_uq" ON "carts" USING btree ("user_id") WHERE "carts"."status" = 'ACTIVE' AND "carts"."user_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "carts_active_guest_token_uq" ON "carts" USING btree ("guest_token_hash") WHERE "carts"."status" = 'ACTIVE' AND "carts"."guest_token_hash" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "carts_expires_idx" ON "carts" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "categories_slug_uq" ON "categories" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "categories_parent_sort_idx" ON "categories" USING btree ("parent_id","sort_order");--> statement-breakpoint
CREATE INDEX "categories_status_idx" ON "categories" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "idempotency_records_scope_key_uq" ON "idempotency_records" USING btree ("scope","key");--> statement-breakpoint
CREATE INDEX "idempotency_records_expires_idx" ON "idempotency_records" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "integration_events_provider_event_uq" ON "integration_events" USING btree ("provider","event_id");--> statement-breakpoint
CREATE INDEX "integration_events_status_received_idx" ON "integration_events" USING btree ("status","received_at");--> statement-breakpoint
CREATE INDEX "integration_events_provider_received_idx" ON "integration_events" USING btree ("provider","received_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_items_code_uq" ON "inventory_items" USING btree ("code");--> statement-breakpoint
CREATE INDEX "inventory_items_type_status_idx" ON "inventory_items" USING btree ("item_type","status");--> statement-breakpoint
CREATE UNIQUE INDEX "media_assets_provider_storage_uq" ON "media_assets" USING btree ("provider","storage_key");--> statement-breakpoint
CREATE INDEX "media_assets_owner_created_idx" ON "media_assets" USING btree ("owner_user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "media_assets_kind_status_idx" ON "media_assets" USING btree ("kind","status");--> statement-breakpoint
CREATE INDEX "order_items_order_idx" ON "order_items" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "order_items_variant_idx" ON "order_items" USING btree ("variant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_order_number_uq" ON "orders" USING btree ("order_number");--> statement-breakpoint
CREATE INDEX "orders_user_created_idx" ON "orders" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_status_created_idx" ON "orders" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_status_payment_due_idx" ON "orders" USING btree ("status","payment_due_at");--> statement-breakpoint
CREATE INDEX "payments_order_created_idx" ON "payments" USING btree ("order_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "payments_status_expires_idx" ON "payments" USING btree ("status","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_provider_reference_uq" ON "payments" USING btree ("provider","provider_reference") WHERE "payments"."provider" IS NOT NULL AND "payments"."provider_reference" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payments_one_success_per_order_uq" ON "payments" USING btree ("order_id") WHERE "payments"."status" = 'SUCCEEDED';--> statement-breakpoint
CREATE UNIQUE INDEX "permissions_code_uq" ON "permissions" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "product_categories_primary_uq" ON "product_categories" USING btree ("product_id") WHERE "product_categories"."is_primary" = true;--> statement-breakpoint
CREATE INDEX "product_categories_category_product_idx" ON "product_categories" USING btree ("category_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_media_product_media_uq" ON "product_media" USING btree ("product_id","media_id") WHERE "product_media"."variant_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "product_media_variant_media_uq" ON "product_media" USING btree ("variant_id","media_id") WHERE "product_media"."variant_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "product_media_product_primary_uq" ON "product_media" USING btree ("product_id") WHERE "product_media"."variant_id" IS NULL AND "product_media"."is_primary" = true;--> statement-breakpoint
CREATE UNIQUE INDEX "product_media_variant_primary_uq" ON "product_media" USING btree ("variant_id") WHERE "product_media"."variant_id" IS NOT NULL AND "product_media"."is_primary" = true;--> statement-breakpoint
CREATE INDEX "product_media_product_variant_sort_idx" ON "product_media" USING btree ("product_id","variant_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "product_metadata_code_uq" ON "product_metadata" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "product_types_code_uq" ON "product_types" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "product_variants_sku_uq" ON "product_variants" USING btree ("sku");--> statement-breakpoint
CREATE UNIQUE INDEX "product_variants_product_key_uq" ON "product_variants" USING btree ("product_id","variant_key");--> statement-breakpoint
CREATE UNIQUE INDEX "product_variants_default_uq" ON "product_variants" USING btree ("product_id") WHERE "product_variants"."is_default" = true;--> statement-breakpoint
CREATE INDEX "product_variants_product_status_idx" ON "product_variants" USING btree ("product_id","status");--> statement-breakpoint
CREATE INDEX "product_variants_inventory_item_idx" ON "product_variants" USING btree ("inventory_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "production_jobs_order_item_uq" ON "production_jobs" USING btree ("order_item_id");--> statement-breakpoint
CREATE INDEX "production_jobs_status_created_idx" ON "production_jobs" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "products_slug_uq" ON "products" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "products_type_status_idx" ON "products" USING btree ("product_type_id","status");--> statement-breakpoint
CREATE INDEX "products_status_created_idx" ON "products" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "refresh_tokens_token_hash_uq" ON "refresh_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "refresh_tokens_user_expires_idx" ON "refresh_tokens" USING btree ("user_id","expires_at");--> statement-breakpoint
CREATE INDEX "refresh_tokens_family_idx" ON "refresh_tokens" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "role_permissions_permission_role_idx" ON "role_permissions" USING btree ("permission_id","role_id");--> statement-breakpoint
CREATE UNIQUE INDEX "roles_code_uq" ON "roles" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_movements_operation_key_uq" ON "stock_movements" USING btree ("operation_key");--> statement-breakpoint
CREATE INDEX "stock_movements_item_created_idx" ON "stock_movements" USING btree ("inventory_item_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "stock_reservations_order_item_uq" ON "stock_reservations" USING btree ("order_item_id");--> statement-breakpoint
CREATE INDEX "stock_reservations_item_status_idx" ON "stock_reservations" USING btree ("inventory_item_id","status");--> statement-breakpoint
CREATE INDEX "stock_reservations_status_expires_idx" ON "stock_reservations" USING btree ("status","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "user_auth_providers_subject_uq" ON "user_auth_providers" USING btree ("provider","provider_subject");--> statement-breakpoint
CREATE INDEX "user_auth_providers_user_idx" ON "user_auth_providers" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_roles_role_user_idx" ON "user_roles" USING btree ("role_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_uq" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "users_status_idx" ON "users" USING btree ("status");