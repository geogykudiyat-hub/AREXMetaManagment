CREATE SCHEMA "org";
--> statement-breakpoint
CREATE TABLE "org"."categories" (
	"id" text PRIMARY KEY NOT NULL,
	"institution_id" text NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "org"."centers" (
	"id" text PRIMARY KEY NOT NULL,
	"institution_id" text NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"city" text DEFAULT '' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "org"."institutions" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"short_name" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"gst_no" text DEFAULT '' NOT NULL,
	"logo" "bytea",
	"logo_type" text,
	"logo_hash" text,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "org"."staff_centers" (
	"user_id" integer NOT NULL,
	"center_id" text NOT NULL,
	"role" text NOT NULL,
	"added_by" integer,
	"added_at" text NOT NULL,
	CONSTRAINT "staff_centers_user_id_center_id_pk" PRIMARY KEY("user_id","center_id"),
	CONSTRAINT "ck_staff_centers_role" CHECK ("org"."staff_centers"."role" in ('manager', 'sales'))
);
--> statement-breakpoint
CREATE TABLE "org"."value_tiers" (
	"id" text PRIMARY KEY NOT NULL,
	"center_id" text NOT NULL,
	"label" text NOT NULL,
	"min_value" bigint NOT NULL,
	"updated_by" integer,
	"updated_at" text NOT NULL,
	CONSTRAINT "ck_value_tiers_min" CHECK ("org"."value_tiers"."min_value" >= 0)
);
--> statement-breakpoint
ALTER TABLE "accounts"."users" ADD COLUMN "institution_id" text;--> statement-breakpoint
ALTER TABLE "accounts"."users" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "accounts"."users" ADD COLUMN "must_change_password" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts"."users" ADD COLUMN "added_by" integer;--> statement-breakpoint
ALTER TABLE "org"."categories" ADD CONSTRAINT "categories_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "org"."institutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org"."centers" ADD CONSTRAINT "centers_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "org"."institutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org"."staff_centers" ADD CONSTRAINT "staff_centers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "accounts"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org"."staff_centers" ADD CONSTRAINT "staff_centers_center_id_centers_id_fk" FOREIGN KEY ("center_id") REFERENCES "org"."centers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org"."value_tiers" ADD CONSTRAINT "value_tiers_center_id_centers_id_fk" FOREIGN KEY ("center_id") REFERENCES "org"."centers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_categories_name" ON "org"."categories" USING btree ("institution_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "uq_centers_code" ON "org"."centers" USING btree ("institution_id",lower("code"));--> statement-breakpoint
CREATE INDEX "idx_staff_centers_center" ON "org"."staff_centers" USING btree ("center_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_value_tiers_label" ON "org"."value_tiers" USING btree ("center_id",lower("label"));--> statement-breakpoint
CREATE UNIQUE INDEX "uq_value_tiers_min" ON "org"."value_tiers" USING btree ("center_id","min_value");--> statement-breakpoint
ALTER TABLE "accounts"."users" ADD CONSTRAINT "fk_users_institution" FOREIGN KEY ("institution_id") REFERENCES "org"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_users_institution" ON "accounts"."users" USING btree ("institution_id");