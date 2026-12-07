CREATE SCHEMA "accounts";
--> statement-breakpoint
CREATE SCHEMA "sign_in";
--> statement-breakpoint
CREATE TABLE "sign_in"."login_challenges" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"code_hash" text NOT NULL,
	"recipient" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"sends" integer DEFAULT 1 NOT NULL,
	"last_sent_at" text NOT NULL,
	"expires_at" text NOT NULL,
	"consumed_at" text,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sign_in"."sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"expires_at" text NOT NULL,
	"password_changed_at" text
);
--> statement-breakpoint
CREATE TABLE "sign_in"."sign_in_attempts" (
	"id" serial PRIMARY KEY NOT NULL,
	"email_hash" text NOT NULL,
	"address_hash" text NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sign_in"."trusted_devices" (
	"id" serial PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"user_id" integer NOT NULL,
	"expires_at" text NOT NULL,
	"password_changed_at" text
);
--> statement-breakpoint
CREATE TABLE "accounts"."users" (
	"id" serial PRIMARY KEY NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"password_hash" text,
	"password_changed_at" text,
	"last_sign_in_at" text,
	"created_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sign_in"."login_challenges" ADD CONSTRAINT "login_challenges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "accounts"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sign_in"."sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "accounts"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sign_in"."trusted_devices" ADD CONSTRAINT "trusted_devices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "accounts"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_login_challenges_user" ON "sign_in"."login_challenges" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_sessions_user" ON "sign_in"."sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_sign_in_attempts_email" ON "sign_in"."sign_in_attempts" USING btree ("email_hash","created_at");--> statement-breakpoint
CREATE INDEX "idx_sign_in_attempts_address" ON "sign_in"."sign_in_attempts" USING btree ("address_hash","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_trusted_devices" ON "sign_in"."trusted_devices" USING btree ("token_hash","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_users_email" ON "accounts"."users" USING btree ("email");