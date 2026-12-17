CREATE TABLE "runtime_platform_configs" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"app_url" text DEFAULT 'https://quickconnectcm.online' NOT NULL,
	"api_domain" text DEFAULT 'https://quickconnectcm.online/api' NOT NULL,
	"secondary_app_url" text DEFAULT 'https://quick-connect-cm-bmqv.vercel.app' NOT NULL,
	"secondary_api_domain" text DEFAULT 'https://quick-connect-cm-bmqv.vercel.app/api' NOT NULL,
	"android_package_name" text DEFAULT 'com.quickconnect.cm' NOT NULL,
	"android_sha256_cert_fingerprint" text DEFAULT '' NOT NULL,
	"database_url_encrypted" text DEFAULT '' NOT NULL,
	"database_url_unpooled_encrypted" text DEFAULT '' NOT NULL,
	"jwt_access_secret_encrypted" text DEFAULT '' NOT NULL,
	"jwt_refresh_secret_encrypted" text DEFAULT '' NOT NULL,
	"password_reset_secret_encrypted" text DEFAULT '' NOT NULL,
	"wg_agent_shared_secret_encrypted" text DEFAULT '' NOT NULL,
	"updated_by_user_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "runtime_platform_configs" ADD CONSTRAINT "runtime_platform_configs_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;