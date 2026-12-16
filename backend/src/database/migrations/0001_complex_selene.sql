CREATE TABLE "fx_exchange_rates" (
	"id" text PRIMARY KEY NOT NULL,
	"base_currency" text NOT NULL,
	"quote_currency" text NOT NULL,
	"rate" numeric(14, 6) NOT NULL,
	"updated_by_user_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_configs" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"email_enabled" boolean DEFAULT true NOT NULL,
	"sms_enabled" boolean DEFAULT false NOT NULL,
	"in_app_enabled" boolean DEFAULT true NOT NULL,
	"sender_name" text DEFAULT 'QuickConnect CM Billing' NOT NULL,
	"sender_email" text DEFAULT 'no-reply@quickconnectcm.online' NOT NULL,
	"sms_webhook_url" text DEFAULT '' NOT NULL,
	"trial_expiring_days_before" integer DEFAULT 2 NOT NULL,
	"subscription_expiring_days_before" integer DEFAULT 3 NOT NULL,
	"templates_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_methods" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"provider_code" text NOT NULL,
	"account_holder_name" text DEFAULT '' NOT NULL,
	"registered_number" text DEFAULT '' NOT NULL,
	"country_availability" text DEFAULT 'CM' NOT NULL,
	"supported_currencies_csv" text DEFAULT 'XAF' NOT NULL,
	"instructions" text DEFAULT '' NOT NULL,
	"international_instructions" text DEFAULT '' NOT NULL,
	"reference_requirements" text DEFAULT '' NOT NULL,
	"receipt_required" boolean DEFAULT true NOT NULL,
	"min_amount" integer DEFAULT 0 NOT NULL,
	"max_amount" integer DEFAULT 10000000 NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"display_order" integer DEFAULT 10 NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256_hash" text NOT NULL,
	"content_base64" text NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"plan_id" text NOT NULL,
	"subscription_id" uuid,
	"payment_method_id" text NOT NULL,
	"amount" integer NOT NULL,
	"currency" text DEFAULT 'XAF' NOT NULL,
	"expected_amount_xaf" integer DEFAULT 0 NOT NULL,
	"fx_rate_used" numeric(14, 6) DEFAULT '1.000000' NOT NULL,
	"transaction_reference" text NOT NULL,
	"sender_number" text NOT NULL,
	"payment_date" timestamp with time zone NOT NULL,
	"user_notes" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"verification_notes" text,
	"rejection_reason" text,
	"additional_evidence_prompt" text,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pay_submissions_status_chk" CHECK ("payment_submissions"."status" IN ('pending', 'under_review', 'additional_evidence_requested', 'approved', 'rejected')),
	CONSTRAINT "pay_submissions_amount_chk" CHECK ("payment_submissions"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "subscription_approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subscription_id" uuid NOT NULL,
	"submission_id" uuid,
	"approved_by_user_id" uuid,
	"decision" text NOT NULL,
	"verification_notes" text,
	"provisioning_status" text DEFAULT 'pending' NOT NULL,
	"provisioning_detail" text,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sub_approvals_decision_chk" CHECK ("subscription_approvals"."decision" IN ('approved', 'rejected', 'evidence_requested')),
	CONSTRAINT "sub_approvals_prov_chk" CHECK ("subscription_approvals"."provisioning_status" IN ('pending', 'provisioned', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "subscription_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid,
	"actor_email" text NOT NULL,
	"actor_role" text NOT NULL,
	"target_user_id" uuid,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"before_state" jsonb,
	"after_state" jsonb,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscription_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"channel" text DEFAULT 'in_app' NOT NULL,
	"delivery_status" text DEFAULT 'delivered' NOT NULL,
	"metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sub_notif_channel_chk" CHECK ("subscription_notifications"."channel" IN ('in_app', 'email', 'sms'))
);
--> statement-breakpoint
CREATE TABLE "subscription_tiers" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"service_standard" text DEFAULT 'Medium' NOT NULL,
	"tier_rank" integer DEFAULT 1 NOT NULL,
	"max_bandwidth_mbps" integer DEFAULT 50 NOT NULL,
	"server_priority" integer DEFAULT 50 NOT NULL,
	"connection_capacity" integer DEFAULT 2 NOT NULL,
	"max_devices" integer DEFAULT 2 NOT NULL,
	"allowed_server_tiers_csv" text DEFAULT 'free,premium' NOT NULL,
	"allowed_location_ids_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"allowed_protocols_csv" text DEFAULT 'wireguard' NOT NULL,
	"network_allocation" text DEFAULT 'shared' NOT NULL,
	"congestion_policy" text DEFAULT 'standard_fair_queue' NOT NULL,
	"features_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"display_order" integer DEFAULT 10 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_tiers_slug_unique" UNIQUE("slug"),
	CONSTRAINT "sub_tiers_standard_chk" CHECK ("subscription_tiers"."service_standard" IN ('Low', 'Medium', 'High', 'Very High', 'Extra High')),
	CONSTRAINT "sub_tiers_rank_chk" CHECK ("subscription_tiers"."tier_rank" >= 1)
);
--> statement-breakpoint
CREATE TABLE "vpn_entitlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"source_type" text DEFAULT 'free_tier' NOT NULL,
	"source_id" text,
	"plan_id" text,
	"tier_id" text,
	"status" text DEFAULT 'enabled' NOT NULL,
	"max_devices" integer DEFAULT 1 NOT NULL,
	"max_connections" integer DEFAULT 1 NOT NULL,
	"bandwidth_limit_mbps" integer DEFAULT 20 NOT NULL,
	"data_quota_gb" integer DEFAULT 5 NOT NULL,
	"unlimited_bandwidth" boolean DEFAULT false NOT NULL,
	"unlimited_data" boolean DEFAULT false NOT NULL,
	"priority_level" integer DEFAULT 10 NOT NULL,
	"allowed_server_tiers_csv" text DEFAULT 'free' NOT NULL,
	"allowed_location_ids_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"allowed_protocols_csv" text DEFAULT 'wireguard' NOT NULL,
	"expires_at" timestamp with time zone,
	"last_provisioned_at" timestamp with time zone,
	"last_synced_at" timestamp with time zone,
	"provisioning_error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vpn_entitlements_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "vpn_entitlements_source_chk" CHECK ("vpn_entitlements"."source_type" IN ('paid_subscription', 'free_trial', 'free_tier', 'admin_grant', 'none')),
	CONSTRAINT "vpn_entitlements_status_chk" CHECK ("vpn_entitlements"."status" IN ('enabled', 'pending_provisioning', 'provisioning_failed', 'expired', 'suspended', 'cancelled', 'disabled'))
);
--> statement-breakpoint
ALTER TABLE "premium_trials" DROP CONSTRAINT "premium_trials_status_chk";--> statement-breakpoint
ALTER TABLE "subscription_plans" DROP CONSTRAINT "sub_plans_code_chk";--> statement-breakpoint
ALTER TABLE "user_subscriptions" DROP CONSTRAINT "user_subs_status_chk";--> statement-breakpoint
ALTER TABLE "app_settings" ALTER COLUMN "api_domain" SET DEFAULT 'https://quickconnectcm.online/api';--> statement-breakpoint
ALTER TABLE "app_settings" ALTER COLUMN "trial_duration_days" SET DEFAULT 7;--> statement-breakpoint
ALTER TABLE "app_settings" ALTER COLUMN "min_trial_eligibility_mb" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "premium_trials" ADD COLUMN "duration_days" integer DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "premium_trials" ADD COLUMN "tier_id" text;--> statement-breakpoint
ALTER TABLE "premium_trials" ADD COLUMN "extended_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "premium_trials" ADD COLUMN "revoked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "premium_trials" ADD COLUMN "revoked_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "premium_trials" ADD COLUMN "revoke_reason" text;--> statement-breakpoint
ALTER TABLE "premium_trials" ADD COLUMN "reminder_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "premium_trials" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "billing_period" text DEFAULT 'monthly' NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "tier_id" text;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "price_usd_cents" integer;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "price_eur_cents" integer;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "promotional_price_xaf" integer;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "promotional_label" text;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "promotional_ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "max_simultaneous_connections" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "unlimited_bandwidth" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "unlimited_data" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "priority_level" integer DEFAULT 50 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "allowed_location_ids_json" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "allowed_protocols_csv" text DEFAULT 'wireguard' NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "allowed_server_tiers_csv" text DEFAULT 'free,premium' NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "features_json" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "support_level" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "visibility" text DEFAULT 'public' NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "trial_eligible" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "auto_expire" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "archived" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "display_order" integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "user_subscriptions" ADD COLUMN "tier_id" text;--> statement-breakpoint
ALTER TABLE "user_subscriptions" ADD COLUMN "currency" text DEFAULT 'XAF' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_subscriptions" ADD COLUMN "amount_paid" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user_subscriptions" ADD COLUMN "approved_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "user_subscriptions" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_subscriptions" ADD COLUMN "suspended_reason" text;--> statement-breakpoint
ALTER TABLE "user_subscriptions" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_subscriptions" ADD COLUMN "auto_expire" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "user_subscriptions" ADD COLUMN "renewed_from_subscription_id" uuid;--> statement-breakpoint
ALTER TABLE "user_subscriptions" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "trials_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "trial_tier_id" text DEFAULT 'tier_advanced' NOT NULL;--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "trial_max_devices" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "trial_data_quota_gb" integer DEFAULT 25 NOT NULL;--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "trial_bandwidth_mbps" integer DEFAULT 150 NOT NULL;--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "trial_features_csv" text DEFAULT 'full_locations,priority_routing,leak_protection' NOT NULL;--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "trial_enforce_device_fingerprint" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "trial_expiring_notice_hours" integer DEFAULT 48 NOT NULL;--> statement-breakpoint
ALTER TABLE "fx_exchange_rates" ADD CONSTRAINT "fx_exchange_rates_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_submission_id_payment_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."payment_submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD CONSTRAINT "payment_submissions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD CONSTRAINT "payment_submissions_plan_id_subscription_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."subscription_plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD CONSTRAINT "payment_submissions_subscription_id_user_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."user_subscriptions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD CONSTRAINT "payment_submissions_payment_method_id_payment_methods_id_fk" FOREIGN KEY ("payment_method_id") REFERENCES "public"."payment_methods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_submissions" ADD CONSTRAINT "payment_submissions_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_approvals" ADD CONSTRAINT "subscription_approvals_subscription_id_user_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."user_subscriptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_approvals" ADD CONSTRAINT "subscription_approvals_submission_id_payment_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."payment_submissions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_approvals" ADD CONSTRAINT "subscription_approvals_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_audit_logs" ADD CONSTRAINT "subscription_audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_audit_logs" ADD CONSTRAINT "subscription_audit_logs_target_user_id_users_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_notifications" ADD CONSTRAINT "subscription_notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vpn_entitlements" ADD CONSTRAINT "vpn_entitlements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vpn_entitlements" ADD CONSTRAINT "vpn_entitlements_plan_id_subscription_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."subscription_plans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vpn_entitlements" ADD CONSTRAINT "vpn_entitlements_tier_id_subscription_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."subscription_tiers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_pay_receipts_submission" ON "payment_receipts" USING btree ("submission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_active_pay_sub_ref" ON "payment_submissions" USING btree (lower("transaction_reference")) WHERE "payment_submissions"."status" <> 'rejected';--> statement-breakpoint
CREATE INDEX "idx_pay_submissions_user" ON "payment_submissions" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_pay_submissions_status" ON "payment_submissions" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "idx_sub_approvals_sub" ON "subscription_approvals" USING btree ("subscription_id");--> statement-breakpoint
CREATE INDEX "idx_sub_audit_created" ON "subscription_audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_sub_audit_target" ON "subscription_audit_logs" USING btree ("target_user_id");--> statement-breakpoint
CREATE INDEX "idx_sub_notif_user" ON "subscription_notifications" USING btree ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "premium_trials" ADD CONSTRAINT "premium_trials_tier_id_subscription_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."subscription_tiers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "premium_trials" ADD CONSTRAINT "premium_trials_revoked_by_user_id_users_id_fk" FOREIGN KEY ("revoked_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD CONSTRAINT "subscription_plans_tier_id_subscription_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."subscription_tiers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_subscriptions" ADD CONSTRAINT "user_subscriptions_tier_id_subscription_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."subscription_tiers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_subscriptions" ADD CONSTRAINT "user_subscriptions_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_user_subs_expires" ON "user_subscriptions" USING btree ("status","expires_at");--> statement-breakpoint
ALTER TABLE "premium_trials" ADD CONSTRAINT "premium_trials_status_chk" CHECK ("premium_trials"."status" IN ('active', 'expired', 'converted', 'revoked'));--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD CONSTRAINT "sub_plans_period_chk" CHECK ("subscription_plans"."billing_period" IN ('daily', 'weekly', 'monthly', 'quarterly', 'annually', 'custom'));--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD CONSTRAINT "sub_plans_visibility_chk" CHECK ("subscription_plans"."visibility" IN ('public', 'hidden', 'internal'));--> statement-breakpoint
ALTER TABLE "user_subscriptions" ADD CONSTRAINT "user_subs_status_chk" CHECK ("user_subscriptions"."status" IN ('pending_payment', 'payment_submitted', 'under_review', 'payment_rejected', 'approved', 'active', 'expired', 'suspended', 'cancelled'));