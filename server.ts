import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { sql } from 'drizzle-orm';
import { createApiApp } from './backend/src/app.js';
import { ensureSchemaMigrated, getDb, isNeonConfigured } from './backend/src/config/database.js';
import { sweepExpiredEntitlements } from './backend/src/services/subscriptionService.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer(): Promise<void> {
  const app = createApiApp(__dirname);
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Standalone Node runtime: enforce automatic plan expiration & expiring-soon email reminders every 5 minutes
  const sweepTimer = setInterval(() => {
    if (!isNeonConfigured()) return;
    void ensureSchemaMigrated(__dirname)
      .then(() => sweepExpiredEntitlements(getDb()))
      .catch((err) => {
        console.warn('Periodic expiration sweep skipped:', err instanceof Error ? err.message : err);
      });
  }, 5 * 60_000);
  sweepTimer.unref();

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`QC VPN Operations Console & Neon API listening on 0.0.0.0:${port}`);
    if (isNeonConfigured()) {
      void ensureSchemaMigrated(__dirname)
        .then(async () => {
          const db = getDb();
          await db.execute(sql`
            UPDATE "site_configs"
            SET
              "site_name" = CASE WHEN "site_name" = 'QuickConnect CM' THEN 'QC VPN' ELSE "site_name" END,
              "logo_url" = CASE WHEN "logo_url" = '/pwa-192x192.png' THEN '/icon.svg' ELSE "logo_url" END,
              "seo_og_image_url" = CASE
                WHEN "seo_og_image_url" LIKE '%hero_vpn_shield_1797512083562.jpg%' THEN 'https://quickconnectcm.online/og-image.jpg'
                ELSE "seo_og_image_url"
              END,
              "robots_txt_content" = CASE
                WHEN "robots_txt_content" NOT LIKE '%Mediapartners-Google%'
                THEN rtrim("robots_txt_content") || E'\n\nUser-agent: Mediapartners-Google\nAllow: /\n'
                ELSE "robots_txt_content"
              END,
              "seo_default_title" = CASE
                WHEN "seo_default_title" IN (
                  'QuickConnect CM — Secure WireGuard VPN & 500 GB Service Allowance',
                  'QC VPN — Secure WireGuard VPN & 500 GB Service Allowance'
                ) THEN 'QC VPN — Private WireGuard VPN for Cameroon & Mobile'
                ELSE replace("seo_default_title", 'QuickConnect CM', 'QC VPN')
              END,
              "seo_default_description" = CASE
                WHEN "seo_default_description" IN (
                  'Protect your privacy on MTN Cameroon, Orange Cameroon, and public Wi-Fi with QuickConnect CM WireGuard VPN and transparent 500 GB data packages.',
                  'Protect your privacy on MTN Cameroon, Orange Cameroon, and public Wi-Fi with QC VPN WireGuard VPN and transparent 500 GB data packages.'
                ) THEN 'Stay private on MTN Cameroon, Orange Cameroon, and Wi-Fi with QC VPN. Encrypted WireGuard, ad-blocking Data Saver, and honest 500 GB plans.'
                ELSE replace("seo_default_description", 'QuickConnect CM', 'QC VPN')
              END,
              "structured_data_org_name" = CASE WHEN "structured_data_org_name" = 'QuickConnect CM' THEN 'QC VPN' ELSE "structured_data_org_name" END,
              "hero_headline" = CASE
                WHEN "hero_headline" = 'Your Privacy. Your Connection. Your Freedom.' THEN 'Private, steady internet wherever you connect.'
                ELSE replace("hero_headline", 'QuickConnect CM', 'QC VPN')
              END,
              "hero_subheadline" = CASE
                WHEN "hero_subheadline" LIKE 'Experience secure, encrypted internet connections with %'
                THEN 'QC VPN encrypts your connection on MTN Cameroon, Orange Cameroon, and public Wi-Fi with fast WireGuard keys and built-in ad-blocking Data Saver.'
                ELSE replace("hero_subheadline", 'QuickConnect CM', 'QC VPN')
              END,
              "about_title" = CASE
                WHEN "about_title" = 'Engineered for Cameroon Mobile Networks & Transparent Privacy'
                THEN 'Built for real mobile networks in Cameroon'
                ELSE replace("about_title", 'QuickConnect CM', 'QC VPN')
              END,
              "about_body" = replace("about_body", 'QuickConnect CM', 'QC VPN'),
              "package_500_carrier_disclaimer" = replace("package_500_carrier_disclaimer", 'QuickConnect CM', 'QC VPN'),
              "android_privacy_disclosures" = replace("android_privacy_disclosures", 'QuickConnect CM', 'QC VPN'),
              "cookie_banner_text" = replace("cookie_banner_text", 'QuickConnect CM', 'QC VPN'),
              "adsense_disclosure_text" = replace("adsense_disclosure_text", 'QuickConnect CM', 'QC VPN'),
              "footer_summary" = replace("footer_summary", 'QuickConnect CM', 'QC VPN')
            WHERE "id" = 'default'
              AND (
                "site_name" = 'QuickConnect CM'
                OR "logo_url" = '/pwa-192x192.png'
                OR "seo_og_image_url" LIKE '%hero_vpn_shield_1797512083562.jpg%'
                OR "robots_txt_content" NOT LIKE '%Mediapartners-Google%'
                OR "seo_default_title" IN (
                  'QuickConnect CM — Secure WireGuard VPN & 500 GB Service Allowance',
                  'QC VPN — Secure WireGuard VPN & 500 GB Service Allowance'
                )
                OR "hero_headline" = 'Your Privacy. Your Connection. Your Freedom.'
                OR "hero_subheadline" LIKE 'Experience secure, encrypted internet connections with %'
                OR "about_title" = 'Engineered for Cameroon Mobile Networks & Transparent Privacy'
                OR "structured_data_org_name" = 'QuickConnect CM'
              )
          `);
          await db.execute(sql`
            UPDATE "data_addon_packages"
            SET "description" = replace("description", 'QuickConnect CM', 'QC VPN')
            WHERE "description" LIKE '%QuickConnect CM%'
          `);
          await db.execute(sql`
            UPDATE "notification_configs"
            SET "sender_name" = 'QC VPN Billing'
            WHERE "sender_name" = 'QuickConnect CM Billing'
          `);
        })
        .catch((err) => {
          console.warn('QC VPN brand normalization skipped:', err instanceof Error ? err.message : err);
        });
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start QC VPN server:', err);
  process.exit(1);
});
