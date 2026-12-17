CREATE TABLE "data_addon_packages" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"extra_data_gb" integer NOT NULL,
	"price_xaf" integer DEFAULT 0 NOT NULL,
	"validity_days" integer DEFAULT 30 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"display_order" integer DEFAULT 10 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "data_addon_packages_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "usage_sync_checkpoints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"peer_id" uuid NOT NULL,
	"server_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"subscription_id" uuid,
	"last_raw_rx_bytes" bigint DEFAULT 0 NOT NULL,
	"last_raw_tx_bytes" bigint DEFAULT 0 NOT NULL,
	"cumulative_delta_rx_bytes" bigint DEFAULT 0 NOT NULL,
	"cumulative_delta_tx_bytes" bigint DEFAULT 0 NOT NULL,
	"last_idempotency_key" text,
	"last_synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_sync_checkpoints_peer_id_unique" UNIQUE("peer_id")
);
--> statement-breakpoint
CREATE TABLE "blog_articles" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"excerpt" text NOT NULL,
	"content_markdown" text NOT NULL,
	"category" text DEFAULT 'VPN Security' NOT NULL,
	"author_name" text DEFAULT 'QuickConnect CM Engineering Team' NOT NULL,
	"cover_image_url" text DEFAULT '/src/assets/images/article_wireguard_crypto_1797512085510.jpg' NOT NULL,
	"image_alt_text" text DEFAULT 'QuickConnect CM WireGuard encryption illustration' NOT NULL,
	"meta_title" text NOT NULL,
	"meta_description" text NOT NULL,
	"canonical_path" text NOT NULL,
	"internal_links_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reading_minutes" integer DEFAULT 5 NOT NULL,
	"published" boolean DEFAULT true NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blog_articles_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "contact_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"carrier" text DEFAULT '' NOT NULL,
	"subject" text NOT NULL,
	"message" text NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"admin_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_configs" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"site_name" text DEFAULT 'QuickConnect CM' NOT NULL,
	"tagline" text DEFAULT 'Encrypted WireGuard VPN for Cameroon & Beyond' NOT NULL,
	"logo_url" text DEFAULT '/pwa-192x192.png' NOT NULL,
	"announcement_enabled" boolean DEFAULT false NOT NULL,
	"announcement_text" text DEFAULT '' NOT NULL,
	"announcement_link" text DEFAULT '' NOT NULL,
	"hero_headline" text DEFAULT 'Your Privacy. Your Connection. Your Freedom.' NOT NULL,
	"hero_subheadline" text DEFAULT 'Experience secure, encrypted internet connections with QuickConnect CM. Protect your traffic on mobile networks and public Wi-Fi with reliable WireGuard technology.' NOT NULL,
	"hero_primary_cta" text DEFAULT 'Get Started' NOT NULL,
	"hero_secondary_cta" text DEFAULT 'Download Android App' NOT NULL,
	"hero_tertiary_cta" text DEFAULT 'Explore Plans' NOT NULL,
	"hero_image_url" text DEFAULT '/src/assets/images/hero_vpn_shield_1797512083562.jpg' NOT NULL,
	"hero_video_url" text DEFAULT '' NOT NULL,
	"package_500_title" text DEFAULT '500 GB Service Allowance Package' NOT NULL,
	"package500_subtitle" text DEFAULT 'Transparent VPN tunnel quota enforced directly by QuickConnect CM infrastructure' NOT NULL,
	"package_500_description" text DEFAULT 'Our 500 GB service package allocates up to 500 GB of encrypted WireGuard traffic across authorized QuickConnect CM servers during your subscription period. Real upload and download consumption is metered directly on our WireGuard nodes and synchronized to your account dashboard.' NOT NULL,
	"package_500_fair_use_summary" text DEFAULT 'Subject to configurable fair-use policies to preserve low latency for all Cameroon and global subscribers. Automated alerts notify you at 75%, 90%, and 100% of your subscription allowance.' NOT NULL,
	"package_500_carrier_disclaimer" text DEFAULT 'Important transparency notice: A 500 GB QuickConnect CM allowance governs traffic carried through our VPN servers. It does not convert a 50 MB MTN Cameroon or Orange Cameroon mobile data bundle into 500 GB of free operator connectivity—standard mobile operator or Wi-Fi data charges remain applicable unless a separate sponsored-data agreement exists.' NOT NULL,
	"about_title" text DEFAULT 'Engineered for Cameroon Mobile Networks & Transparent Privacy' NOT NULL,
	"about_body" text DEFAULT 'QuickConnect CM is operated with a clear engineering separation between account governance and encrypted WireGuard packet routing. Every cryptographic private key is generated on-device inside Android Hardware Keystore and never touches our cloud database. Connection optimizations such as configurable MTU and keepalive intervals keep sessions resilient across MTN Cameroon, Orange Cameroon, and public Wi-Fi hotspots.' NOT NULL,
	"features_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"how_it_works_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"security_highlights_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"faqs_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"navigation_items_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"contact_email" text DEFAULT 'support@quickconnectcm.online' NOT NULL,
	"support_hours" text DEFAULT 'Monday – Saturday, 08:00 – 20:00 WAT' NOT NULL,
	"contact_location" text DEFAULT 'Douala, Cameroon' NOT NULL,
	"social_links_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"footer_summary" text DEFAULT 'QuickConnect CM provides WireGuard VPN security, transparent data allowances, and honest local billing across Cameroon and global endpoints.' NOT NULL,
	"android_app_version" text DEFAULT '1.0.0' NOT NULL,
	"android_apk_download_url" text DEFAULT '/android/README.md' NOT NULL,
	"android_play_store_url" text DEFAULT '' NOT NULL,
	"android_update_notes" text DEFAULT 'Includes verified tunnel padlock indicator, real-time 500 GB usage sync, and MTN/Orange Cameroon handover resilience.' NOT NULL,
	"android_min_sdk" integer DEFAULT 26 NOT NULL,
	"android_privacy_disclosures" text DEFAULT 'QuickConnect CM uses Android VpnService exclusively to establish an encrypted WireGuard tunnel to authorized servers. We do not log destination websites or DNS queries.' NOT NULL,
	"android_data_safety_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"privacy_policy_body" text DEFAULT '' NOT NULL,
	"terms_body" text DEFAULT '' NOT NULL,
	"refund_policy_body" text DEFAULT '' NOT NULL,
	"subscription_policy_body" text DEFAULT '' NOT NULL,
	"acceptable_use_policy_body" text DEFAULT '' NOT NULL,
	"cookie_policy_body" text DEFAULT '' NOT NULL,
	"cookie_consent_enabled" boolean DEFAULT true NOT NULL,
	"cookie_banner_text" text DEFAULT 'We use essential session cookies and optional privacy-respecting analytics/advertising disclosures. Review our Cookie Policy anytime.' NOT NULL,
	"adsense_disclosure_text" text DEFAULT 'Editorial content on QuickConnect CM may display Google AdSense advertisements in compliance with Google Publisher Policies. Paid VPN traffic and tunnel sessions are never injected with ads.' NOT NULL,
	"data_retention_days" integer DEFAULT 90 NOT NULL,
	"seo_default_title" text DEFAULT 'QuickConnect CM — Secure WireGuard VPN & 500 GB Service Allowance' NOT NULL,
	"seo_default_description" text DEFAULT 'Protect your privacy on MTN Cameroon, Orange Cameroon, and public Wi-Fi with QuickConnect CM WireGuard VPN and transparent 500 GB data packages.' NOT NULL,
	"seo_canonical_base_url" text DEFAULT 'https://quickconnectcm.online' NOT NULL,
	"seo_og_image_url" text DEFAULT 'https://quickconnectcm.online/src/assets/images/hero_vpn_shield_1797512083562.jpg' NOT NULL,
	"robots_txt_content" text DEFAULT 'User-agent: *
Allow: /
Disallow: /api/v1/admin/
Sitemap: https://quickconnectcm.online/sitemap.xml
' NOT NULL,
	"sitemap_enabled" boolean DEFAULT true NOT NULL,
	"structured_data_org_name" text DEFAULT 'QuickConnect CM' NOT NULL,
	"page_seo_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "upload_quota_gb" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "download_quota_gb" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "daily_quota_gb" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "weekly_quota_gb" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "rollover_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "throttle_on_quota_mbps" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "fair_use_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_plans" ADD COLUMN "is_addon" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_entitlements" ADD COLUMN "used_bytes_total" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_entitlements" ADD COLUMN "used_bytes_upload" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_entitlements" ADD COLUMN "used_bytes_download" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_entitlements" ADD COLUMN "bonus_data_gb" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_entitlements" ADD COLUMN "rollover_bytes" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_entitlements" ADD COLUMN "quota_enforcement_mode" text DEFAULT 'hard_cap' NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_entitlements" ADD COLUMN "throttled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_entitlements" ADD COLUMN "throttle_limit_mbps" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_entitlements" ADD COLUMN "last_threshold_notified_pct" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_entitlements" ADD COLUMN "usage_reset_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "data_usage_records" ADD COLUMN "subscription_id" uuid;--> statement-breakpoint
ALTER TABLE "data_usage_records" ADD COLUMN "sync_source" text DEFAULT 'vps_agent' NOT NULL;--> statement-breakpoint
ALTER TABLE "data_usage_records" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "data_policies" ADD COLUMN "default_package_quota_gb" integer DEFAULT 500 NOT NULL;--> statement-breakpoint
ALTER TABLE "data_policies" ADD COLUMN "usage_warning_thresholds_csv" text DEFAULT '75,90,100' NOT NULL;--> statement-breakpoint
ALTER TABLE "data_policies" ADD COLUMN "fair_use_daily_cap_gb" integer DEFAULT 50 NOT NULL;--> statement-breakpoint
ALTER TABLE "data_policies" ADD COLUMN "throttle_speed_mbps" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "data_policies" ADD COLUMN "default_rollover_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "data_policies" ADD COLUMN "usage_reset_period" text DEFAULT 'billing_cycle' NOT NULL;--> statement-breakpoint
ALTER TABLE "data_policies" ADD COLUMN "extra_data_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_settings" ADD COLUMN "endpoint_selection_policy" text DEFAULT 'lowest_latency' NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_settings" ADD COLUMN "auto_failover_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_settings" ADD COLUMN "connection_timeout_ms" integer DEFAULT 8000 NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_settings" ADD COLUMN "max_reconnect_attempts" integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_settings" ADD COLUMN "network_change_detection" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_settings" ADD COLUMN "udp_connectivity_check" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "usage_sync_checkpoints" ADD CONSTRAINT "usage_sync_checkpoints_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_usage_sync_user" ON "usage_sync_checkpoints" USING btree ("user_id","last_synced_at");--> statement-breakpoint
CREATE INDEX "idx_blog_articles_pub" ON "blog_articles" USING btree ("published","published_at");--> statement-breakpoint
CREATE INDEX "idx_blog_articles_cat" ON "blog_articles" USING btree ("category");--> statement-breakpoint
CREATE INDEX "idx_contact_messages_status" ON "contact_messages" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "data_usage_records" ADD CONSTRAINT "data_usage_records_idempotency_key_unique" UNIQUE("idempotency_key");