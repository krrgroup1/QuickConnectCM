import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { checkDatabaseHealth, ensureSchemaMigrated, getDb, isNeonConfigured, isServerlessRuntime, withNeonRetry } from '../config/database.js';
import {
  adminAuditLogs,
  adminUsers,
  appSettings,
  blogArticles,
  carrierSettings,
  contactMessages,
  dataAddonPackages,
  dataPolicies,
  dnsSettings,
  fxExchangeRates,
  paymentMethods,
  paymentProviders,
  paymentSubmissions,
  paymentTransactions,
  paymentWebhooks,
  premiumTrials,
  refreshTokens,
  securityEvents,
  siteConfigs,
  subscriptionPlans,
  subscriptionTiers,
  supportTickets,
  trialActivations,
  trialEligibility,
  userDevices,
  userProfiles,
  users,
  userSessions,
  userSubscriptions,
  userVerifications,
  vpnEntitlements,
  vpnServerHealth,
  vpnServerLocations,
  vpnServers,
  vpnSettings,
  wireguardPeerAllocations,
  wireguardPeerEvents,
  wireguardPeers,
} from '../database/schema/index.js';
import { seedBaselineReferenceData } from '../database/seed.js';
import {
  type AuthenticatedRequest,
  createVerificationToken,
  hasAnyAdminUser,
  hashOpaqueToken,
  hashPasswordArgon2id,
  isJwtConfigured,
  issueSessionTokens,
  registerSubscriberAccount,
  requireAdmin,
  requireAuth,
  requireNeon,
  requireSuperAdmin,
  rotateRefreshToken,
  verifyPasswordArgon2id,
} from '../auth/authService.js';
import {
  allocateNextIpv4FromCidr,
  fetchVpsWgStatus,
  isValidWireGuardPublicKey,
  renderClientTunnelConfig,
  syncPeerWithVpsAgent,
} from '../wireguard/wgManager.js';
import {
  activateFreeTrialForUser,
  computeRemainingClock,
  ensureBillingDefaultsSeeded,
  reconcileUserEntitlement,
  sweepExpiredEntitlements,
  writeSubscriptionAudit,
} from '../services/subscriptionService.js';
import {
  checkUserAllowanceBeforeConnect,
  computeUsageSummary,
  recordIdempotentWireGuardTraffic,
  updatePlanEntitlementQuotaSettings,
} from '../services/usageService.js';
import {
  type SecretConfigKey,
  getAdminRuntimeConfigView,
  getEffectiveRuntimeSnapshotSafe,
  rotateRuntimeSecret,
  testNeonConnectionUrl,
  updateRuntimePlatformConfig,
} from '../services/runtimeConfigService.js';
import { attachBillingRoutes } from './billingRoutes.js';
import { attachCmsAndUsageRoutes } from './cmsAndUsageRoutes.js';
import { attachDeveloperRoutes } from './developerRoutes.js';

function isPrivateOrLoopbackHost(host: string): boolean {
  const lower = host.trim().toLowerCase();
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.startsWith('10.') ||
    lower.startsWith('192.168.') ||
    lower.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(lower) ||
    lower.endsWith('.internal') ||
    lower.endsWith('.local')
  );
}

export function probeTcpEndpoint(
  host: string,
  port: number,
  timeoutMs = 3000,
): Promise<{ reachable: boolean; latencyMs: number; message: string }> {
  return new Promise((resolve) => {
    const started = performance.now();
    const socket = new net.Socket();
    let settled = false;
    const finish = (reachable: boolean, message: string, latencyOverride?: number) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      const elapsed = Math.round(performance.now() - started);
      resolve({
        reachable,
        latencyMs: latencyOverride !== undefined ? latencyOverride : elapsed,
        message,
      });
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true, `TCP connection established to ${host}:${port}`));
    socket.once('timeout', () => finish(false, `Timeout after ${timeoutMs} ms probing ${host}:${port}`, -1));
    socket.once('error', (err: NodeJS.ErrnoException) =>
      finish(false, err.code ? `${err.code}: ${err.message}` : err.message, -1),
    );
    try {
      socket.connect(port, host);
    } catch (err) {
      finish(false, err instanceof Error ? err.message : 'Socket error', -1);
    }
  });
}

const registerSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(10).max(128),
  displayName: z.string().min(1).max(80),
  deviceFingerprint: z.string().min(8).max(128),
  deviceModel: z.string().min(2).max(80),
  androidSdk: z.number().int().min(24).max(40),
  appVersion: z.string().min(3).max(24),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  deviceFingerprint: z.string().min(4).max(128).optional(),
});

const peerRequestSchema = z.object({
  serverId: z.string().regex(/^[a-zA-Z0-9_-]{2,64}$/),
  deviceFingerprint: z.string().min(8).max(128),
  clientPublicKey: z.string().refine(isValidWireGuardPublicKey, 'Invalid Curve25519 WireGuard public key'),
  dataSaverEnabled: z.boolean().optional(),
});

export function createApiV1Router(repoRootDir: string): express.Router {
  const router = express.Router();
  const getClientIpKey = (req: Request): string => {
    const fwd = req.headers['x-forwarded-for'];
    const forwardedIp = Array.isArray(fwd)
      ? fwd[0]
      : typeof fwd === 'string'
      ? fwd.split(',')[0]?.trim()
      : '';
    const nfIp = req.headers['x-nf-client-connection-ip'];
    const netlifyIp = Array.isArray(nfIp) ? nfIp[0] : nfIp;
    const rawIp = req.ip || netlifyIp || forwardedIp;
    return rawIp ? ipKeyGenerator(rawIp) : 'unknown-client';
  };
  const apiLimiter = rateLimit({
    windowMs: 60_000,
    max: 120,
    standardHeaders: true,
    keyGenerator: getClientIpKey,
    validate: { trustProxy: false, xForwardedForHeader: false, ip: false },
  });
  const authLimiter = rateLimit({
    windowMs: 60_000,
    max: 25,
    standardHeaders: true,
    keyGenerator: getClientIpKey,
    validate: { trustProxy: false, xForwardedForHeader: false, ip: false },
  });
  router.use(apiLimiter);

  // Ensure additive Drizzle migrations (e.g. 0001-0003), runtime secrets & baseline seed once per cold start
  router.use(async (req: Request, _res: Response, next) => {
    if (req.path === '/health' || !isNeonConfigured()) {
      next();
      return;
    }
    try {
      await ensureSchemaMigrated(repoRootDir);
      await ensureBillingDefaultsSeeded();
      await getEffectiveRuntimeSnapshotSafe();
    } catch {
      // Handled explicitly by downstream bootstrap-status or DB-backed routes
    }
    next();
  });

  // --- System Health & Bootstrap Status ---
  router.get('/health', async (_req: Request, res: Response) => {
    const [dbHealth, runtimeSnapshot] = await Promise.all([
      checkDatabaseHealth(),
      getEffectiveRuntimeSnapshotSafe(),
    ]);
    const runtime = process.env.VERCEL
      ? 'vercel'
      : process.env.NETLIFY
      ? 'netlify'
      : 'node';
    res.json({
      status: dbHealth.connected ? 'ok' : dbHealth.configured ? 'degraded' : 'setup_required',
      service: 'quickconnect-cm-neon-api',
      runtime,
      database: 'neon-postgresql',
      neonDriver: '@neondatabase/serverless',
      neonConfigured: dbHealth.configured,
      neonConnected: dbHealth.connected,
      neonLatencyMs: dbHealth.latencyMs,
      neonError: dbHealth.error ?? null,
      jwtConfigured: isJwtConfigured(),
      appUrl: runtimeSnapshot.appUrl,
      apiDomain: runtimeSnapshot.apiDomain,
      supportedDomains: [runtimeSnapshot.appUrl, runtimeSnapshot.secondaryAppUrl],
      uptimeSeconds: Math.floor(process.uptime()),
      memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/auth/bootstrap-status', async (_req: Request, res: Response) => {
    if (!isNeonConfigured()) {
      res.json({ neonConfigured: false, adminExists: false });
      return;
    }
    try {
      await ensureSchemaMigrated(repoRootDir);
      await ensureBillingDefaultsSeeded();
      const adminExists = await hasAnyAdminUser();
      res.json({ neonConfigured: true, adminExists });
    } catch (err) {
      res.status(503).json({
        neonConfigured: true,
        adminExists: false,
        migrationsRequired: true,
        error: err instanceof Error ? err.message : 'Schema check failed; run db:migrate',
      });
    }
  });

  // First-run admin bootstrap (strictly locks itself once any active admin exists in Neon)
  router.post('/auth/bootstrap-admin', authLimiter, async (req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const parsed = z
      .object({
        email: z.string().email().max(160),
        password: z.string().min(10).max(128),
        displayName: z.string().min(2).max(80),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email, displayName, and 10+ char password required.' });
      return;
    }
    try {
      await ensureSchemaMigrated(repoRootDir);
      await seedBaselineReferenceData();
      const db = getDb();
      const passwordHash = await hashPasswordArgon2id(parsed.data.password);
      const email = parsed.data.email.trim().toLowerCase();

      const created = await db.transaction(async (tx) => {
        const countRes = await tx.execute(
          sql`SELECT COUNT(*)::int AS cnt FROM admin_users WHERE active = TRUE`,
        );
        const existingAdmins = Number((countRes.rows[0] as { cnt?: number } | undefined)?.cnt || 0);
        if (existingAdmins > 0) {
          return null;
        }
        const [u] = await tx
          .insert(users)
          .values({
            email,
            passwordHash,
            role: 'super_admin',
            accountStatus: 'active',
            emailVerified: true,
          })
          .returning({ id: users.id, email: users.email, role: users.role });

        await tx.insert(userProfiles).values({
          userId: u.id,
          displayName: parsed.data.displayName.trim(),
        });
        await tx.insert(adminUsers).values({
          userId: u.id,
          roleId: 'super_admin',
          active: true,
        });
        await tx.insert(adminAuditLogs).values({
          actorUserId: u.id,
          actorEmail: u.email,
          action: 'ADMIN_BOOTSTRAPPED',
          targetType: 'admin_users',
          targetId: u.id,
          detail: { email: u.email },
        });
        return u;
      });

      if (!created) {
        res.status(409).json({ error: 'Administrator already claimed. Sign in instead.' });
        return;
      }

      const tokens = await issueSessionTokens({
        userId: created.id,
        email: created.email,
        role: 'super_admin',
        userAgent: req.headers['user-agent'] ?? null,
      });
      res.status(201).json({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        user: { id: created.id, email: created.email, role: created.role },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Admin bootstrap failed' });
    }
  });

  // --- Auth Routes ---
  router.post('/auth/register', authLimiter, async (req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }
    try {
      const { user, deviceId } = await registerSubscriberAccount({
        ...parsed.data,
        ipAddress: req.ip,
      });
      await createVerificationToken(user.id, 'email_verify', 60);
      const tokens = await issueSessionTokens({
        userId: user.id,
        email: user.email,
        role: 'subscriber',
        deviceId,
        userAgent: req.headers['user-agent'] ?? null,
      });
      res.status(201).json({
        userId: user.id,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      });
    } catch {
      res.status(409).json({ error: 'Account could not be registered' });
    }
  });

  router.post('/auth/login', authLimiter, async (req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid credentials payload' });
      return;
    }
    const db = getDb();
    const email = parsed.data.email.trim().toLowerCase();
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user || !(await verifyPasswordArgon2id(user.passwordHash, parsed.data.password))) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }
    if (user.accountStatus !== 'active') {
      res.status(403).json({ error: 'Account is suspended' });
      return;
    }

    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
    const tokens = await issueSessionTokens({
      userId: user.id,
      email: user.email,
      role: user.role as 'subscriber' | 'admin' | 'super_admin',
      userAgent: req.headers['user-agent'] ?? null,
    });
    res.json({
      userId: user.id,
      email: user.email,
      role: user.role,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    });
  });

  router.post('/auth/refresh', authLimiter, async (req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const rawRefresh = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : '';
    if (!rawRefresh) {
      res.status(400).json({ error: 'Missing refreshToken' });
      return;
    }
    const rotated = await rotateRefreshToken(rawRefresh);
    if (!rotated) {
      res.status(401).json({ error: 'Invalid or expired refresh token' });
      return;
    }
    res.json({ accessToken: rotated.accessToken, refreshToken: rotated.refreshToken });
  });

  router.post('/auth/logout', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.userId, req.auth!.sub), isNull(refreshTokens.revokedAt)));
    if (req.auth?.sessionId) {
      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(eq(userSessions.id, req.auth.sessionId));
    }
    res.json({ ok: true });
  });

  router.post('/auth/forgot-password', authLimiter, async (req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email) {
      res.status(400).json({ error: 'Email is required' });
      return;
    }
    const db = getDb();
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (user) {
      await createVerificationToken(user.id, 'password_reset', 30);
      await db.insert(securityEvents).values({
        userId: user.id,
        eventType: 'PASSWORD_RESET_REQUESTED',
        ipAddress: req.ip ?? null,
        detail: `Reset requested for ${email}`,
      });
    }
    // Always return generic acceptance to prevent account enumeration
    res.json({ ok: true, message: 'If the account exists, reset instructions have been queued.' });
  });

  router.post('/auth/reset-password', authLimiter, async (req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const parsed = z
      .object({ token: z.string().min(16), newPassword: z.string().min(10).max(128) })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid token and 10+ char password required' });
      return;
    }
    const db = getDb();
    const tokenHash = hashOpaqueToken(parsed.data.token);
    const updated = await db.transaction(async (tx) => {
      const [ver] = await tx
        .select()
        .from(userVerifications)
        .where(
          and(
            eq(userVerifications.tokenHash, tokenHash),
            eq(userVerifications.purpose, 'password_reset'),
            isNull(userVerifications.consumedAt),
            gt(userVerifications.expiresAt, new Date()),
          ),
        )
        .for('update')
        .limit(1);
      if (!ver) return false;
      const nextHash = await hashPasswordArgon2id(parsed.data.newPassword);
      await tx.update(users).set({ passwordHash: nextHash, updatedAt: new Date() }).where(eq(users.id, ver.userId));
      await tx.update(userVerifications).set({ consumedAt: new Date() }).where(eq(userVerifications.id, ver.id));
      await tx
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(refreshTokens.userId, ver.userId), isNull(refreshTokens.revokedAt)));
      return true;
    });
    if (!updated) {
      res.status(400).json({ error: 'Invalid or expired reset token' });
      return;
    }
    res.json({ ok: true });
  });

  // --- User Profile, Devices & Subscriptions ---
  router.get('/user/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const [row] = await db
      .select({
        id: users.id,
        email: users.email,
        role: users.role,
        accountStatus: users.accountStatus,
        emailVerified: users.emailVerified,
        displayName: userProfiles.displayName,
        carrierHint: userProfiles.carrierHint,
        preferredLanguage: userProfiles.preferredLanguage,
      })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(users.id, req.auth!.sub))
      .limit(1);
    res.json({ profile: row ?? null });
  });

  router.get('/user/subscription', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    await sweepExpiredEntitlements(db);
    const entitlement = await reconcileUserEntitlement(db, req.auth!.sub);

    const [sub] = await db
      .select({
        id: userSubscriptions.id,
        status: userSubscriptions.status,
        startsAt: userSubscriptions.startsAt,
        expiresAt: userSubscriptions.expiresAt,
        planCode: subscriptionPlans.code,
        planName: subscriptionPlans.name,
      })
      .from(userSubscriptions)
      .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, userSubscriptions.planId))
      .where(
        and(
          eq(userSubscriptions.userId, req.auth!.sub),
          eq(userSubscriptions.status, 'active'),
          gt(userSubscriptions.expiresAt, new Date()),
        ),
      )
      .orderBy(desc(userSubscriptions.expiresAt))
      .limit(1);

    const [trial] = await db
      .select()
      .from(premiumTrials)
      .where(eq(premiumTrials.userId, req.auth!.sub))
      .limit(1);

    res.json({
      activeSubscription: sub ?? null,
      trial: trial ? { ...trial, clock: computeRemainingClock(trial.expiresAt) } : null,
      entitlement,
      usageSummary: computeUsageSummary(entitlement),
    });
  });

  router.post('/devices/register', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const parsed = z
      .object({
        deviceFingerprint: z.string().min(8).max(128),
        deviceModel: z.string().min(2).max(80),
        androidSdk: z.number().int().min(24).max(40),
        appVersion: z.string().min(3).max(24),
        lastCarrier: z.string().max(64).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid device payload' });
      return;
    }
    const db = getDb();
    const [device] = await db
      .insert(userDevices)
      .values({
        userId: req.auth!.sub,
        deviceFingerprint: parsed.data.deviceFingerprint,
        deviceModel: parsed.data.deviceModel,
        androidSdk: parsed.data.androidSdk,
        appVersion: parsed.data.appVersion,
        lastCarrier: parsed.data.lastCarrier ?? null,
      })
      .onConflictDoUpdate({
        target: [userDevices.userId, userDevices.deviceFingerprint],
        set: {
          deviceModel: parsed.data.deviceModel,
          androidSdk: parsed.data.androidSdk,
          appVersion: parsed.data.appVersion,
          lastCarrier: parsed.data.lastCarrier ?? null,
          updatedAt: new Date(),
        },
      })
      .returning();
    res.status(201).json({ device });
  });

  router.get('/devices', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const rows = await db
      .select()
      .from(userDevices)
      .where(and(eq(userDevices.userId, req.auth!.sub), isNull(userDevices.revokedAt)));
    res.json({ devices: rows });
  });

  router.delete('/devices/:deviceId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    await db
      .update(userDevices)
      .set({ revokedAt: new Date() })
      .where(and(eq(userDevices.id, String(req.params.deviceId)), eq(userDevices.userId, req.auth!.sub)));
    res.json({ ok: true });
  });

  // --- Atomic Peer Allocation & Revocation (Neon & Entitlement Authoritative) ---
  router.post('/peer', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const parsed = peerRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid peer request', details: parsed.error.flatten() });
      return;
    }
    const db = getDb();
    const { serverId, deviceFingerprint, clientPublicKey, dataSaverEnabled } = parsed.data;
    const userId = req.auth!.sub;

    try {
      await sweepExpiredEntitlements(db);
      const allowanceCheck = await checkUserAllowanceBeforeConnect(db, userId);
      if (!allowanceCheck.allowed) {
        res.status(403).json({
          error: allowanceCheck.reason || 'VPN data allowance exceeded. Upgrade or top up to continue.',
          usageSummary: allowanceCheck.summary,
        });
        return;
      }
      const entitlement = await reconcileUserEntitlement(db, userId);

      const allocation = await db.transaction(async (tx) => {
        const [server] = await tx
          .select()
          .from(vpnServers)
          .where(eq(vpnServers.id, serverId))
          .for('update')
          .limit(1);

        if (!server || server.status !== 'online') {
          return { status: 404 as const, error: 'Selected server is not online' };
        }

        if (
          entitlement.status !== 'enabled' ||
          (entitlement.expiresAt && entitlement.expiresAt.getTime() <= Date.now())
        ) {
          return {
            status: 403 as const,
            error: `VPN access is currently ${entitlement.status.replace('_', ' ')}. Renew or upgrade your subscription to connect.`,
          };
        }

        const allowedTiers = entitlement.allowedServerTiersCsv
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
        if (!allowedTiers.includes(server.tier)) {
          return {
            status: 403 as const,
            error: 'Active paid subscription or 7-day trial required for this server tier.',
          };
        }

        if (
          entitlement.allowedLocationIdsJson.length > 0 &&
          !entitlement.allowedLocationIdsJson.includes(server.locationId)
        ) {
          return {
            status: 403 as const,
            error: 'Your current plan or tier does not include this server location.',
          };
        }

        const [device] = await tx
          .select()
          .from(userDevices)
          .where(
            and(
              eq(userDevices.userId, userId),
              eq(userDevices.deviceFingerprint, deviceFingerprint),
              isNull(userDevices.revokedAt),
            ),
          )
          .limit(1);
        if (!device) {
          return { status: 403 as const, error: 'Device is not registered or was revoked' };
        }

        const userDevicesActive = await tx
          .select({ id: userDevices.id })
          .from(userDevices)
          .where(and(eq(userDevices.userId, userId), isNull(userDevices.revokedAt)));
        if (entitlement.maxDevices > 0 && userDevicesActive.length > entitlement.maxDevices) {
          return {
            status: 403 as const,
            error: `Device limit (${entitlement.maxDevices}) exceeded. Remove an old device or upgrade your plan.`,
          };
        }

        const userActivePeers = await tx
          .select({ id: wireguardPeers.id })
          .from(wireguardPeers)
          .where(and(eq(wireguardPeers.userId, userId), eq(wireguardPeers.status, 'active')));
        if (entitlement.maxConnections > 0 && userActivePeers.length >= entitlement.maxConnections) {
          return {
            status: 403 as const,
            error: `Simultaneous connection limit (${entitlement.maxConnections}) reached for your current tier.`,
          };
        }

        const activePeersRows = await tx
          .select({ assignedIp: wireguardPeers.assignedIp })
          .from(wireguardPeers)
          .where(and(eq(wireguardPeers.serverId, serverId), eq(wireguardPeers.status, 'active')));
        const usedIps = new Set(activePeersRows.map((p) => String(p.assignedIp).split('/')[0]));
        if (usedIps.size >= server.capacity) {
          return { status: 503 as const, error: 'Server capacity reached' };
        }

        const assignedIp = allocateNextIpv4FromCidr(server.subnetCidr, usedIps);
        if (!assignedIp) {
          return { status: 503 as const, error: 'No IPv4 addresses available in subnet' };
        }

        const [peer] = await tx
          .insert(wireguardPeers)
          .values({
            userId,
            deviceId: device.id,
            serverId,
            clientPublicKey,
            assignedIp,
            status: 'active',
          })
          .returning();

        await tx.insert(wireguardPeerAllocations).values({
          peerId: peer.id,
          serverId,
          assignedIp,
        });
        await tx.insert(wireguardPeerEvents).values({
          peerId: peer.id,
          eventType: 'PEER_ALLOCATED',
          detail: `Allocated ${assignedIp} on ${serverId}`,
        });

        const [dns] = await tx.select().from(dnsSettings).where(eq(dnsSettings.id, 'default')).limit(1);
        const [vpnCfg] = await tx.select().from(vpnSettings).where(eq(vpnSettings.id, 'default')).limit(1);
        return { status: 201 as const, peer, server, assignedIp, dns, vpnCfg };
      });

      if ('error' in allocation) {
        res.status(allocation.status).json({ error: allocation.error });
        return;
      }

      const vpsSync = await syncPeerWithVpsAgent({
        managementUrl: allocation.server.managementUrl,
        action: 'add',
        clientPublicKey,
        assignedIp: allocation.assignedIp,
      });

      const useDataSaver = dataSaverEnabled ?? allocation.vpnCfg?.dataSaverDefaultEnabled ?? true;
      const useAdblockDns = useDataSaver && (allocation.dns?.blockAdsTrackersEnabled ?? true);
      const resolvedPrimaryDns = useAdblockDns
        ? allocation.dns?.adblockDnsPrimary || '94.140.14.14'
        : allocation.dns?.primaryDns || '1.1.1.1';
      const resolvedSecondaryDns = useAdblockDns
        ? allocation.dns?.adblockDnsSecondary || '94.140.15.15'
        : allocation.dns?.secondaryDns || '9.9.9.9';
      const resolvedMtu = useDataSaver
        ? Math.min(Math.max(allocation.vpnCfg?.saverMtu ?? 1280, 1180), 1420)
        : allocation.server.mtu;
      const resolvedKeepalive = useDataSaver
        ? Math.min(Math.max(allocation.vpnCfg?.saverKeepaliveSeconds ?? 60, 0), 300)
        : allocation.server.persistentKeepalive;

      res.status(201).json({
        peerId: allocation.peer.id,
        assignedIp: allocation.assignedIp,
        vpsAgentSynced: vpsSync.synced,
        vpsAgentMessage: vpsSync.detail,
        dataSaverApplied: useDataSaver,
        adblockDnsApplied: useAdblockDns,
        server: {
          id: allocation.server.id,
          name: allocation.server.name,
          tier: allocation.server.tier,
          endpointHost: allocation.server.endpointHost,
          udpPort: allocation.server.udpPort,
          publicKey: allocation.server.serverPublicKey,
        },
        tunnelConfig: renderClientTunnelConfig({
          assignedIp: allocation.assignedIp,
          primaryDns: resolvedPrimaryDns,
          secondaryDns: resolvedSecondaryDns,
          mtu: resolvedMtu,
          serverPublicKey: allocation.server.serverPublicKey,
          endpointHost: allocation.server.endpointHost,
          endpointPort: allocation.server.udpPort,
          persistentKeepalive: resolvedKeepalive,
        }),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Peer allocation error' });
    }
  });

  router.delete('/peer/:peerId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const peerId = String(req.params.peerId);
    const [peer] = await db.select().from(wireguardPeers).where(eq(wireguardPeers.id, peerId)).limit(1);
    if (!peer || (peer.userId !== req.auth!.sub && req.auth!.role === 'subscriber')) {
      res.status(404).json({ error: 'Peer not found' });
      return;
    }
    await db
      .update(wireguardPeers)
      .set({ status: 'revoked', updatedAt: new Date() })
      .where(eq(wireguardPeers.id, peer.id));
    await db.insert(wireguardPeerEvents).values({
      peerId: peer.id,
      eventType: 'PEER_REVOKED',
      detail: `Revoked by ${req.auth!.email}`,
    });
    const [server] = await db.select().from(vpnServers).where(eq(vpnServers.id, peer.serverId)).limit(1);
    if (server) {
      await syncPeerWithVpsAgent({
        managementUrl: server.managementUrl,
        action: 'remove',
        clientPublicKey: peer.clientPublicKey,
      });
    }
    res.json({ ok: true, peerId: peer.id });
  });

  // --- Servers & Health ---
  router.get('/servers', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    await sweepExpiredEntitlements(db);
    const entitlement = await reconcileUserEntitlement(db, req.auth!.sub);
    const allowedTiers = entitlement.allowedServerTiersCsv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const rows = await withNeonRetry(() =>
      db
        .select({
          id: vpnServers.id,
          locationId: vpnServers.locationId,
          name: vpnServers.name,
          tier: vpnServers.tier,
          endpointHost: vpnServers.endpointHost,
          udpPort: vpnServers.udpPort,
          publicKey: vpnServers.serverPublicKey,
          capacity: vpnServers.capacity,
          bandwidthPolicyMbps: vpnServers.bandwidthPolicyMbps,
          status: vpnServers.status,
          country: vpnServerLocations.country,
          countryCode: vpnServerLocations.countryCode,
          city: vpnServerLocations.city,
        })
        .from(vpnServers)
        .innerJoin(vpnServerLocations, eq(vpnServerLocations.id, vpnServers.locationId))
        .where(eq(vpnServers.status, 'online')),
    );
    const enriched = rows.map((srv) => ({
      ...srv,
      allowedForUser:
        entitlement.status === 'enabled' &&
        allowedTiers.includes(srv.tier) &&
        (entitlement.allowedLocationIdsJson.length === 0 ||
          entitlement.allowedLocationIdsJson.includes(srv.locationId)),
    }));
    res.json({ servers: enriched, entitlement });
  });

  router.get('/servers/health', async (_req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const rows = await db
      .select()
      .from(vpnServerHealth)
      .orderBy(desc(vpnServerHealth.checkedAt))
      .limit(50);
    res.json({ healthChecks: rows });
  });

  router.get('/servers/:serverId', requireAuth, async (req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const [srv] = await db
      .select()
      .from(vpnServers)
      .where(eq(vpnServers.id, String(req.params.serverId)))
      .limit(1);
    if (!srv) {
      res.status(404).json({ error: 'Server not found' });
      return;
    }
    res.json({ server: srv });
  });

  // --- Backend-Authoritative Configurable Free Trial (7-Day Default) ---
  router.post('/trial/activate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const deviceFingerprint = String(req.body?.deviceFingerprint || '').trim();
    if (deviceFingerprint.length < 8) {
      res.status(400).json({ error: 'Valid deviceFingerprint required' });
      return;
    }
    const db = getDb();
    const result = await activateFreeTrialForUser(db, {
      userId: req.auth!.sub,
      deviceFingerprint,
      actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
    });
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ trial: result.trial, entitlement: result.entitlement });
  });

  router.get('/trial/status', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    await sweepExpiredEntitlements(db);
    const [trial] = await db
      .select()
      .from(premiumTrials)
      .where(eq(premiumTrials.userId, req.auth!.sub))
      .limit(1);
    if (!trial) {
      res.json({ trial: null });
      return;
    }
    const clock = computeRemainingClock(trial.expiresAt);
    res.json({
      trial: {
        ...trial,
        daysRemaining: clock.daysRemaining,
        hoursRemaining: clock.hoursRemaining,
        active: trial.status === 'active' && !clock.isExpired,
      },
    });
  });

  // --- Plans & Payments ---
  router.get('/subscriptions/plans', async (_req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const plans = await db
      .select()
      .from(subscriptionPlans)
      .where(and(eq(subscriptionPlans.active, true), eq(subscriptionPlans.archived, false)))
      .orderBy(subscriptionPlans.displayOrder);
    res.json({ plans });
  });

  router.post('/payments/initiate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const planId = String(req.body?.planId || '');
    const providerId = String(req.body?.providerId || '');
    const db = getDb();
    const [plan] = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, planId)).limit(1);
    const [provider] = await db.select().from(paymentProviders).where(eq(paymentProviders.id, providerId)).limit(1);
    if (!plan || plan.priceXaf <= 0 || !provider || !provider.enabled) {
      res.status(400).json({ error: 'Invalid plan or disabled payment provider' });
      return;
    }
    const providerReference = `QCM-${crypto.randomUUID()}`;
    const [txRecord] = await db
      .insert(paymentTransactions)
      .values({
        userId: req.auth!.sub,
        planId: plan.id,
        providerId: provider.id,
        amount: plan.priceXaf,
        currency: plan.currency,
        status: 'pending',
        providerReference,
      })
      .returning();
    res.status(202).json({
      payment: txRecord,
      message: 'Payment pending verified provider confirmation.',
    });
  });

  router.get('/payments/:paymentId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const [pay] = await db
      .select()
      .from(paymentTransactions)
      .where(
        and(
          eq(paymentTransactions.id, String(req.params.paymentId)),
          eq(paymentTransactions.userId, req.auth!.sub),
        ),
      )
      .limit(1);
    if (!pay) {
      res.status(404).json({ error: 'Payment not found' });
      return;
    }
    res.json({ payment: pay });
  });

  router.post('/payments/webhook/:providerId', async (req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const providerId = String(req.params.providerId);
    const secretMap: Record<string, string | undefined> = {
      mtn_momo: process.env.MTN_MOMO_WEBHOOK_SECRET,
      orange_money: process.env.ORANGE_MONEY_WEBHOOK_SECRET,
      visa: process.env.CARD_WEBHOOK_SECRET,
      mastercard: process.env.CARD_WEBHOOK_SECRET,
    };
    const secret = secretMap[providerId];
    const sigHeader = String(req.headers['x-webhook-signature'] || '');
    if (!secret || !sigHeader) {
      res.status(401).json({ error: 'Missing webhook signature or provider secret' });
      return;
    }
    const expected = crypto
      .createHmac('sha256', secret)
      .update(JSON.stringify(req.body ?? {}))
      .digest('hex');
    const a = Buffer.from(sigHeader);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Invalid webhook signature' });
      return;
    }

    const externalEventId = String(req.body?.eventId || '');
    const providerReference = String(req.body?.providerReference || '');
    const eventStatus = String(req.body?.status || '');
    if (!externalEventId || !providerReference) {
      res.status(400).json({ error: 'Missing eventId or providerReference' });
      return;
    }

    const db = getDb();
    await db.transaction(async (tx) => {
      await tx
        .insert(paymentWebhooks)
        .values({
          providerId,
          externalEventId,
          signatureValid: true,
          payload: req.body ?? {},
        })
        .onConflictDoNothing();

      if (eventStatus === 'verified') {
        const [pay] = await tx
          .select()
          .from(paymentTransactions)
          .where(eq(paymentTransactions.providerReference, providerReference))
          .for('update')
          .limit(1);
        if (pay && pay.status === 'pending') {
          await tx
            .update(paymentTransactions)
            .set({ status: 'verified', verifiedAt: new Date() })
            .where(eq(paymentTransactions.id, pay.id));
          const [plan] = await tx
            .select()
            .from(subscriptionPlans)
            .where(eq(subscriptionPlans.id, pay.planId))
            .limit(1);
          const days = plan?.durationDays || 30;
          await tx.insert(userSubscriptions).values({
            userId: pay.userId,
            planId: pay.planId,
            status: 'active',
            expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
          });
        }
      }
    });

    res.json({ ok: true });
  });

  // --- Diagnostics & App Config ---
  router.post('/diagnostics', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const body = req.body ?? {};
    const db = getDb();
    const [ticket] = await db
      .insert(supportTickets)
      .values({
        userId: req.auth!.sub,
        serverId: typeof body.serverId === 'string' ? body.serverId : null,
        carrier: String(body.carrier || 'Unknown').slice(0, 64),
        networkType: String(body.networkType || 'UNKNOWN').slice(0, 32),
        dnsLeakDetected: Boolean(body.dnsLeakDetected),
        ipv6LeakDetected: Boolean(body.ipv6LeakDetected),
        handshakeOk: Boolean(body.handshakeOk),
        latencyMs: Number(body.latencyMs) || -1,
        subject: String(body.summary || 'Client diagnostic report').slice(0, 240),
        status: 'open',
      })
      .returning();
    res.status(201).json({ diagnostic: ticket });
  });

  router.get('/app/config', async (_req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const [appCfg] = await db.select().from(appSettings).where(eq(appSettings.id, 'default')).limit(1);
    const [vpnCfg] = await db.select().from(vpnSettings).where(eq(vpnSettings.id, 'default')).limit(1);
    const [dnsCfg] = await db.select().from(dnsSettings).where(eq(dnsSettings.id, 'default')).limit(1);
    const [policyCfg] = await db.select().from(dataPolicies).where(eq(dataPolicies.id, 'default')).limit(1);
    const carriers = await db.select().from(carrierSettings);
    res.json({ appSettings: appCfg, vpnSettings: vpnCfg, dnsSettings: dnsCfg, dataPolicies: policyCfg, carriers });
  });

  // --- Public IP & Bounded Speedtest Endpoints ---
  router.get('/ip-check', (req: Request, res: Response) => {
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() || req.ip : req.ip;
    res.json({ observedIp: clientIp || 'unknown', timestamp: new Date().toISOString() });
  });

  router.get('/speedtest/download', (req: Request, res: Response) => {
    const requested = Number(req.query.bytes) || 512 * 1024;
    const bounded = Math.min(Math.max(requested, 64 * 1024), 1024 * 1024);
    const payload = crypto.randomBytes(bounded);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.send(payload);
  });

  router.post(
    '/speedtest/upload',
    express.raw({ type: '*/*', limit: '1100kb' }),
    (req: Request, res: Response) => {
      const receivedBytes = Buffer.isBuffer(req.body) ? req.body.length : 0;
      res.json({ receivedBytes, serverTimestamp: Date.now() });
    },
  );

  // --- Authenticated Admin Console Endpoints (Neon Exclusive) ---
  router.get('/admin/overview', requireAuth, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    await sweepExpiredEntitlements(db);
    const [
      usersList,
      serversList,
      locationsList,
      peersList,
      plansList,
      tiersList,
      paymentsList,
      submissionsList,
      methodsList,
      fxRatesList,
      ticketsList,
      auditList,
      appCfg,
      vpnCfg,
      dnsCfg,
      policyCfg,
      providersList,
      subsList,
      trialsList,
      entitlementsList,
      usageAgg,
      siteCfgRows,
      articlesList,
      contactMessagesList,
      addonsList,
      meteredTrafficAgg,
    ] = await Promise.all([
      db
        .select({
          id: users.id,
          email: users.email,
          role: users.role,
          accountStatus: users.accountStatus,
          createdAt: users.createdAt,
          displayName: userProfiles.displayName,
          carrierHint: userProfiles.carrierHint,
        })
        .from(users)
        .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
        .orderBy(desc(users.createdAt))
        .limit(100),
      db
        .select({
          id: vpnServers.id,
          locationId: vpnServers.locationId,
          name: vpnServers.name,
          tier: vpnServers.tier,
          endpointHost: vpnServers.endpointHost,
          udpPort: vpnServers.udpPort,
          altUdpPort: vpnServers.altUdpPort,
          managementUrl: vpnServers.managementUrl,
          serverPublicKey: vpnServers.serverPublicKey,
          subnetCidr: vpnServers.subnetCidr,
          capacity: vpnServers.capacity,
          bandwidthPolicyMbps: vpnServers.bandwidthPolicyMbps,
          priority: vpnServers.priority,
          mtu: vpnServers.mtu,
          persistentKeepalive: vpnServers.persistentKeepalive,
          status: vpnServers.status,
          country: vpnServerLocations.country,
          countryCode: vpnServerLocations.countryCode,
          city: vpnServerLocations.city,
        })
        .from(vpnServers)
        .innerJoin(vpnServerLocations, eq(vpnServerLocations.id, vpnServers.locationId))
        .orderBy(vpnServers.priority),
      db.select().from(vpnServerLocations),
      db.select().from(wireguardPeers).orderBy(desc(wireguardPeers.createdAt)).limit(100),
      db.select().from(subscriptionPlans).orderBy(subscriptionPlans.displayOrder),
      db.select().from(subscriptionTiers).orderBy(subscriptionTiers.tierRank),
      db.select().from(paymentTransactions).orderBy(desc(paymentTransactions.createdAt)).limit(100),
      db.select().from(paymentSubmissions).orderBy(desc(paymentSubmissions.createdAt)).limit(100),
      db.select().from(paymentMethods).orderBy(paymentMethods.displayOrder),
      db.select().from(fxExchangeRates),
      db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)).limit(50),
      db.select().from(adminAuditLogs).orderBy(desc(adminAuditLogs.createdAt)).limit(60),
      db.select().from(appSettings).where(eq(appSettings.id, 'default')).limit(1),
      db.select().from(vpnSettings).where(eq(vpnSettings.id, 'default')).limit(1),
      db.select().from(dnsSettings).where(eq(dnsSettings.id, 'default')).limit(1),
      db.select().from(dataPolicies).where(eq(dataPolicies.id, 'default')).limit(1),
      db.select().from(paymentProviders),
      db.select().from(userSubscriptions).orderBy(desc(userSubscriptions.createdAt)).limit(200),
      db.select().from(premiumTrials),
      db.select().from(vpnEntitlements),
      db.execute(sql`SELECT COALESCE(SUM(bytes_rx + bytes_tx), 0)::bigint AS total_bytes FROM vpn_session_statistics`),
      db.select().from(siteConfigs).where(eq(siteConfigs.id, 'default')).limit(1),
      db.select().from(blogArticles).orderBy(desc(blogArticles.publishedAt)),
      db.select().from(contactMessages).orderBy(desc(contactMessages.createdAt)).limit(100),
      db.select().from(dataAddonPackages).orderBy(dataAddonPackages.displayOrder),
      db.execute(sql`SELECT COALESCE(SUM(bytes_rx + bytes_tx), 0)::bigint AS total_bytes FROM data_usage_records`),
    ]);

    const latestHealth = await db
      .select()
      .from(vpnServerHealth)
      .orderBy(desc(vpnServerHealth.checkedAt))
      .limit(100);

    const appRow = appCfg[0] ?? null;
    const vpnRow = vpnCfg[0] ?? null;
    const policyRow = policyCfg[0] ?? null;
    const meteredTotal = Number((meteredTrafficAgg.rows[0] as { total_bytes?: string } | undefined)?.total_bytes || 0);
    const sessionStatsTotal = Number((usageAgg.rows[0] as { total_bytes?: string } | undefined)?.total_bytes || 0);

    res.json({
      users: usersList,
      servers: serversList,
      locations: locationsList,
      healthChecks: latestHealth,
      peers: peersList,
      plans: plansList,
      tiers: tiersList,
      payments: paymentsList,
      paymentSubmissions: submissionsList,
      paymentMethods: methodsList,
      fxRates: fxRatesList,
      providers: providersList,
      tickets: ticketsList,
      auditLogs: auditList,
      activeSubscriptions: subsList.filter((s) => s.status === 'active'),
      subscriptions: subsList,
      trials: trialsList,
      entitlements: entitlementsList.map((e) => ({
        ...e,
        usageSummary: computeUsageSummary(e),
      })),
      siteConfig: siteCfgRows[0] ?? null,
      articles: articlesList,
      contactMessages: contactMessagesList,
      addons: addonsList,
      totalTransferredBytes: Math.max(meteredTotal, sessionStatsTotal),
      settings: {
        app: appRow
          ? {
              ...appRow,
              apiBaseUrl: appRow.apiDomain,
              dataWarningThresholdMb: policyRow?.defaultWarningBudgetMb ?? 50,
            }
          : null,
        vpn: vpnRow ? { ...vpnRow, maxRetries: vpnRow.maxReconnectAttempts ?? 5 } : null,
        dns: dnsCfg[0] ?? null,
        dataPolicies: policyRow,
      },
    });
  });

  router.post('/admin/seed', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    await seedBaselineReferenceData();
    const db = getDb();
    await db.insert(adminAuditLogs).values({
      actorUserId: req.auth!.sub,
      actorEmail: req.auth!.email,
      action: 'BASELINE_SEEDED',
      targetType: 'neon_catalog',
      targetId: 'default',
      detail: { seededBy: req.auth!.email },
    });
    res.json({ ok: true });
  });

  router.post('/admin/servers', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body ?? {};
    const parsed = z
      .object({
        id: z.string().regex(/^[a-zA-Z0-9_-]{2,64}$/),
        locationId: z.string().min(2).max(64),
        name: z.string().min(2).max(80),
        tier: z.enum(['free', 'premium']),
        endpointHost: z.string().min(3).max(128),
        udpPort: z.number().int().min(1).max(65535),
        altUdpPort: z.number().int().min(0).max(65535).optional(),
        managementUrl: z.string().max(200).nullable().optional(),
        serverPublicKey: z.string().refine(isValidWireGuardPublicKey, 'Invalid 44-char WireGuard base64 public key'),
        subnetCidr: z.string().min(7).max(32),
        capacity: z.number().int().min(1).max(10000),
        bandwidthPolicyMbps: z.number().int().min(1).max(10000),
        priority: z.number().int().min(1).max(1000),
        mtu: z.number().int().min(1200).max(1500),
        persistentKeepalive: z.number().int().min(0).max(120),
        status: z.enum(['online', 'offline', 'maintenance', 'unverified']),
      })
      .safeParse(body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid server configuration', details: parsed.error.flatten() });
      return;
    }
    const db = getDb();
    const d = parsed.data;
    await db
      .insert(vpnServers)
      .values({
        id: d.id,
        locationId: d.locationId,
        name: d.name,
        tier: d.tier,
        endpointHost: d.endpointHost,
        udpPort: d.udpPort,
        altUdpPort: d.altUdpPort ?? 443,
        managementUrl: d.managementUrl ?? null,
        serverPublicKey: d.serverPublicKey,
        subnetCidr: d.subnetCidr,
        capacity: d.capacity,
        bandwidthPolicyMbps: d.bandwidthPolicyMbps,
        priority: d.priority,
        mtu: d.mtu,
        persistentKeepalive: d.persistentKeepalive,
        status: d.status,
      })
      .onConflictDoUpdate({
        target: vpnServers.id,
        set: {
          locationId: d.locationId,
          name: d.name,
          tier: d.tier,
          endpointHost: d.endpointHost,
          udpPort: d.udpPort,
          altUdpPort: d.altUdpPort ?? 443,
          managementUrl: d.managementUrl ?? null,
          serverPublicKey: d.serverPublicKey,
          subnetCidr: d.subnetCidr,
          capacity: d.capacity,
          bandwidthPolicyMbps: d.bandwidthPolicyMbps,
          priority: d.priority,
          mtu: d.mtu,
          persistentKeepalive: d.persistentKeepalive,
          status: d.status,
          updatedAt: new Date(),
        },
      });
    await db.insert(adminAuditLogs).values({
      actorUserId: req.auth!.sub,
      actorEmail: req.auth!.email,
      action: 'SERVER_SAVED',
      targetType: 'vpn_servers',
      targetId: d.id,
      detail: { endpointHost: d.endpointHost, udpPort: d.udpPort, status: d.status },
    });
    res.json({ ok: true });
  });

  router.delete('/admin/servers/:id', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const id = String(req.params.id);
    await db.delete(vpnServers).where(eq(vpnServers.id, id));
    await db.insert(adminAuditLogs).values({
      actorUserId: req.auth!.sub,
      actorEmail: req.auth!.email,
      action: 'SERVER_DELETED',
      targetType: 'vpn_servers',
      targetId: id,
      detail: {},
    });
    res.json({ ok: true });
  });

  router.post('/admin/servers/:id/probe', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const id = String(req.params.id);
    const [srv] = await db.select().from(vpnServers).where(eq(vpnServers.id, id)).limit(1);
    if (!srv) {
      res.status(404).json({ error: 'Server not found' });
      return;
    }
    if (isPrivateOrLoopbackHost(srv.endpointHost)) {
      res.status(400).json({ error: 'Private, loopback, and metadata addresses cannot be probed.' });
      return;
    }
    const [vpnCfg] = await db.select().from(vpnSettings).where(eq(vpnSettings.id, 'default')).limit(1);
    const timeoutMs = vpnCfg?.healthCheckTimeoutMs ?? 3000;

    let probe: { reachable: boolean; latencyMs: number; message: string; activePeersCount?: number };
    if (srv.managementUrl) {
      const started = performance.now();
      const wgStatus = await fetchVpsWgStatus(srv.managementUrl);
      const latencyMs = wgStatus.reachable ? Math.max(1, Math.round(performance.now() - started)) : -1;
      probe = {
        reachable: wgStatus.reachable,
        latencyMs,
        message: wgStatus.detail,
        activePeersCount: wgStatus.peers.filter((p) => p.latestHandshakeEpoch > 0).length,
      };
    } else {
      const targetPort = srv.altUdpPort || 443;
      probe = await probeTcpEndpoint(srv.endpointHost, targetPort, timeoutMs);
    }
    const nextStatus = probe.reachable ? 'online' : 'offline';

    await db
      .update(vpnServers)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(eq(vpnServers.id, srv.id));

    await db.insert(vpnServerHealth).values({
      serverId: srv.id,
      reachable: probe.reachable,
      latencyMs: probe.latencyMs,
      activePeersCount: probe.activePeersCount ?? 0,
      probeMessage: probe.message,
    });

    await db.insert(adminAuditLogs).values({
      actorUserId: req.auth!.sub,
      actorEmail: req.auth!.email,
      action: 'SERVER_PROBED',
      targetType: 'vpn_servers',
      targetId: srv.id,
      detail: probe,
    });
    res.json({ ...probe, status: nextStatus });
  });

  // Live kernel WireGuard telemetry sync from VPS agent (/wg/status) into Neon
  router.post(
    '/admin/servers/:id/sync-telemetry',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const id = String(req.params.id);
      const [srv] = await db.select().from(vpnServers).where(eq(vpnServers.id, id)).limit(1);
      if (!srv) {
        res.status(404).json({ error: 'Server not found' });
        return;
      }
      const wgStatus = await fetchVpsWgStatus(srv.managementUrl);
      if (!wgStatus.reachable) {
        res.status(502).json({
          reachable: false,
          detail: wgStatus.detail,
          peers: [],
        });
        return;
      }

      const activeLivePeers = wgStatus.peers.filter((p) => p.latestHandshakeEpoch > 0);
      await db.transaction(async (tx) => {
        for (const p of wgStatus.peers) {
          if (p.latestHandshakeEpoch > 0) {
            await tx
              .update(wireguardPeers)
              .set({
                lastHandshakeAt: new Date(p.latestHandshakeEpoch * 1000),
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(wireguardPeers.serverId, srv.id),
                  eq(wireguardPeers.clientPublicKey, p.clientPublicKey),
                ),
              );
          }
        }
        await tx.insert(vpnServerHealth).values({
          serverId: srv.id,
          reachable: true,
          latencyMs: 0,
          activePeersCount: activeLivePeers.length,
          probeMessage: wgStatus.detail,
        });
        await tx.insert(adminAuditLogs).values({
          actorUserId: req.auth!.sub,
          actorEmail: req.auth!.email,
          action: 'SERVER_TELEMETRY_SYNCED',
          targetType: 'vpn_servers',
          targetId: srv.id,
          detail: {
            interface: wgStatus.interfaceName,
            totalPeers: wgStatus.peers.length,
            activeHandshakes: activeLivePeers.length,
          },
        });
      });

      for (const p of wgStatus.peers) {
        if ((p.rxBytes || 0) > 0 || (p.txBytes || 0) > 0) {
          await recordIdempotentWireGuardTraffic(db, {
            serverId: srv.id,
            clientPublicKey: p.clientPublicKey,
            rawRxBytes: p.rxBytes || 0,
            rawTxBytes: p.txBytes || 0,
            syncSource: 'vps_agent',
          });
        }
      }

      res.json({
        reachable: true,
        interfaceName: wgStatus.interfaceName,
        listenPort: wgStatus.listenPort,
        peers: wgStatus.peers,
        detail: wgStatus.detail,
      });
    },
  );

  // Real-time Server-Sent Events (SSE) stream compatible with Vercel, Netlify, and Node
  router.get('/admin/stream', requireAuth, requireAdmin, async (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const isBufferedServerless =
      Boolean(process.env.NETLIFY && process.env.NETLIFY_DEV !== 'true') ||
      Boolean(req.headers['x-nf-request-id']);

    let closed = false;
    const startedAt = Date.now();
    const maxStreamMs = isServerlessRuntime() ? 22_000 : 120_000;

    const pushSnapshot = async () => {
      if (closed) return;
      try {
        const t0 = performance.now();
        const db = getDb();
        const [serversRows, peersRows, ticketsRows, healthRows, usageAgg] = await Promise.all([
          db.select({ id: vpnServers.id, status: vpnServers.status }).from(vpnServers),
          db.select({ id: wireguardPeers.id, status: wireguardPeers.status }).from(wireguardPeers),
          db.select({ id: supportTickets.id, status: supportTickets.status }).from(supportTickets),
          db.select().from(vpnServerHealth).orderBy(desc(vpnServerHealth.checkedAt)).limit(25),
          db.execute(
            sql`SELECT COALESCE(SUM(bytes_rx + bytes_tx), 0)::bigint AS total_bytes FROM vpn_session_statistics`,
          ),
        ]);
        const neonLatencyMs = Math.round(performance.now() - t0);
        const payload = {
          neonLatencyMs,
          onlineServers: serversRows.filter((s) => s.status === 'online').length,
          totalServers: serversRows.length,
          activePeers: peersRows.filter((p) => p.status === 'active').length,
          openTickets: ticketsRows.filter((t) => t.status === 'open').length,
          totalTransferredBytes: Number(
            (usageAgg.rows[0] as { total_bytes?: string } | undefined)?.total_bytes || 0,
          ),
          latestHealth: healthRows,
          serverTimestamp: new Date().toISOString(),
        };
        res.write(`event: telemetry\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch (err) {
        res.write(
          `event: error\ndata: ${JSON.stringify({
            error: err instanceof Error ? err.message : 'Telemetry stream query error',
          })}\n\n`,
        );
      }
    };

    await pushSnapshot();

    if (isBufferedServerless) {
      if (!closed) {
        res.write(`event: reconnect\ndata: {"reason":"buffered-cycle"}\n\n`);
        res.end();
      }
      return;
    }

    const timer = setInterval(() => {
      if (closed || Date.now() - startedAt >= maxStreamMs) {
        clearInterval(timer);
        if (!closed) {
          res.write(`event: reconnect\ndata: {"reason":"cycle"}\n\n`);
          res.end();
        }
        return;
      }
      void pushSnapshot();
    }, 3000);

    req.on('close', () => {
      closed = true;
      clearInterval(timer);
    });
  });

  router.post('/admin/wireguard/render-config', requireAuth, requireAdmin, async (req: Request, res: Response) => {
    const {
      serverId,
      endpointHost,
      udpPort = 51820,
      subnetCidr = '10.8.0.0/24',
      serverPublicKey,
      mtu = 1280,
      keepalive = 25,
      primaryDns = '1.1.1.1',
      secondaryDns = '9.9.9.9',
    } = req.body ?? {};
    if (typeof serverPublicKey !== 'string' || !isValidWireGuardPublicKey(serverPublicKey)) {
      res.status(400).json({ error: 'Invalid Curve25519 base64 public key' });
      return;
    }
    const basePrefix = String(subnetCidr).split('/')[0]?.split('.').slice(0, 3).join('.') || '10.8.0';
    const wg0Conf = [
      `# QC VPN WireGuard VPS Template (${String(serverId || 'node').replace(/[^a-zA-Z0-9_-]/g, '')})`,
      '[Interface]',
      `Address = ${basePrefix}.1/24`,
      `ListenPort = ${Number(udpPort) || 51820}`,
      'PrivateKey = <GENERATE_ON_VPS_WITH_WG_GENKEY>',
      `MTU = ${Number(mtu) || 1280}`,
      'PostUp = iptables -A FORWARD -i %i -j ACCEPT; iptables -t nat -A POSTROUTING -o eth0 -j MASQUERADE',
      'PostDown = iptables -D FORWARD -i %i -j ACCEPT; iptables -t nat -D POSTROUTING -o eth0 -j MASQUERADE',
    ].join('\n');
    const clientTemplate = renderClientTunnelConfig({
      assignedIp: `${basePrefix}.2`,
      primaryDns,
      secondaryDns,
      mtu: Number(mtu) || 1280,
      serverPublicKey,
      endpointHost: String(endpointHost || ''),
      endpointPort: Number(udpPort) || 51820,
      persistentKeepalive: Number(keepalive) || 25,
    });
    res.json({ wg0Conf, clientTemplate });
  });

  router.post('/admin/peers/:id/revoke', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const id = String(req.params.id);
    const [peer] = await db.select().from(wireguardPeers).where(eq(wireguardPeers.id, id)).limit(1);
    if (!peer) {
      res.status(404).json({ error: 'Peer not found' });
      return;
    }
    await db
      .update(wireguardPeers)
      .set({ status: 'revoked', updatedAt: new Date() })
      .where(eq(wireguardPeers.id, id));
    await db.insert(adminAuditLogs).values({
      actorUserId: req.auth!.sub,
      actorEmail: req.auth!.email,
      action: 'ADMIN_PEER_REVOKED',
      targetType: 'wireguard_peers',
      targetId: id,
      detail: { serverId: peer.serverId, assignedIp: peer.assignedIp },
    });
    res.json({ ok: true });
  });

  router.patch('/admin/users/:id/status', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const status = String(req.body?.accountStatus || '');
    if (status !== 'active' && status !== 'suspended') {
      res.status(400).json({ error: 'Invalid accountStatus' });
      return;
    }
    const db = getDb();
    const id = String(req.params.id);
    await db.update(users).set({ accountStatus: status, updatedAt: new Date() }).where(eq(users.id, id));
    await db.insert(adminAuditLogs).values({
      actorUserId: req.auth!.sub,
      actorEmail: req.auth!.email,
      action: 'USER_STATUS_CHANGED',
      targetType: 'users',
      targetId: id,
      detail: { accountStatus: status },
    });
    res.json({ ok: true });
  });

  router.put('/admin/plans/:id', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = z
      .object({
        code: z.string().regex(/^[a-z0-9_-]{2,48}$/).optional(),
        name: z.string().min(2).max(80),
        description: z.string().max(400).optional(),
        billingPeriod: z.enum(['daily', 'weekly', 'monthly', 'quarterly', 'annually', 'custom']).optional(),
        tierId: z.string().min(2).max(64).nullable().optional(),
        priceXaf: z.number().int().min(0),
        priceUsdCents: z.number().int().min(0).nullable().optional(),
        priceEurCents: z.number().int().min(0).nullable().optional(),
        promotionalPriceXaf: z.number().int().min(0).nullable().optional(),
        promotionalLabel: z.string().max(64).nullable().optional(),
        promotionalEndsAt: z.string().datetime().nullable().optional(),
        currency: z.string().min(3).max(6),
        durationDays: z.number().int().min(0),
        dataQuotaGb: z.number().int().min(0),
        uploadQuotaGb: z.number().int().min(0).optional(),
        downloadQuotaGb: z.number().int().min(0).optional(),
        dailyQuotaGb: z.number().int().min(0).optional(),
        weeklyQuotaGb: z.number().int().min(0).optional(),
        rolloverEnabled: z.boolean().optional(),
        throttleOnQuotaMbps: z.number().int().min(0).optional(),
        fairUseNote: z.string().max(400).optional(),
        isAddon: z.boolean().optional(),
        maxDevices: z.number().int().min(1),
        maxSimultaneousConnections: z.number().int().min(1).optional(),
        bandwidthLimitMbps: z.number().int().min(0),
        unlimitedBandwidth: z.boolean().optional(),
        unlimitedData: z.boolean().optional(),
        priorityRouting: z.boolean().optional(),
        priorityLevel: z.number().int().min(0).max(1000).optional(),
        allowedLocationIdsJson: z.array(z.string()).optional(),
        allowedProtocolsCsv: z.string().min(1).max(128).optional(),
        allowedServerTiersCsv: z.string().min(1).max(64).optional(),
        featuresJson: z.array(z.string()).optional(),
        supportLevel: z.string().min(2).max(40).optional(),
        visibility: z.enum(['public', 'hidden', 'internal']).optional(),
        planCategory: z.enum(['vpn_consumer', 'developer_api', 'bundle']).optional(),
        apiMaxProjects: z.number().int().min(0).max(1000).optional(),
        apiMaxKeys: z.number().int().min(0).max(5000).optional(),
        apiMonthlyRequestLimit: z.number().int().min(0).max(1000000000).optional(),
        apiRateLimitPerMin: z.number().int().min(1).max(100000).optional(),
        apiAllowedScopesCsv: z.string().max(400).optional(),
        trialEligible: z.boolean().optional(),
        autoExpire: z.boolean().optional(),
        archived: z.boolean().optional(),
        displayOrder: z.number().int().min(0).max(1000).optional(),
        active: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid plan fields', details: parsed.error.flatten() });
      return;
    }
    const db = getDb();
    const id = String(req.params.id);
    const [existing] = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Plan not found' });
      return;
    }
    const { promotionalEndsAt, ...rest } = parsed.data;
    const [updated] = await db
      .update(subscriptionPlans)
      .set({
        ...rest,
        promotionalEndsAt:
          promotionalEndsAt === undefined
            ? existing.promotionalEndsAt
            : promotionalEndsAt === null
            ? null
            : new Date(promotionalEndsAt),
        updatedAt: new Date(),
      })
      .where(eq(subscriptionPlans.id, id))
      .returning();
    await updatePlanEntitlementQuotaSettings(db, id);
    await writeSubscriptionAudit(db, {
      actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
      action: 'PLAN_UPDATED',
      entityType: 'subscription_plans',
      entityId: id,
      beforeState: existing,
      afterState: updated,
    });
    res.json({ ok: true, plan: updated });
  });

  router.patch('/admin/tickets/:id/resolve', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const id = String(req.params.id);
    await db
      .update(supportTickets)
      .set({ status: 'resolved', updatedAt: new Date() })
      .where(eq(supportTickets.id, id));
    await db.insert(adminAuditLogs).values({
      actorUserId: req.auth!.sub,
      actorEmail: req.auth!.email,
      action: 'TICKET_RESOLVED',
      targetType: 'support_tickets',
      targetId: id,
      detail: {},
    });
    res.json({ ok: true });
  });

  router.put('/admin/settings', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body ?? {};
    if (body.dns) {
      const ipCandidates = [
        body.dns.primaryDns,
        body.dns.secondaryDns,
        body.dns.adblockDnsPrimary,
        body.dns.adblockDnsSecondary,
      ];
      for (const candidate of ipCandidates) {
        if (candidate !== undefined && candidate !== null) {
          const trimmed = String(candidate).trim();
          if (trimmed.length > 0 && net.isIP(trimmed) === 0) {
            res.status(400).json({ error: `Invalid DNS IP address: ${trimmed}` });
            return;
          }
        }
      }
    }
    const db = getDb();
    await db.transaction(async (tx) => {
      if (body.app) {
        const appPatch: Partial<typeof appSettings.$inferInsert> = {
          apiDomain: body.app.apiDomain || body.app.apiBaseUrl,
          supportedCurrencies: body.app.supportedCurrencies,
          trialDurationDays: body.app.trialDurationDays,
          minTrialEligibilityMb: body.app.minTrialEligibilityMb,
          maintenanceMode: body.app.maintenanceMode,
          maintenanceMessage: body.app.maintenanceMessage,
          minAndroidVersion: body.app.minAndroidVersion,
          updatedAt: new Date(),
        };
        const cleanApp = Object.fromEntries(
          Object.entries(appPatch).filter(([, v]) => v !== undefined),
        );
        await tx
          .insert(appSettings)
          .values({ id: 'default', ...cleanApp })
          .onConflictDoUpdate({
            target: appSettings.id,
            set: cleanApp,
          });
      }
      if (body.vpn) {
        const safeDefaultMtu =
          body.vpn.defaultMtu !== undefined
            ? Math.min(Math.max(Number(body.vpn.defaultMtu), 1180), 1420)
            : undefined;
        const safeKeepalive =
          body.vpn.keepaliveSeconds !== undefined
            ? Math.min(Math.max(Number(body.vpn.keepaliveSeconds), 0), 300)
            : undefined;
        const safeSaverKeepalive =
          body.vpn.saverKeepaliveSeconds !== undefined
            ? Math.min(Math.max(Number(body.vpn.saverKeepaliveSeconds), 0), 300)
            : undefined;
        const safeSaverMtu =
          body.vpn.saverMtu !== undefined
            ? Math.min(Math.max(Number(body.vpn.saverMtu), 1180), 1420)
            : undefined;

        const vpnPatch: Partial<typeof vpnSettings.$inferInsert> = {
          defaultMtu: Number.isFinite(safeDefaultMtu) ? Math.round(safeDefaultMtu!) : undefined,
          keepaliveSeconds: Number.isFinite(safeKeepalive) ? Math.round(safeKeepalive!) : undefined,
          handshakeTimeoutMs: body.vpn.handshakeTimeoutMs,
          healthCheckTimeoutMs: body.vpn.healthCheckTimeoutMs,
          retryBackoffCsv: body.vpn.retryBackoffCsv,
          allowAltUdp443: body.vpn.allowAltUdp443,
          endpointSelectionPolicy: body.vpn.endpointSelectionPolicy,
          autoFailoverEnabled: body.vpn.autoFailoverEnabled,
          connectionTimeoutMs: body.vpn.connectionTimeoutMs,
          maxReconnectAttempts: body.vpn.maxReconnectAttempts,
          networkChangeDetection: body.vpn.networkChangeDetection,
          udpConnectivityCheck: body.vpn.udpConnectivityCheck,
          dataSaverDefaultEnabled:
            body.vpn.dataSaverDefaultEnabled !== undefined
              ? Boolean(body.vpn.dataSaverDefaultEnabled)
              : undefined,
          saverKeepaliveSeconds: Number.isFinite(safeSaverKeepalive)
            ? Math.round(safeSaverKeepalive!)
            : undefined,
          saverMtu: Number.isFinite(safeSaverMtu) ? Math.round(safeSaverMtu!) : undefined,
          updatedAt: new Date(),
        };
        const cleanVpn = Object.fromEntries(
          Object.entries(vpnPatch).filter(([, v]) => v !== undefined),
        );
        await tx
          .insert(vpnSettings)
          .values({ id: 'default', ...cleanVpn })
          .onConflictDoUpdate({
            target: vpnSettings.id,
            set: cleanVpn,
          });
      }
      if (body.dns) {
        const dnsPatch: Partial<typeof dnsSettings.$inferInsert> = {
          primaryDns:
            body.dns.primaryDns !== undefined ? String(body.dns.primaryDns).trim() : undefined,
          secondaryDns:
            body.dns.secondaryDns !== undefined ? String(body.dns.secondaryDns).trim() : undefined,
          dohEnabled: body.dns.dohEnabled,
          dohEndpoint: body.dns.dohEndpoint,
          ipv6DnsEnabled: body.dns.ipv6DnsEnabled,
          blockAdsTrackersEnabled:
            body.dns.blockAdsTrackersEnabled !== undefined
              ? Boolean(body.dns.blockAdsTrackersEnabled)
              : undefined,
          adblockDnsPrimary:
            body.dns.adblockDnsPrimary !== undefined
              ? String(body.dns.adblockDnsPrimary).trim()
              : undefined,
          adblockDnsSecondary:
            body.dns.adblockDnsSecondary !== undefined
              ? String(body.dns.adblockDnsSecondary).trim()
              : undefined,
          updatedAt: new Date(),
        };
        const cleanDns = Object.fromEntries(
          Object.entries(dnsPatch).filter(([, v]) => v !== undefined),
        );
        await tx
          .insert(dnsSettings)
          .values({ id: 'default', ...cleanDns })
          .onConflictDoUpdate({
            target: dnsSettings.id,
            set: cleanDns,
          });
      }
      if (body.dataPolicies) {
        const polPatch: Partial<typeof dataPolicies.$inferInsert> = {
          freeTierBandwidthMbps: body.dataPolicies.freeTierBandwidthMbps,
          freeTierMonthlyQuotaGb: body.dataPolicies.freeTierMonthlyQuotaGb,
          defaultPackageQuotaGb: body.dataPolicies.defaultPackageQuotaGb,
          usageWarningThresholdsCsv: body.dataPolicies.usageWarningThresholdsCsv,
          fairUseDailyCapGb: body.dataPolicies.fairUseDailyCapGb,
          throttleSpeedMbps: body.dataPolicies.throttleSpeedMbps,
          defaultRolloverEnabled: body.dataPolicies.defaultRolloverEnabled,
          usageResetPeriod: body.dataPolicies.usageResetPeriod,
          extraDataEnabled: body.dataPolicies.extraDataEnabled,
          defaultWarningBudgetMb: body.dataPolicies.defaultWarningBudgetMb,
          defaultSpeedtestCapKb: body.dataPolicies.defaultSpeedtestCapKb,
          updatedAt: new Date(),
        };
        const cleanPol = Object.fromEntries(
          Object.entries(polPatch).filter(([, v]) => v !== undefined),
        );
        await tx
          .insert(dataPolicies)
          .values({ id: 'default', ...cleanPol })
          .onConflictDoUpdate({
            target: dataPolicies.id,
            set: cleanPol,
          });
      }
      await tx.insert(adminAuditLogs).values({
        actorUserId: req.auth!.sub,
        actorEmail: req.auth!.email,
        action: 'GLOBAL_SETTINGS_UPDATED',
        targetType: 'settings',
        targetId: 'default',
        detail: body,
      });
    });
    res.json({ ok: true });
  });

  // --- Repository Source Artifact Inspector (for ops console) ---
  const allowedArtifactDirs = ['android', 'backend', 'infrastructure', 'docs'];
  router.get('/repo/manifest', requireAuth, requireAdmin, (_req: Request, res: Response) => {
    const files: Array<{ category: string; path: string; sizeBytes: number }> = [];
    const walk = (dir: string, category: string) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === 'dist') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full, category);
        } else if (entry.isFile()) {
          files.push({
            category,
            path: path.relative(repoRootDir, full).replace(/\\/g, '/'),
            sizeBytes: fs.statSync(full).size,
          });
        }
      }
    };
    for (const dirName of allowedArtifactDirs) {
      walk(path.join(repoRootDir, dirName), dirName);
    }
    res.json({ files });
  });

  router.get('/repo/file', requireAuth, requireAdmin, (req: Request, res: Response) => {
    const relPath = typeof req.query.path === 'string' ? req.query.path : '';
    const topDir = relPath.split('/')[0] || '';
    if (!allowedArtifactDirs.includes(topDir)) {
      res.status(400).json({ error: 'Invalid artifact directory' });
      return;
    }
    const baseDir = path.resolve(repoRootDir, topDir);
    const resolved = path.resolve(repoRootDir, relPath);
    if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    res.json({ path: relPath, content: fs.readFileSync(resolved, 'utf8') });
  });

  // --- Super Admin Runtime Platform Configuration & Secrets Governance ---
  const runtimeSecretKeyEnum = z.enum([
    'DATABASE_URL',
    'DATABASE_URL_UNPOOLED',
    'JWT_ACCESS_SECRET',
    'JWT_REFRESH_SECRET',
    'PASSWORD_RESET_SECRET',
    'WG_AGENT_SHARED_SECRET',
    'SMTP_PASSWORD',
    'RESEND_API_KEY',
  ]);

  router.get('/admin/runtime-config', requireAuth, requireSuperAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const config = await getAdminRuntimeConfigView(getDb());
      res.json({ config });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load runtime config' });
    }
  });

  router.put('/admin/runtime-config', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = z
      .object({
        appUrl: z.string().min(8).max(300).optional(),
        apiDomain: z.string().min(8).max(300).optional(),
        secondaryAppUrl: z.string().min(8).max(300).optional(),
        secondaryApiDomain: z.string().min(8).max(300).optional(),
        androidPackageName: z.string().min(3).max(160).optional(),
        androidSha256CertFingerprint: z.string().max(1000).optional(),
        smtpHost: z.string().max(200).optional(),
        smtpPort: z.number().int().min(1).max(65535).optional(),
        smtpUser: z.string().max(200).optional(),
        smtpFrom: z.string().max(240).optional(),
        databaseUrl: z.string().max(1000).optional(),
        databaseUrlUnpooled: z.string().max(1000).optional(),
        jwtAccessSecret: z.string().max(512).optional(),
        jwtRefreshSecret: z.string().max(512).optional(),
        passwordResetSecret: z.string().max(512).optional(),
        wgAgentSharedSecret: z.string().max(512).optional(),
        smtpPassword: z.string().max(512).optional(),
        resendApiKey: z.string().max(512).optional(),
        clearSecretKeys: z.array(runtimeSecretKeyEnum).optional(),
      })
      .safeParse(req.body ?? {});

    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid runtime configuration fields', details: parsed.error.flatten() });
      return;
    }

    try {
      const config = await updateRuntimePlatformConfig(
        getDb(),
        { userId: req.auth!.sub, email: req.auth!.email },
        {
          ...parsed.data,
          clearSecretKeys: parsed.data.clearSecretKeys as SecretConfigKey[] | undefined,
        },
      );
      res.json({ ok: true, config });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update runtime configuration' });
    }
  });

  router.post(
    '/admin/runtime-config/rotate-secret',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = z
        .object({
          key: z.enum([
            'JWT_ACCESS_SECRET',
            'JWT_REFRESH_SECRET',
            'PASSWORD_RESET_SECRET',
            'WG_AGENT_SHARED_SECRET',
          ]),
        })
        .safeParse(req.body ?? {});

      if (!parsed.success) {
        res.status(400).json({ error: 'Valid secret key required for rotation' });
        return;
      }

      try {
        const result = await rotateRuntimeSecret(
          getDb(),
          { userId: req.auth!.sub, email: req.auth!.email },
          parsed.data.key,
        );
        res.json({ ok: true, ...result });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Secret rotation failed' });
      }
    },
  );

  router.post(
    '/admin/runtime-config/test-db',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = z
        .object({
          connectionString: z.string().min(12).max(1000),
        })
        .safeParse(req.body ?? {});

      if (!parsed.success) {
        res.status(400).json({ error: 'A valid PostgreSQL connection string is required.' });
        return;
      }

      try {
        const result = await testNeonConnectionUrl(parsed.data.connectionString);
        res.json(result);
      } catch (err) {
        res.status(400).json({
          ok: false,
          latencyMs: -1,
          error: err instanceof Error ? err.message : 'Invalid PostgreSQL connection string',
        });
      }
    },
  );

  attachBillingRoutes(router);
  attachCmsAndUsageRoutes(router);
  attachDeveloperRoutes(router);

  return router;
}

