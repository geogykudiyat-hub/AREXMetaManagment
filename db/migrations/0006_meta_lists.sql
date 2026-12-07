CREATE TABLE "sales"."meta_list_members" (
	"list_id" text NOT NULL,
	"phone_hash" text NOT NULL,
	"value" bigint,
	CONSTRAINT "meta_list_members_list_id_phone_hash_pk" PRIMARY KEY("list_id","phone_hash")
);
--> statement-breakpoint
CREATE TABLE "sales"."meta_lists" (
	"id" text PRIMARY KEY NOT NULL,
	"center_id" text NOT NULL,
	"kind" text NOT NULL,
	"tier_id" text,
	"enabled" boolean DEFAULT false NOT NULL,
	"meta_id" text,
	"sent" integer DEFAULT 0 NOT NULL,
	"synced_at" timestamp with time zone,
	"attempted_at" timestamp with time zone,
	"failed" boolean DEFAULT false NOT NULL,
	"note" text,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_meta_lists_kind" CHECK ("sales"."meta_lists"."kind" in ('TIER', 'VALUE'))
);
--> statement-breakpoint
ALTER TABLE "sales"."meta_list_members" ADD CONSTRAINT "meta_list_members_list_id_meta_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "sales"."meta_lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales"."meta_lists" ADD CONSTRAINT "meta_lists_center_id_centers_id_fk" FOREIGN KEY ("center_id") REFERENCES "org"."centers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales"."meta_lists" ADD CONSTRAINT "meta_lists_tier_id_value_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "org"."value_tiers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_meta_lists_tier" ON "sales"."meta_lists" USING btree ("center_id","tier_id") WHERE "sales"."meta_lists"."kind" = 'TIER' and "sales"."meta_lists"."tier_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_meta_lists_value" ON "sales"."meta_lists" USING btree ("center_id") WHERE "sales"."meta_lists"."kind" = 'VALUE';