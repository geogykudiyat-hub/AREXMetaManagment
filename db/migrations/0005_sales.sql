CREATE SCHEMA "sales";
--> statement-breakpoint
CREATE TABLE "sales"."customers" (
	"id" text PRIMARY KEY NOT NULL,
	"institution_id" text NOT NULL,
	"phone" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales"."purchases" (
	"id" text PRIMARY KEY NOT NULL,
	"customer_id" text NOT NULL,
	"center_id" text NOT NULL,
	"enquiry_id" text,
	"value" bigint NOT NULL,
	"categories" text[] NOT NULL,
	"source" text NOT NULL,
	"sold_by" integer,
	"bought_at" timestamp with time zone NOT NULL,
	"import_key" text,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_purchases_value" CHECK ("sales"."purchases"."value" > 0),
	CONSTRAINT "ck_purchases_source" CHECK ("sales"."purchases"."source" in ('ENQUIRY', 'WALK_IN', 'UPLOAD')),
	CONSTRAINT "ck_purchases_categories" CHECK (cardinality("sales"."purchases"."categories") > 0)
);
--> statement-breakpoint
ALTER TABLE "sales"."customers" ADD CONSTRAINT "customers_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "org"."institutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales"."purchases" ADD CONSTRAINT "purchases_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "sales"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales"."purchases" ADD CONSTRAINT "purchases_center_id_centers_id_fk" FOREIGN KEY ("center_id") REFERENCES "org"."centers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales"."purchases" ADD CONSTRAINT "purchases_sold_by_users_id_fk" FOREIGN KEY ("sold_by") REFERENCES "accounts"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_customers_phone" ON "sales"."customers" USING btree ("institution_id","phone");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_purchases_enquiry" ON "sales"."purchases" USING btree ("enquiry_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_purchases_import" ON "sales"."purchases" USING btree ("center_id","import_key");--> statement-breakpoint
CREATE INDEX "idx_purchases_center" ON "sales"."purchases" USING btree ("center_id","bought_at");--> statement-breakpoint
CREATE INDEX "idx_purchases_customer" ON "sales"."purchases" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "idx_purchases_sold_by" ON "sales"."purchases" USING btree ("sold_by");