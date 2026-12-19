CREATE TABLE "payment_events" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"payment_id" varchar(32) NOT NULL,
	"provider" varchar(40) NOT NULL,
	"provider_event_id" varchar(200) NOT NULL,
	"event_type" varchar(40) NOT NULL,
	"event_at" timestamp with time zone NOT NULL,
	"previous_status" varchar(20) NOT NULL,
	"new_status" varchar(20),
	"processing_result" varchar(20) NOT NULL,
	"result_code" varchar(80),
	"actor_user_id" varchar(32),
	"source" varchar(24) NOT NULL,
	"amount_minor_units" numeric(18, 0) NOT NULL,
	"currency" char(3) NOT NULL,
	"transaction_reference" varchar(200) NOT NULL,
	"failure_reason" varchar(80),
	"payload_hash" char(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_events_provider_ck" CHECK ("payment_events"."provider" = 'mock-payment'),
	CONSTRAINT "payment_events_source_ck" CHECK ("payment_events"."source" = 'ADMIN_MOCK'),
	CONSTRAINT "payment_events_result_ck" CHECK ("payment_events"."processing_result" IN ('APPLIED', 'REJECTED')),
	CONSTRAINT "payment_events_amount_ck" CHECK ("payment_events"."amount_minor_units" > 0),
	CONSTRAINT "payment_events_type_ck" CHECK ("payment_events"."event_type" IN ('SUCCEEDED', 'FAILED', 'EXPIRED')),
	CONSTRAINT "payment_events_previous_status_ck" CHECK ("payment_events"."previous_status" IN ('PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED', 'CANCELLED')),
	CONSTRAINT "payment_events_new_status_ck" CHECK ("payment_events"."new_status" IS NULL OR "payment_events"."new_status" IN ('SUCCEEDED', 'FAILED', 'EXPIRED', 'CANCELLED')),
	CONSTRAINT "payment_events_currency_ck" CHECK ("payment_events"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
CREATE TABLE "shipment_events" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"shipment_id" varchar(32) NOT NULL,
	"provider" varchar(40) NOT NULL,
	"provider_event_id" varchar(200) NOT NULL,
	"status" varchar(24) NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"description" varchar(160) NOT NULL,
	"location" varchar(120),
	"previous_status" varchar(24) NOT NULL,
	"new_status" varchar(24),
	"processing_result" varchar(20) NOT NULL,
	"result_code" varchar(80),
	"actor_user_id" varchar(32),
	"source" varchar(24) NOT NULL,
	"payload_hash" char(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shipment_events_provider_ck" CHECK ("shipment_events"."provider" = 'mock-shipment'),
	CONSTRAINT "shipment_events_source_ck" CHECK ("shipment_events"."source" = 'ADMIN_MOCK'),
	CONSTRAINT "shipment_events_result_ck" CHECK ("shipment_events"."processing_result" IN ('APPLIED', 'REJECTED')),
	CONSTRAINT "shipment_events_previous_status_ck" CHECK ("shipment_events"."previous_status" IN ('CREATED', 'WAITING_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED')),
	CONSTRAINT "shipment_events_new_status_ck" CHECK ("shipment_events"."new_status" IS NULL OR "shipment_events"."new_status" IN ('CREATED', 'WAITING_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED')),
	CONSTRAINT "shipment_events_location_ck" CHECK ("shipment_events"."location" IS NULL OR "shipment_events"."location" LIKE 'MOCK: %'),
	CONSTRAINT "shipment_events_status_ck" CHECK ("shipment_events"."status" IN ('CREATED', 'WAITING_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED'))
);
--> statement-breakpoint
CREATE TABLE "shipments" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"order_id" varchar(32) NOT NULL,
	"provider" varchar(40) NOT NULL,
	"tracking_number" varchar(80) NOT NULL,
	"status" varchar(24) NOT NULL,
	"failure_reason" varchar(80),
	"picked_up_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shipments_provider_ck" CHECK ("shipments"."provider" = 'mock-shipment'),
	CONSTRAINT "shipments_status_ck" CHECK ("shipments"."status" IN ('CREATED', 'WAITING_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED'))
);
--> statement-breakpoint
ALTER TABLE "payments" DROP CONSTRAINT "payments_method_ck";--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "idempotency_key" varchar(160);--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "amount_minor_units" numeric(18, 0);--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "failure_reason" varchar(80);--> statement-breakpoint
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipment_events" ADD CONSTRAINT "shipment_events_shipment_id_shipments_id_fk" FOREIGN KEY ("shipment_id") REFERENCES "public"."shipments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipment_events" ADD CONSTRAINT "shipment_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_events_provider_event_uq" ON "payment_events" USING btree ("provider","provider_event_id");--> statement-breakpoint
CREATE INDEX "payment_events_payment_created_idx" ON "payment_events" USING btree ("payment_id","created_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "shipment_events_provider_event_uq" ON "shipment_events" USING btree ("provider","provider_event_id");--> statement-breakpoint
CREATE INDEX "shipment_events_shipment_occurred_idx" ON "shipment_events" USING btree ("shipment_id","occurred_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "shipments_order_uq" ON "shipments" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shipments_tracking_number_uq" ON "shipments" USING btree ("tracking_number");--> statement-breakpoint
CREATE INDEX "shipments_status_created_idx" ON "shipments" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_order_idempotency_key_uq" ON "payments" USING btree ("order_id","idempotency_key") WHERE "payments"."idempotency_key" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_mock_method_ck" CHECK ("payments"."method" <> 'MOCK_PAYMENT' OR ("payments"."provider" = 'mock-payment' AND "payments"."provider_reference" IS NOT NULL AND "payments"."amount_minor_units" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_minor_units_ck" CHECK ("payments"."amount_minor_units" IS NULL OR ("payments"."amount_minor_units" > 0 AND "payments"."currency" = 'VND' AND "payments"."amount_minor_units" = "payments"."amount"));--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_method_ck" CHECK ("payments"."method" IN ('COD', 'BANK_TRANSFER', 'ONLINE', 'MOCK_PAYMENT'));