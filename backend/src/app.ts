import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import { eq } from 'drizzle-orm';
import helmet from 'helmet';
import { createApiV1Router } from './routes/apiV1.js';
import { getDb, isNeonConfigured } from './config/database.js';
import { siteConfigs } from './database/schema/index.js';
import { buildDynamicRobotsTxt, buildDynamicSitemapXml } from './routes/cmsAndUsageRoutes.js';
import {
  DEFAULT_PRIMARY_API_DOMAIN,
  DEFAULT_PRIMARY_APP_URL,
  DEFAULT_SECONDARY_API_DOMAIN,
  DEFAULT_SECONDARY_APP_URL,
  getEffectiveRuntimeSnapshotSafe,
  parseAndroidFingerprints,
} from './services/runtimeConfigService.js';

export function resolveRepoRootDir(fallbackDir = process.cwd()): string {
  const candidates = [fallbackDir, process.cwd(), path.resolve(fallbackDir, '../..')];
  for (const candidate of candidates) {
    if (
      fs.existsSync(path.join(candidate, 'backend')) ||
      fs.existsSync(path.join(candidate, 'docs'))
    ) {
      return candidate;
    }
  }
  return fallbackDir;
}

export function createApiApp(repoRootDir = resolveRepoRootDir()): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    compression({
      filter: (req, res) => {
        if (req.path.endsWith('/admin/stream')) {
          return false;
        }
        return compression.filter(req, res);
      },
    }),
  );
  app.use(express.json({ limit: '4mb' }));

  const envOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const staticAllowedOrigins = Array.from(
    new Set([
      'https://quickconnectcm.online',
      'https://www.quickconnectcm.online',
      'https://quick-connect-cm-bmqv.vercel.app',
      ...envOrigins,
    ]),
  );

  app.use(async (req, res, next) => {
    const origin = req.headers.origin;
    let allowedOrigins = staticAllowedOrigins;
    try {
      const snapshot = await getEffectiveRuntimeSnapshotSafe();
      allowedOrigins = Array.from(new Set([...staticAllowedOrigins, ...snapshot.supportedOrigins]));
    } catch {
      allowedOrigins = staticAllowedOrigins;
    }
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, X-API-Key, X-Cron-Secret, Idempotency-Key',
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Normalize Netlify function mount prefix when invoked directly or via redirect
  app.use((req, _res, next) => {
    if (req.url.startsWith('/.netlify/functions/api')) {
      const stripped = req.url.slice('/.netlify/functions/api'.length) || '/';
      if (
        stripped.startsWith('/.well-known/') ||
        stripped.startsWith('/api') ||
        stripped === '/sitemap.xml' ||
        stripped === '/robots.txt' ||
        stripped === '/ads.txt'
      ) {
        req.url = stripped;
      } else {
        req.url = `/api${stripped.startsWith('/') ? '' : '/'}${stripped}`;
      }
    }
    next();
  });

  // Google Play Store Trusted Web Activity (PWABuilder) Digital Asset Links
  app.get('/.well-known/assetlinks.json', async (_req, res) => {
    try {
      const snapshot = await getEffectiveRuntimeSnapshotSafe();
      const sha256Raw =
        snapshot.androidSha256CertFingerprint ||
        process.env.ANDROID_SHA256_CERT_FINGERPRINT?.trim() ||
        '';
      if (!sha256Raw) {
        res.status(404).json({
          error:
            'ANDROID_SHA256_CERT_FINGERPRINT is not configured yet. Configure it in Super Admin -> Config & Diagnostics or Vercel/Netlify environment variables.',
        });
        return;
      }
      let fingerprints: string[] = [];
      try {
        fingerprints = parseAndroidFingerprints(sha256Raw);
      } catch {
        fingerprints = sha256Raw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      }
      res.json([
        {
          relation: ['delegate_permission/common.handle_all_urls'],
          target: {
            namespace: 'android_app',
            package_name:
              snapshot.androidPackageName ||
              process.env.ANDROID_PACKAGE_NAME?.trim() ||
              'com.quickconnect.cm',
            sha256_cert_fingerprints: fingerprints,
          },
        },
      ]);
    } catch {
      res.status(404).json({ error: 'Digital Asset Links unavailable before setup.' });
    }
  });

  app.get('/sitemap.xml', async (_req, res) => {
    try {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      if (!isNeonConfigured()) {
        const snapshot = await getEffectiveRuntimeSnapshotSafe();
        const base = snapshot.appUrl || DEFAULT_PRIMARY_APP_URL;
        res.send(
          `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${base}/</loc></url></urlset>\n`,
        );
        return;
      }
      const xml = await buildDynamicSitemapXml(getDb());
      res.send(xml);
    } catch {
      res
        .status(200)
        .type('application/xml')
        .send(
          '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://quickconnectcm.online/</loc></url></urlset>\n',
        );
    }
  });

  app.get('/robots.txt', async (_req, res) => {
    try {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      if (!isNeonConfigured()) {
        const snapshot = await getEffectiveRuntimeSnapshotSafe();
        const base = snapshot.appUrl || DEFAULT_PRIMARY_APP_URL;
        res.send(
          `User-agent: *\nAllow: /\nDisallow: /api/v1/admin/\n\nUser-agent: Mediapartners-Google\nAllow: /\n\nSitemap: ${base}/sitemap.xml\n`,
        );
        return;
      }
      const txt = await buildDynamicRobotsTxt(getDb());
      res.send(txt);
    } catch {
      res
        .type('text/plain')
        .send('User-agent: *\nAllow: /\nDisallow: /api/v1/admin/\n\nUser-agent: Mediapartners-Google\nAllow: /\n');
    }
  });

  app.get('/ads.txt', async (_req, res) => {
    try {
      if (isNeonConfigured()) {
        const db = getDb();
        const [siteRow] = await db
          .select({ adsenseClientId: siteConfigs.adsenseClientId })
          .from(siteConfigs)
          .where(eq(siteConfigs.id, 'default'))
          .limit(1);
        const match = /^ca-pub-(\d{10,20})$/.exec((siteRow?.adsenseClientId || '').trim());
        if (match) {
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.send(`google.com, pub-${match[1]}, DIRECT, f08c47fec0942fa0\n`);
          return;
        }
      }
    } catch {
      // Fall back to static template if database lookup fails
    }

    const candidates = [
      path.join(repoRootDir, 'dist', 'ads.txt'),
      path.join(repoRootDir, 'public', 'ads.txt'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.sendFile(candidate);
        return;
      }
    }
    res
      .type('text/plain')
      .send(
        '# QC VPN AdSense authorization file.\n# Replace with your live Google AdSense line before enabling ads:\n# google.com, pub-XXXXXXXXXXXXXXXX, DIRECT, f08c47fec0942fa0\n',
      );
  });

  app.get('/api', async (req, res) => {
    const snapshot = await getEffectiveRuntimeSnapshotSafe();
    const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    let secondaryHost = '';
    try {
      secondaryHost = new URL(snapshot.secondaryAppUrl).host.toLowerCase();
    } catch {
      secondaryHost = '';
    }
    const useSecondary = Boolean(forwardedHost && secondaryHost && forwardedHost === secondaryHost);
    const activeFrontend = useSecondary ? snapshot.secondaryAppUrl : snapshot.appUrl;
    const activeApiBase = useSecondary ? snapshot.secondaryApiDomain : snapshot.apiDomain;

    res.json({
      service: 'quickconnect-cm-neon-api',
      frontend: activeFrontend,
      apiBase: activeApiBase,
      health: `${activeApiBase}/health`,
      versionedApi: `${activeApiBase}/v1`,
      appUrl: snapshot.appUrl,
      apiDomain: snapshot.apiDomain,
      secondaryAppUrl: snapshot.secondaryAppUrl,
      secondaryApiDomain: snapshot.secondaryApiDomain,
      supportedDomains: Array.from(
        new Set([
          snapshot.appUrl,
          snapshot.secondaryAppUrl,
          DEFAULT_PRIMARY_APP_URL,
          DEFAULT_SECONDARY_APP_URL,
        ]),
      ),
      supportedApiDomains: Array.from(
        new Set([
          snapshot.apiDomain,
          snapshot.secondaryApiDomain,
          DEFAULT_PRIMARY_API_DOMAIN,
          DEFAULT_SECONDARY_API_DOMAIN,
        ]),
      ),
    });
  });

  const apiV1 = createApiV1Router(repoRootDir);
  app.use('/api/v1', apiV1);
  app.use('/api', apiV1);
  app.use('/v1', apiV1);

  // Final defensive error middleware for serverless environments
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled API error:', err);
    if (res.headersSent) return;
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Internal server error',
    });
  });

  return app;
}

