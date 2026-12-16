import { Pool, neonConfig } from '@neondatabase/serverless';
import { drizzle, type NeonDatabase } from 'drizzle-orm/neon-serverless';
import { migrate } from 'drizzle-orm/neon-serverless/migrator';
import { sql } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';
import ws from 'ws';
import * as schema from '../database/schema/index.js';
import * as relations from '../database/relations.js';

const fullSchema = { ...schema, ...relations };

export type AppDatabase = NeonDatabase<typeof fullSchema>;

declare global {
  var _neonPool: Pool | undefined;
  var _neonDb: AppDatabase | undefined;
  var _neonMigratePromise: Promise<void> | undefined;
}

export function isServerlessRuntime(): boolean {
  return Boolean(
    process.env.VERCEL ||
      process.env.NETLIFY ||
      process.env.AWS_LAMBDA_FUNCTION_NAME,
  );
}

export function isNeonConfigured(): boolean {
  const url = process.env.DATABASE_URL?.trim();
  return Boolean(url && (url.startsWith('postgres://') || url.startsWith('postgresql://')));
}

export function getPool(): Pool {
  if (!isNeonConfigured()) {
    throw new Error('Neon DATABASE_URL is not configured.');
  }
  if (!globalThis._neonPool) {
    // Support both Node 22+ native WebSocket and Node 18/20 ws fallback for Vercel & Netlify
    neonConfig.webSocketConstructor =
      typeof WebSocket !== 'undefined' ? WebSocket : (ws as unknown as typeof WebSocket);
    globalThis._neonPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: isServerlessRuntime() ? 5 : 15,
      connectionTimeoutMillis: 10_000,
    });
    globalThis._neonPool.on('error', (err: unknown) => {
      console.error('Neon pool client error:', err);
    });
  }
  return globalThis._neonPool;
}

export function getDb(): AppDatabase {
  if (!globalThis._neonDb) {
    globalThis._neonDb = drizzle(getPool(), { schema: fullSchema });
  }
  return globalThis._neonDb;
}

/**
 * Idempotently applies pending Drizzle SQL migrations against Neon Cloud PostgreSQL.
 * Uses a process-wide lock so concurrent cold-start requests share one migration pass.
 */
export async function ensureSchemaMigrated(repoRootDir: string): Promise<void> {
  if (!isNeonConfigured()) return;
  if (!globalThis._neonMigratePromise) {
    const migrationsFolder = path.join(repoRootDir, 'backend/src/database/migrations');
    globalThis._neonMigratePromise = (async () => {
      if (!fs.existsSync(migrationsFolder)) {
        throw new Error(`Migrations folder missing at ${migrationsFolder}`);
      }
      await migrate(getDb(), { migrationsFolder });
    })().catch((err) => {
      globalThis._neonMigratePromise = undefined;
      throw err;
    });
  }
  return globalThis._neonMigratePromise;
}

/**
 * Bounded transient retry helper for read/idempotent Neon operations (never retries schema/constraint errors).
 */
export async function withNeonRetry<T>(
  operation: () => Promise<T>,
  maxAttempts = 3,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (err: unknown) {
      lastError = err;
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      const isTransient =
        code === '57P01' || code === '53300' || code === '08006' || code === '08001';
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      const backoffMs = 200 * attempt;
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }
  throw lastError;
}

export async function checkDatabaseHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  latencyMs: number;
  error?: string;
}> {
  if (!isNeonConfigured()) {
    return {
      configured: false,
      connected: false,
      latencyMs: -1,
      error: 'DATABASE_URL environment variable is not set.',
    };
  }
  const started = performance.now();
  try {
    const db = getDb();
    await db.execute(sql`SELECT 1 AS ok`);
    return {
      configured: true,
      connected: true,
      latencyMs: Math.round(performance.now() - started),
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      latencyMs: -1,
      error: err instanceof Error ? err.message : 'Neon connection failed',
    };
  }
}
