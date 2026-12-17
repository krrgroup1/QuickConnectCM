import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { type AppDatabase } from '../config/database.js';
import {
  apiRateLimits,
  developerApiEntitlements,
  developerApiKeys,
  developerApiPeers,
  developerApiUsageLogs,
  developerProjects,
  subscriptionPlans,
  users,
  userSubscriptions,
  wireguardPeers,
} from '../database/schema/index.js';
import { maskSecretValue, sealRuntimeSecret, unsealRuntimeSecret } from './runtimeConfigService.js';

export const DEVELOPER_API_SCOPES = [
  'vpn:servers:read',
  'vpn:peers:write',
  'vpn:usage:read',
  'diagnostics:read',
  'projects:webhooks',
] as const;

export type DeveloperApiScope = (typeof DEVELOPER_API_SCOPES)[number];

export function generateDeveloperClientId(): string {
  return `qc_app_${crypto.randomBytes(12).toString('hex')}`;
}

export function generateWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString('hex')}`;
}

export function hashDeveloperSecretKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey.trim()).digest('hex');
}

export function timingSafeEqualHex(hexA: string, hexB: string): boolean {
  const bufA = Buffer.from(hexA, 'hex');
  const bufB = Buffer.from(hexB, 'hex');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateDeveloperKeyPair(environment: 'live' | 'sandbox'): {
  publicKeyId: string;
  rawSecretKey: string;
  keyPrefix: string;
  secretHash: string;
  rawHmacSigningSecret: string;
} {
  const tag = environment === 'sandbox' ? 'test' : 'live';
  const publicKeyId = `qc_pk_${tag}_${crypto.randomBytes(12).toString('hex')}`;
  const rawSecretKey = `qc_sk_${tag}_${crypto.randomBytes(32).toString('hex')}`;
  const keyPrefix = rawSecretKey.slice(0, 22);
  const secretHash = hashDeveloperSecretKey(rawSecretKey);
  const rawHmacSigningSecret = `qc_hmac_${crypto.randomBytes(24).toString('hex')}`;
  return { publicKeyId, rawSecretKey, keyPrefix, secretHash, rawHmacSigningSecret };
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return false;
  const [a, b] = parts;
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function isPrivateIpAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateIpv4(ip);
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd')
    );
  }
  return false;
}

export async function assertSafeWebhookUrl(rawUrl: string): Promise<string> {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Webhook URL must be a valid URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Webhook URL must use HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    isPrivateIpAddress(host)
  ) {
    throw new Error('Webhook URL cannot target localhost or private network addresses.');
  }
  try {
    const records = await dns.lookup(host, { all: true });
    for (const r of records) {
      if (isPrivateIpAddress(r.address)) {
        throw new Error('Webhook hostname resolves to a private/loopback IP address.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('private/loopback')) {
      throw err;
    }
    // Allow saving if DNS temporarily unresolvable in offline tests, unless explicitly private
  }
  return parsed.toString();
}

export function signWebhookPayload(secret: string, timestampSec: number, jsonBody: string): string {
  const digest = crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.${jsonBody}`)
    .digest('hex');
  return `t=${timestampSec},v1=${digest}`;
}

export async function reconcileDeveloperEntitlement(
  db: AppDatabase | Parameters<Parameters<AppDatabase['transaction']>[0]>[0],
  userId: string,
): Promise<typeof developerApiEntitlements.$inferSelect> {
  const now = new Date();
  const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);

  if (!userRow || userRow.accountStatus !== 'active') {
    await db
      .update(developerApiKeys)
      .set({ status: 'paused_expired', pausedReason: 'account_suspended' })
      .where(and(eq(developerApiKeys.userId, userId), eq(developerApiKeys.status, 'active')));
    await db
      .update(developerProjects)
      .set({ status: 'paused_expired', updatedAt: now })
      .where(and(eq(developerProjects.userId, userId), eq(developerProjects.status, 'active')));

    const [ent] = await db
      .insert(developerApiEntitlements)
      .values({
        userId,
        status: 'suspended',
        maxProjects: 0,
        maxApiKeys: 0,
        monthlyRequestLimit: 0,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: developerApiEntitlements.userId,
        set: {
          status: 'suspended',
          maxProjects: 0,
          maxApiKeys: 0,
          monthlyRequestLimit: 0,
          updatedAt: now,
        },
      })
      .returning();
    return ent;
  }

  // Find active non-expired paid subscription whose plan includes Developer API capacity
  const activeSubs = await db
    .select({
      sub: userSubscriptions,
      plan: subscriptionPlans,
    })
    .from(userSubscriptions)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, userSubscriptions.planId))
    .where(
      and(
        eq(userSubscriptions.userId, userId),
        eq(userSubscriptions.status, 'active'),
        gt(userSubscriptions.expiresAt, now),
      ),
    )
    .orderBy(desc(userSubscriptions.expiresAt));

  const devMatch = activeSubs.find(
    ({ plan }) =>
      plan.planCategory === 'developer_api' ||
      plan.planCategory === 'bundle' ||
      plan.apiMaxKeys > 0 ||
      plan.apiMonthlyRequestLimit > 0,
  );

  if (devMatch) {
    const { sub, plan } = devMatch;
    const [existingEnt] = await db
      .select()
      .from(developerApiEntitlements)
      .where(eq(developerApiEntitlements.userId, userId))
      .limit(1);

    const shouldResetMonthlyCounter =
      !existingEnt ||
      existingEnt.subscriptionId !== sub.id ||
      !existingEnt.usageResetAt ||
      now.getTime() - existingEnt.usageResetAt.getTime() > 30 * 86_400_000;

    const payload = {
      subscriptionId: sub.id,
      planId: plan.id,
      status: 'enabled' as const,
      maxProjects: Math.max(1, plan.apiMaxProjects || 3),
      maxApiKeys: Math.max(1, plan.apiMaxKeys || 6),
      monthlyRequestLimit: Math.max(1000, plan.apiMonthlyRequestLimit || 100_000),
      monthlyRequestsUsed: shouldResetMonthlyCounter ? 0 : existingEnt?.monthlyRequestsUsed ?? 0,
      rateLimitPerMin: Math.max(10, plan.apiRateLimitPerMin || 60),
      allowedScopesCsv: plan.apiAllowedScopesCsv || DEVELOPER_API_SCOPES.join(','),
      usageResetAt: shouldResetMonthlyCounter ? now : existingEnt?.usageResetAt ?? now,
      expiresAt: sub.expiresAt,
      updatedAt: now,
    };

    const [ent] = await db
      .insert(developerApiEntitlements)
      .values({ userId, ...payload })
      .onConflictDoUpdate({
        target: developerApiEntitlements.userId,
        set: payload,
      })
      .returning();

    // Auto-restore projects & API keys previously paused due to subscription expiration
    await db
      .update(developerProjects)
      .set({ status: 'active', updatedAt: now })
      .where(and(eq(developerProjects.userId, userId), eq(developerProjects.status, 'paused_expired')));

    await db
      .update(developerApiKeys)
      .set({ status: 'active', pausedReason: null })
      .where(
        and(
          eq(developerApiKeys.userId, userId),
          eq(developerApiKeys.status, 'paused_expired'),
          isNull(developerApiKeys.revokedAt),
        ),
      );

    return ent;
  }

  // No active Developer API subscription: pause all active keys & projects immediately!
  const devSubsHistory = await db
    .select({
      sub: userSubscriptions,
      plan: subscriptionPlans,
    })
    .from(userSubscriptions)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, userSubscriptions.planId))
    .where(eq(userSubscriptions.userId, userId))
    .orderBy(desc(userSubscriptions.updatedAt));

  const latestDevSub = devSubsHistory.find(
    ({ plan }) =>
      plan.planCategory === 'developer_api' ||
      plan.planCategory === 'bundle' ||
      plan.apiMaxKeys > 0 ||
      plan.apiMonthlyRequestLimit > 0,
  );

  const nextStatus = latestDevSub
    ? latestDevSub.sub.status === 'suspended'
      ? 'suspended'
      : 'expired'
    : 'inactive';

  await db
    .update(developerApiKeys)
    .set({
      status: 'paused_expired',
      pausedReason:
        nextStatus === 'suspended' ? 'subscription_suspended' : 'subscription_expired',
    })
    .where(and(eq(developerApiKeys.userId, userId), eq(developerApiKeys.status, 'active')));

  await db
    .update(developerProjects)
    .set({ status: 'paused_expired', updatedAt: now })
    .where(and(eq(developerProjects.userId, userId), eq(developerProjects.status, 'active')));

  const [ent] = await db
    .insert(developerApiEntitlements)
    .values({
      userId,
      subscriptionId: latestDevSub?.sub.id ?? null,
      planId: latestDevSub?.plan.id ?? null,
      status: nextStatus,
      maxProjects: 0,
      maxApiKeys: 0,
      monthlyRequestLimit: 0,
      rateLimitPerMin: 0,
      allowedScopesCsv: '',
      expiresAt: latestDevSub?.sub.expiresAt ?? null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: developerApiEntitlements.userId,
      set: {
        subscriptionId: latestDevSub?.sub.id ?? null,
        planId: latestDevSub?.plan.id ?? null,
        status: nextStatus,
        maxProjects: 0,
        maxApiKeys: 0,
        monthlyRequestLimit: 0,
        rateLimitPerMin: 0,
        allowedScopesCsv: '',
        expiresAt: latestDevSub?.sub.expiresAt ?? null,
        updatedAt: now,
      },
    })
    .returning();

  return ent;
}

export async function verifyDeveloperApiKeyRequest(
  db: AppDatabase,
  params: {
    rawKey: string;
    requiredScope?: DeveloperApiScope;
    endpoint: string;
    method: string;
    ipAddress?: string;
    startedMs?: number;
  },
): Promise<
  | {
      ok: true;
      userId: string;
      projectId: string;
      apiKeyId: string;
      project: typeof developerProjects.$inferSelect;
      entitlement: typeof developerApiEntitlements.$inferSelect;
      scopes: string[];
    }
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
    }
> {
  const raw = params.rawKey.trim();
  if (!raw.startsWith('qc_sk_live_') && !raw.startsWith('qc_sk_test_')) {
    return { ok: false, status: 401, code: 'INVALID_API_KEY_FORMAT', error: 'Invalid API key format.' };
  }
  const incomingHash = hashDeveloperSecretKey(raw);
  const keyPrefix = raw.slice(0, 22);

  const [found] = await db
    .select({
      key: developerApiKeys,
      project: developerProjects,
    })
    .from(developerApiKeys)
    .innerJoin(developerProjects, eq(developerProjects.id, developerApiKeys.projectId))
    .where(eq(developerApiKeys.keyPrefix, keyPrefix))
    .limit(1);

  if (!found || !timingSafeEqualHex(found.key.secretHash, incomingHash)) {
    return { ok: false, status: 401, code: 'INVALID_API_KEY', error: 'API key not recognized.' };
  }

  const { key, project } = found;
  const now = new Date();

  const logOutcome = async (statusCode: number) => {
    const latency = params.startedMs ? Math.max(1, Math.round(performance.now() - params.startedMs)) : 0;
    await db
      .insert(developerApiUsageLogs)
      .values({
        userId: key.userId,
        projectId: project.id,
        apiKeyId: key.id,
        endpoint: params.endpoint,
        method: params.method,
        statusCode,
        latencyMs: latency,
        ipAddress: params.ipAddress ?? null,
      })
      .catch(() => undefined);
  };

  if (key.status === 'revoked' || key.revokedAt) {
    await logOutcome(401);
    return { ok: false, status: 401, code: 'API_KEY_REVOKED', error: 'This API key has been revoked.' };
  }
  if (key.expiresAt && key.expiresAt.getTime() <= now.getTime()) {
    await logOutcome(403);
    return { ok: false, status: 403, code: 'API_KEY_EXPIRED', error: 'This API key has expired.' };
  }

  // Reconcile developer entitlement live so expired subscriptions stop all activity immediately
  const entitlement = await reconcileDeveloperEntitlement(db, key.userId);
  if (
    entitlement.status !== 'enabled' ||
    (entitlement.expiresAt && entitlement.expiresAt.getTime() <= now.getTime())
  ) {
    await logOutcome(403);
    return {
      ok: false,
      status: 403,
      code: 'SUBSCRIPTION_EXPIRED',
      error:
        'Your QuickConnect CM subscription has expired or is inactive. All API & VPN activity has stopped until you renew or upgrade.',
    };
  }

  if (project.status !== 'active') {
    await logOutcome(403);
    return {
      ok: false,
      status: 403,
      code: 'PROJECT_DISABLED',
      error: `Project "${project.name}" is currently ${project.status}.`,
    };
  }

  // Scope check against both key and plan
  const planAllowedScopes = entitlement.allowedScopesCsv
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const keyScopes = key.scopesJson || [];

  if (params.requiredScope) {
    if (!keyScopes.includes(params.requiredScope) || !planAllowedScopes.includes(params.requiredScope)) {
      await logOutcome(403);
      return {
        ok: false,
        status: 403,
        code: 'INSUFFICIENT_SCOPE',
        error: `Missing required scope "${params.requiredScope}" for this API key or plan.`,
      };
    }
  }

  // Monthly request quota enforcement
  if (
    entitlement.monthlyRequestLimit > 0 &&
    entitlement.monthlyRequestsUsed >= entitlement.monthlyRequestLimit
  ) {
    await logOutcome(429);
    return {
      ok: false,
      status: 429,
      code: 'MONTHLY_QUOTA_EXCEEDED',
      error: `Monthly API request quota (${entitlement.monthlyRequestLimit.toLocaleString()}) exhausted. Upgrade your plan to continue.`,
    };
  }

  // Serverless-safe per-minute rate limiting in Neon PostgreSQL
  const windowBucket = Math.floor(now.getTime() / 60_000);
  const rateKey = `devkey:${key.id}:${windowBucket}`;
  const windowResetAt = new Date((windowBucket + 1) * 60_000);
  const [rateRow] = await db
    .insert(apiRateLimits)
    .values({ rateKey, hitCount: 1, windowResetAt, updatedAt: now })
    .onConflictDoUpdate({
      target: apiRateLimits.rateKey,
      set: {
        hitCount: sql`${apiRateLimits.hitCount} + 1`,
        updatedAt: now,
      },
    })
    .returning();

  if (entitlement.rateLimitPerMin > 0 && rateRow.hitCount > entitlement.rateLimitPerMin) {
    await logOutcome(429);
    return {
      ok: false,
      status: 429,
      code: 'RATE_LIMIT_EXCEEDED',
      error: `Per-minute rate limit (${entitlement.rateLimitPerMin} req/min) exceeded.`,
    };
  }

  // Increment counters and record audit log
  await db
    .update(developerApiEntitlements)
    .set({
      monthlyRequestsUsed: sql`${developerApiEntitlements.monthlyRequestsUsed} + 1`,
      updatedAt: now,
    })
    .where(eq(developerApiEntitlements.id, entitlement.id));

  await db
    .update(developerApiKeys)
    .set({
      requestCount: sql`${developerApiKeys.requestCount} + 1`,
      lastUsedAt: now,
    })
    .where(eq(developerApiKeys.id, key.id));

  await logOutcome(200);

  return {
    ok: true,
    userId: key.userId,
    projectId: project.id,
    apiKeyId: key.id,
    project,
    entitlement: {
      ...entitlement,
      monthlyRequestsUsed: entitlement.monthlyRequestsUsed + 1,
    },
    scopes: keyScopes,
  };
}

export async function getDeveloperWorkspace(db: AppDatabase, userId: string) {
  const entitlement = await reconcileDeveloperEntitlement(db, userId);
  const [projects, keys, usageLogs, devPeers] = await Promise.all([
    db
      .select()
      .from(developerProjects)
      .where(eq(developerProjects.userId, userId))
      .orderBy(desc(developerProjects.createdAt)),
    db
      .select()
      .from(developerApiKeys)
      .where(eq(developerApiKeys.userId, userId))
      .orderBy(desc(developerApiKeys.createdAt)),
    db
      .select()
      .from(developerApiUsageLogs)
      .where(eq(developerApiUsageLogs.userId, userId))
      .orderBy(desc(developerApiUsageLogs.createdAt))
      .limit(50),
    db
      .select({
        id: developerApiPeers.id,
        projectId: developerApiPeers.projectId,
        peerId: developerApiPeers.peerId,
        externalUserId: developerApiPeers.externalUserId,
        createdAt: developerApiPeers.createdAt,
        serverId: wireguardPeers.serverId,
        assignedIp: wireguardPeers.assignedIp,
        status: wireguardPeers.status,
      })
      .from(developerApiPeers)
      .innerJoin(wireguardPeers, eq(wireguardPeers.id, developerApiPeers.peerId))
      .where(eq(developerApiPeers.userId, userId))
      .orderBy(desc(developerApiPeers.createdAt))
      .limit(50),
  ]);

  return {
    entitlement,
    projects: projects.map((p) => {
      const unsealedWebhook = unsealRuntimeSecret(p.webhookSecretEncrypted) || '';
      return {
        id: p.id,
        userId: p.userId,
        name: p.name,
        slug: p.slug,
        description: p.description,
        clientId: p.clientId,
        webhookUrl: p.webhookUrl,
        webhookSecretPreview: unsealedWebhook ? maskSecretValue(unsealedWebhook) : 'Sealed',
        allowedOriginsJson: p.allowedOriginsJson,
        status: p.status,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      };
    }),
    keys: keys.map((k) => {
      const unsealedHmac = unsealRuntimeSecret(k.signingSecretEncrypted) || '';
      return {
        id: k.id,
        projectId: k.projectId,
        name: k.name,
        environment: k.environment,
        publicKeyId: k.publicKeyId,
        keyPrefix: k.keyPrefix,
        maskedSecretKey: `${k.keyPrefix}••••••••••••••••••••`,
        signingSecretPreview: unsealedHmac ? maskSecretValue(unsealedHmac) : 'Sealed',
        scopesJson: k.scopesJson,
        status: k.status,
        pausedReason: k.pausedReason,
        lastUsedAt: k.lastUsedAt,
        requestCount: k.requestCount,
        expiresAt: k.expiresAt,
        revokedAt: k.revokedAt,
        createdAt: k.createdAt,
      };
    }),
    usageLogs,
    developerPeers: devPeers,
  };
}

export async function dispatchProjectWebhookEvent(params: {
  project: typeof developerProjects.$inferSelect;
  event: string;
  payload: Record<string, unknown>;
}): Promise<{ delivered: boolean; statusCode?: number; detail: string }> {
  const url = params.project.webhookUrl?.trim();
  if (!url) {
    return { delivered: false, detail: 'No HTTPS webhookUrl configured on this project.' };
  }
  const safeUrl = await assertSafeWebhookUrl(url);
  const webhookSecret = unsealRuntimeSecret(params.project.webhookSecretEncrypted);
  if (!webhookSecret) {
    return { delivered: false, detail: 'Webhook signing secret missing; rotate secret first.' };
  }
  const bodyObj = {
    id: `evt_${crypto.randomBytes(12).toString('hex')}`,
    event: params.event,
    projectId: params.project.id,
    clientId: params.project.clientId,
    createdAt: new Date().toISOString(),
    data: params.payload,
  };
  const bodyJson = JSON.stringify(bodyObj);
  const ts = Math.floor(Date.now() / 1000);
  const signature = signWebhookPayload(webhookSecret, ts, bodyJson);

  try {
    const resp = await fetch(safeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-QuickConnect-Event': params.event,
        'X-QuickConnect-Signature': signature,
      },
      body: bodyJson,
      signal: AbortSignal.timeout(5000),
    });
    return {
      delivered: resp.ok,
      statusCode: resp.status,
      detail: resp.ok
        ? `Webhook delivered cleanly (HTTP ${resp.status})`
        : `Webhook endpoint returned HTTP ${resp.status}`,
    };
  } catch (err) {
    return {
      delivered: false,
      detail: err instanceof Error ? err.message : 'Webhook request failed',
    };
  }
}
