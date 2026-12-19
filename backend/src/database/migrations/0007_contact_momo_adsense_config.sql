ALTER TABLE "site_configs" ADD COLUMN IF NOT EXISTS "support_phone" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "site_configs" ADD COLUMN IF NOT EXISTS "support_whatsapp" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "site_configs" ADD COLUMN IF NOT EXISTS "momo_mtn_number" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "site_configs" ADD COLUMN IF NOT EXISTS "momo_mtn_account_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "site_configs" ADD COLUMN IF NOT EXISTS "momo_orange_number" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "site_configs" ADD COLUMN IF NOT EXISTS "momo_orange_account_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "site_configs" ADD COLUMN IF NOT EXISTS "momo_contact_instructions" text DEFAULT '' NOT NULL;
