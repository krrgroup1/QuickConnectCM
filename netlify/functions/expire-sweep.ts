import { ensureSchemaMigrated, getDb, isNeonConfigured } from '../../backend/src/config/database.js';
import { sweepExpiredEntitlements } from '../../backend/src/services/subscriptionService.js';

// Netlify Scheduled Function (v2) — runs hourly to enforce automatic plan expirations and email alerts
export const config = {
  schedule: '@hourly',
};

export default async function handler(): Promise<Response> {
  if (!isNeonConfigured()) {
    return new Response(JSON.stringify({ ok: false, error: 'Neon DATABASE_URL not configured' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  await ensureSchemaMigrated(process.cwd());
  const summary = await sweepExpiredEntitlements(getDb());
  return new Response(JSON.stringify({ ok: true, timestamp: new Date().toISOString(), ...summary }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}
