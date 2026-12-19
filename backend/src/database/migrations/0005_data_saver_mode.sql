ALTER TABLE "vpn_settings" ADD COLUMN IF NOT EXISTS "data_saver_default_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_settings" ADD COLUMN IF NOT EXISTS "saver_keepalive_seconds" integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE "vpn_settings" ADD COLUMN IF NOT EXISTS "saver_mtu" integer DEFAULT 1280 NOT NULL;--> statement-breakpoint
ALTER TABLE "dns_settings" ADD COLUMN IF NOT EXISTS "block_ads_trackers_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "dns_settings" ADD COLUMN IF NOT EXISTS "adblock_dns_primary" text DEFAULT '94.140.14.14' NOT NULL;--> statement-breakpoint
ALTER TABLE "dns_settings" ADD COLUMN IF NOT EXISTS "adblock_dns_secondary" text DEFAULT '94.140.15.15' NOT NULL;
