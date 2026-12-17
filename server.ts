import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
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
    console.log(`QuickConnect CM Operations Console & Neon API listening on 0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start QuickConnect CM server:', err);
  process.exit(1);
});
