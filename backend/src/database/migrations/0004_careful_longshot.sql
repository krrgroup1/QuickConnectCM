CREATE TABLE IF NOT EXISTS "developer_api_entitlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"subscription_id" uuid,
	"plan_id" text,
	"status" text DEFAULT 'inactive' NOT NULL,
	"max_projects" integer DEFAULT 0 NOT NULL,
	"max_api_keys" integer DEFAULT 0 NOT NULL,
	"monthly_request_limit" integer DEFAULT 0 NOT NULL,
	"monthly_requests_used" integer DEFAULT 0 NOT NULL,
	"rate_limit_per_min" integer DEFAULT 60 NOT NULL,
	"allowed_scopes_csv" text DEFAULT '' NOT NULL,
	"usage_reset_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "developer_api_entitlements_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "dev_entitlements_status_chk" CHECK ("developer_api_entitlements"."status" IN ('enabled', 'expired', 'suspended', 'inactive'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "developer_api_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"environment" text DEFAULT 'live' NOT NULL,
	"public_key_id" text NOT NULL,
	"key_prefix" text NOT NULL,
	"secret_hash" text NOT NULL,
	"signing_secret_encrypted" text DEFAULT '' NOT NULL,
	"scopes_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"paused_reason" text,
	"last_used_at" timestamp with time zone,
	"request_count" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "developer_api_keys_public_key_id_unique" UNIQUE("public_key_id"),
	CONSTRAINT "developer_api_keys_secret_hash_unique" UNIQUE("secret_hash"),
	CONSTRAINT "dev_keys_env_chk" CHECK ("developer_api_keys"."environment" IN ('live', 'sandbox')),
	CONSTRAINT "dev_keys_status_chk" CHECK ("developer_api_keys"."status" IN ('active', 'paused_expired', 'revoked'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "developer_api_peers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"peer_id" uuid NOT NULL,
	"external_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "developer_api_peers_peer_id_unique" UNIQUE("peer_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "developer_api_usage_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"api_key_id" uuid,
	"endpoint" text NOT NULL,
	"method" text NOT NULL,
	"status_code" integer NOT NULL,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"ip_address" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "developer_projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"client_id" text NOT NULL,
	"webhook_secret_encrypted" text DEFAULT '' NOT NULL,
	"webhook_url" text DEFAULT '' NOT NULL,
	"allowed_origins_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "developer_projects_client_id_unique" UNIQUE("client_id"),
	CONSTRAINT "dev_projects_status_chk" CHECK ("developer_projects"."status" IN ('active', 'paused_expired', 'disabled'))
);
--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN IF NOT EXISTS "plan_category" text DEFAULT 'vpn_consumer' NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN IF NOT EXISTS "api_max_projects" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN IF NOT EXISTS "api_max_keys" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN IF NOT EXISTS "api_monthly_request_limit" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN IF NOT EXISTS "api_rate_limit_per_min" integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN IF NOT EXISTS "api_allowed_scopes_csv" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_subscriptions" ADD COLUMN IF NOT EXISTS "reminder_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_subscriptions" ADD COLUMN IF NOT EXISTS "expired_notice_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "runtime_platform_configs" ADD COLUMN IF NOT EXISTS "smtp_host" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "runtime_platform_configs" ADD COLUMN IF NOT EXISTS "smtp_port" integer DEFAULT 587 NOT NULL;--> statement-breakpoint
ALTER TABLE "runtime_platform_configs" ADD COLUMN IF NOT EXISTS "smtp_user" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "runtime_platform_configs" ADD COLUMN IF NOT EXISTS "smtp_from" text DEFAULT 'QuickConnect CM <no-reply@quickconnectcm.online>' NOT NULL;--> statement-breakpoint
ALTER TABLE "runtime_platform_configs" ADD COLUMN IF NOT EXISTS "smtp_password_encrypted" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "runtime_platform_configs" ADD COLUMN IF NOT EXISTS "resend_api_key_encrypted" text DEFAULT '' NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "developer_api_entitlements" ADD CONSTRAINT "developer_api_entitlements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "developer_api_entitlements" ADD CONSTRAINT "developer_api_entitlements_subscription_id_user_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."user_subscriptions"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "developer_api_entitlements" ADD CONSTRAINT "developer_api_entitlements_plan_id_subscription_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."subscription_plans"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "developer_api_keys" ADD CONSTRAINT "developer_api_keys_project_id_developer_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."developer_projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "developer_api_keys" ADD CONSTRAINT "developer_api_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "developer_api_peers" ADD CONSTRAINT "developer_api_peers_project_id_developer_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."developer_projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "developer_api_peers" ADD CONSTRAINT "developer_api_peers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "developer_api_peers" ADD CONSTRAINT "developer_api_peers_peer_id_wireguard_peers_id_fk" FOREIGN KEY ("peer_id") REFERENCES "public"."wireguard_peers"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "developer_api_usage_logs" ADD CONSTRAINT "developer_api_usage_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "developer_api_usage_logs" ADD CONSTRAINT "developer_api_usage_logs_project_id_developer_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."developer_projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "developer_api_usage_logs" ADD CONSTRAINT "developer_api_usage_logs_api_key_id_developer_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."developer_api_keys"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "developer_projects" ADD CONSTRAINT "developer_projects_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_dev_keys_user" ON "developer_api_keys" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_dev_keys_prefix" ON "developer_api_keys" USING btree ("key_prefix");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_dev_peers_project" ON "developer_api_peers" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_dev_usage_user_time" ON "developer_api_usage_logs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_dev_project_user_slug" ON "developer_projects" USING btree ("user_id","slug");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_dev_projects_user" ON "developer_projects" USING btree ("user_id");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "subscription_plans" ADD CONSTRAINT "sub_plans_category_chk" CHECK ("subscription_plans"."plan_category" IN ('vpn_consumer', 'developer_api', 'bundle'));
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;