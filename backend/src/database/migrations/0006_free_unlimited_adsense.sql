ALTER TABLE "site_configs" ADD COLUMN IF NOT EXISTS "free_unlimited_vpn_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "site_configs" ADD COLUMN IF NOT EXISTS "adsense_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "site_configs" ADD COLUMN IF NOT EXISTS "adsense_client_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "site_configs" ADD COLUMN IF NOT EXISTS "adsense_slot_header" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "site_configs" ADD COLUMN IF NOT EXISTS "adsense_slot_article" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "site_configs" ADD COLUMN IF NOT EXISTS "adsense_slot_footer" text DEFAULT '' NOT NULL;
