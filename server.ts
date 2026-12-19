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
              "seo_default_title" = replace("seo_default_title", 'QuickConnect CM', 'QC VPN'),
              "seo_default_description" = replace("seo_default_description", 'QuickConnect CM', 'QC VPN'),
              "structured_data_org_name" = CASE WHEN "structured_data_org_name" = 'QuickConnect CM' THEN 'QC VPN' ELSE "structured_data_org_name" END,
              "hero_headline" = replace("hero_headline", 'QuickConnect CM', 'QC VPN'),
              "hero_subheadline" = replace("hero_subheadline", 'QuickConnect CM', 'QC VPN'),
              "about_title" = replace("about_title", 'QuickConnect CM', 'QC VPN'),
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
                OR "seo_default_title" LIKE '%QuickConnect CM%'
                OR "hero_subheadline" LIKE '%QuickConnect CM%'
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
