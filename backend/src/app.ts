import express, { type Express } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import helmet from 'helmet';
import { createApiV1Router } from './routes/apiV1.js';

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
  const allowedOrigins = Array.from(
    new Set([
      'https://quickconnectcm.online',
      'https://www.quickconnectcm.online',
      ...envOrigins,
    ]),
  );

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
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
      if (stripped.startsWith('/.well-known/') || stripped.startsWith('/api')) {
        req.url = stripped;
      } else {
        req.url = `/api${stripped.startsWith('/') ? '' : '/'}${stripped}`;
      }
    }
    next();
  });

  // Google Play Store Trusted Web Activity (PWABuilder) Digital Asset Links
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const sha256 = process.env.ANDROID_SHA256_CERT_FINGERPRINT?.trim();
    if (!sha256) {
      res.status(404).json({
        error:
          'ANDROID_SHA256_CERT_FINGERPRINT is not configured yet. Add your Play App Signing SHA-256 certificate fingerprint in environment variables.',
      });
      return;
    }
    const fingerprints = sha256
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: process.env.ANDROID_PACKAGE_NAME?.trim() || 'com.quickconnect.cm',
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ]);
  });

  app.get('/api', (_req, res) => {
    res.json({
      service: 'quickconnect-cm-neon-api',
      frontend: 'https://quickconnectcm.online',
      apiBase: 'https://quickconnectcm.online/api',
      health: 'https://quickconnectcm.online/api/health',
      versionedApi: 'https://quickconnectcm.online/api/v1',
    });
  });

  const apiV1 = createApiV1Router(repoRootDir);
  app.use('/api/v1', apiV1);
  app.use('/api', apiV1);
  app.use('/v1', apiV1);

  return app;
}
