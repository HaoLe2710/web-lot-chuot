ALTER TABLE "inventory_items" ADD COLUMN "product_type_id" varchar(32);--> statement-breakpoint
ALTER TABLE "inventory_items" ADD COLUMN "legacy_specifications" jsonb;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD COLUMN "stock_identity_key" char(64);--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_product_type_id_product_types_id_fk" FOREIGN KEY ("product_type_id") REFERENCES "public"."product_types"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_items_stock_identity_uq" ON "inventory_items" USING btree ("product_type_id","stock_identity_key") WHERE "inventory_items"."stock_identity_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inventory_items_product_type_status_idx" ON "inventory_items" USING btree ("product_type_id","status");