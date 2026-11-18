ALTER TABLE "media_assets" ADD COLUMN "asset_folder" text;--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN "media_purpose" varchar(32);--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN "target_product_id" varchar(32);--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN "target_variant_id" varchar(32);--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_target_product_id_products_id_fk" FOREIGN KEY ("target_product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_target_variant_id_product_variants_id_fk" FOREIGN KEY ("target_variant_id") REFERENCES "public"."product_variants"("id") ON DELETE restrict ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_target_variant_product_ck" CHECK ("media_assets"."target_variant_id" IS NULL OR "media_assets"."target_product_id" IS NOT NULL) NOT VALID;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_designed_target_ck" CHECK ("media_assets"."media_purpose" IS DISTINCT FROM 'designed' OR "media_assets"."target_product_id" IS NOT NULL) NOT VALID;
