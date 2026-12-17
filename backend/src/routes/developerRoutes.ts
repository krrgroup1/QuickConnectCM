import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../config/database.js';
import {
  carrierSettings,
  developerApiEntitlements,
  developerApiKeys,
  developerApiPeers,
  developerApiUsageLogs,
  developerProjects,
  dnsSettings,
  userDevices,
  users,
  vpnEntitlements,
  vpnServerLocations,
  vpnServers,
  wireguardPeerAllocations,
  wireguardPeerEvents,
  wireguardPeers,
} from '../database/schema/index.js';
import {
  type AuthenticatedRequest,
  requireAdmin,
  requireAuth,
  requireNeon,
  requireSuperAdmin,
  verifyAccessToken,
} from '../auth/authService.js';
import {
  assertSafeWebhookUrl,
  DEVELOPER_API_SCOPES,
  type DeveloperApiScope,
  dispatchProjectWebhookEvent,
  generateDeveloperClientId,
  generateDeveloperKeyPair,
  generateWebhookSecret,
  getDeveloperWorkspace,
  reconcileDeveloperEntitlement,
  verifyDeveloperApiKeyRequest,
} from '../services/developerApiService.js';
import { sendTransactionalEmail } from '../services/emailService.js';
import { maskSecretValue, sealRuntimeSecret } from '../services/runtimeConfigService.js';
import { sweepExpiredEntitlements, writeSubscriptionAudit } from '../services/subscriptionService.js';
import {
  allocateNextIpv4FromCidr,
  isValidWireGuardPublicKey,
  renderClientTunnelConfig,
  syncPeerWithVpsAgent,
} from '../wireguard/wgManager.js';

interface DevGatewayRequest extends Request {
  devAuth?: Extract<Awaited<ReturnType<typeof verifyDeveloperApiKeyRequest>>, { ok: true }>;
}

function extractDeveloperApiKey(req: Request): string {
  const xApiKey = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '';
  if (xApiKey) return xApiKey;
  const auth = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim();
    if (token.startsWith('qc_sk_')) return token;
  }
  return '';
}

function devGatewayAuth(requiredScope?: DeveloperApiScope) {
  return async (req: DevGatewayRequest, res: Response, next: NextFunction): Promise<void> => {
    const rawKey = extractDeveloperApiKey(req);
    if (!rawKey) {
      res.status(401).json({
        error: 'Missing Developer API key. Provide X-API-Key or Authorization: Bearer qc_sk_... header.',
        code: 'MISSING_API_KEY',
      });
      return;
    }
    if (!rawKey.startsWith('qc_sk_live_') && !rawKey.startsWith('qc_sk_test_')) {
      res.status(401).json({
        error: 'Invalid Developer API key format.',
        code: 'INVALID_API_KEY',
      });
      return;
    }
    if (!requireNeon(res)) return;

    const startedMs = performance.now();
    const db = getDb();
    try {
      const result = await verifyDeveloperApiKeyRequest(db, {
        rawKey,
        requiredScope,
        endpoint: req.path,
        method: req.method,
        ipAddress: req.ip,
        startedMs,
      });

      if (!result.ok) {
        if (result.code === 'SUBSCRIPTION_EXPIRED') {
          // Run automatic expiration sweep so VPN peers & notices reflect expiry immediately
          await sweepExpiredEntitlements(db).catch(() => undefined);
        }
        res.status(result.status).json({ error: result.error, code: result.code });
        return;
      }

      req.devAuth = result;
      next();
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Developer API gateway authentication error',
        code: 'GATEWAY_ERROR',
      });
    }
  };
}

function slugifyProjectName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return `${base || 'app'}-${crypto.randomBytes(3).toString('hex')}`;
}

export function attachDeveloperRoutes(router: express.Router): void {
  // =========================================================================
  // 1. SUBSCRIBER / DEVELOPER SELF-SERVICE API KEYS & PROJECTS PORTAL
  // =========================================================================

  router.get('/developer/workspace', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    await sweepExpiredEntitlements(db);
    const workspace = await getDeveloperWorkspace(db, req.auth!.sub);
    res.json({
      ...workspace,
      availableScopes: DEVELOPER_API_SCOPES,
    });
  });

  router.post('/developer/projects', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const parsed = z
      .object({
        name: z.string().min(2).max(80),
        description: z.string().max(400).optional(),
        webhookUrl: z.string().max(300).optional(),
        allowedOrigins: z.array(z.string().max(160)).max(20).optional(),
      })
      .safeParse(req.body ?? {});

    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid project payload', details: parsed.error.flatten() });
      return;
    }

    const db = getDb();
    const userId = req.auth!.sub;
    await sweepExpiredEntitlements(db);
    const ent = await reconcileDeveloperEntitlement(db, userId);

    if (ent.status !== 'enabled' || ent.maxProjects <= 0) {
      res.status(403).json({
        error:
          ent.status === 'expired'
            ? 'Your Developer API plan has expired. Renew or upgrade your subscription to create projects.'
            : 'Purchase and activate a Developer API plan (e.g. Developer API Starter) to create client projects.',
        code: 'DEVELOPER_PLAN_REQUIRED',
      });
      return;
    }

    const existingProjects = await db
      .select({ id: developerProjects.id })
      .from(developerProjects)
      .where(and(eq(developerProjects.userId, userId), sql`${developerProjects.status} != 'archived'`));

    if (existingProjects.length >= ent.maxProjects) {
      res.status(403).json({
        error: `Maximum client project quota (${ent.maxProjects}) reached on your current plan. Upgrade to add more.`,
        code: 'PROJECT_LIMIT_REACHED',
      });
      return;
    }

    let safeWebhookUrl = '';
    try {
      safeWebhookUrl = await assertSafeWebhookUrl(parsed.data.webhookUrl || '');
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid HTTPS webhook URL' });
      return;
    }

    const clientId = generateDeveloperClientId();
    const rawWebhookSecret = generateWebhookSecret();
    const webhookSecretEncrypted = sealRuntimeSecret(rawWebhookSecret);

    const [project] = await db
      .insert(developerProjects)
      .values({
        userId,
        name: parsed.data.name.trim(),
        slug: slugifyProjectName(parsed.data.name),
        description: (parsed.data.description || '').trim(),
        clientId,
        webhookUrl: safeWebhookUrl,
        webhookSecretEncrypted,
        allowedOriginsJson: (parsed.data.allowedOrigins || []).map((o) => o.trim()).filter(Boolean),
        status: 'active',
      })
      .returning();

    await writeSubscriptionAudit(db, {
      actor: { userId, email: req.auth!.email, role: req.auth!.role },
      targetUserId: userId,
      action: 'DEVELOPER_PROJECT_CREATED',
      entityType: 'developer_projects',
      entityId: project.id,
      afterState: { name: project.name, clientId: project.clientId },
    });

    res.status(201).json({
      project: {
        id: project.id,
        userId: project.userId,
        name: project.name,
        slug: project.slug,
        description: project.description,
        clientId: project.clientId,
        webhookUrl: project.webhookUrl,
        webhookSecretPreview: maskSecretValue(rawWebhookSecret),
        allowedOriginsJson: project.allowedOriginsJson,
        status: project.status,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
      },
      // Shown ONCE to developer
      webhookSecret: rawWebhookSecret,
    });
  });

  router.patch('/developer/projects/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const parsed = z
      .object({
        name: z.string().min(2).max(80).optional(),
        description: z.string().max(400).optional(),
        webhookUrl: z.string().max(300).optional(),
        allowedOrigins: z.array(z.string().max(160)).max(20).optional(),
        status: z.enum(['active', 'disabled', 'paused']).optional(),
      })
      .safeParse(req.body ?? {});

    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid project update fields' });
      return;
    }

    const db = getDb();
    const userId = req.auth!.sub;
    const projectId = String(req.params.id);
    const [existing] = await db
      .select()
      .from(developerProjects)
      .where(and(eq(developerProjects.id, projectId), eq(developerProjects.userId, userId)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Developer project not found.' });
      return;
    }

    if (parsed.data.status === 'active') {
      const ent = await reconcileDeveloperEntitlement(db, userId);
      if (ent.status !== 'enabled') {
        res.status(403).json({
          error: 'Cannot re-activate project while subscription is expired or inactive. Renew or upgrade first.',
        });
        return;
      }
    }

    let safeWebhookUrl = existing.webhookUrl;
    if (parsed.data.webhookUrl !== undefined) {
      try {
        safeWebhookUrl = await assertSafeWebhookUrl(parsed.data.webhookUrl);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid HTTPS webhook URL' });
        return;
      }
    }

    const normalizedStatus =
      parsed.data.status === 'paused' ? 'disabled' : (parsed.data.status ?? existing.status);

    const [updated] = await db
      .update(developerProjects)
      .set({
        name: parsed.data.name?.trim() ?? existing.name,
        description: parsed.data.description !== undefined ? parsed.data.description.trim() : existing.description,
        webhookUrl: safeWebhookUrl,
        allowedOriginsJson:
          parsed.data.allowedOrigins !== undefined
            ? parsed.data.allowedOrigins.map((o) => o.trim()).filter(Boolean)
            : existing.allowedOriginsJson,
        status: normalizedStatus,
        updatedAt: new Date(),
      })
      .where(eq(developerProjects.id, projectId))
      .returning();

    res.json({
      project: {
        id: updated.id,
        userId: updated.userId,
        name: updated.name,
        slug: updated.slug,
        description: updated.description,
        clientId: updated.clientId,
        webhookUrl: updated.webhookUrl,
        webhookSecretPreview: updated.webhookSecretEncrypted ? 'whsec_••••••••' : 'Not configured',
        allowedOriginsJson: updated.allowedOriginsJson,
        status: updated.status,
        createdAt: updated.createdAt,
        updatedAt: updated.updatedAt,
      },
    });
  });

  router.post(
    '/developer/projects/:id/rotate-webhook-secret',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!requireNeon(res)) return;
      const db = getDb();
      const userId = req.auth!.sub;
      const projectId = String(req.params.id);
      const [existing] = await db
        .select()
        .from(developerProjects)
        .where(and(eq(developerProjects.id, projectId), eq(developerProjects.userId, userId)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Developer project not found.' });
        return;
      }

      const rawWebhookSecret = generateWebhookSecret();
      await db
        .update(developerProjects)
        .set({
          webhookSecretEncrypted: sealRuntimeSecret(rawWebhookSecret),
          updatedAt: new Date(),
        })
        .where(eq(developerProjects.id, projectId));

      res.json({
        projectId,
        webhookSecret: rawWebhookSecret,
        webhookSecretPreview: maskSecretValue(rawWebhookSecret),
      });
    },
  );

  router.post('/developer/keys', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const parsed = z
      .object({
        projectId: z.string().uuid(),
        name: z.string().min(2).max(80),
        environment: z.enum(['live', 'sandbox']).default('live'),
        scopes: z.array(z.string()).min(1).max(10).optional(),
        expiresInDays: z.number().int().min(1).max(365).optional(),
      })
      .safeParse(req.body ?? {});

    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid API key payload', details: parsed.error.flatten() });
      return;
    }

    const db = getDb();
    const userId = req.auth!.sub;
    await sweepExpiredEntitlements(db);
    const ent = await reconcileDeveloperEntitlement(db, userId);

    if (ent.status !== 'enabled' || ent.maxApiKeys <= 0) {
      res.status(403).json({
        error:
          ent.status === 'expired'
            ? 'Subscription expired — API key creation is disabled until you renew or upgrade.'
            : 'An active Developer API subscription is required to issue real API keys.',
        code: 'DEVELOPER_PLAN_REQUIRED',
      });
      return;
    }

    const [project] = await db
      .select()
      .from(developerProjects)
      .where(and(eq(developerProjects.id, parsed.data.projectId), eq(developerProjects.userId, userId)))
      .limit(1);

    if (!project || project.status !== 'active') {
      res.status(404).json({ error: 'Active developer project not found for your account.' });
      return;
    }

    const nonRevokedKeys = await db
      .select({ id: developerApiKeys.id })
      .from(developerApiKeys)
      .where(and(eq(developerApiKeys.userId, userId), isNull(developerApiKeys.revokedAt)));

    if (nonRevokedKeys.length >= ent.maxApiKeys) {
      res.status(403).json({
        error: `Maximum active API keys (${ent.maxApiKeys}) reached on your plan. Revoke an unused key or upgrade.`,
        code: 'API_KEY_LIMIT_REACHED',
      });
      return;
    }

    const planAllowedScopes = ent.allowedScopesCsv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const requestedScopes = parsed.data.scopes ?? planAllowedScopes;
    const disallowed = requestedScopes.filter(
      (s) => !DEVELOPER_API_SCOPES.includes(s as DeveloperApiScope) || !planAllowedScopes.includes(s),
    );
    if (disallowed.length > 0) {
      res.status(403).json({
        error: `Scope(s) not permitted by your current plan: ${disallowed.join(', ')}`,
      });
      return;
    }

    const pair = generateDeveloperKeyPair(parsed.data.environment);
    const signingSecretEncrypted = sealRuntimeSecret(pair.rawHmacSigningSecret);

    let keyExpiresAt: Date | null = ent.expiresAt ?? null;
    if (parsed.data.expiresInDays) {
      const customExp = new Date(Date.now() + parsed.data.expiresInDays * 86_400_000);
      keyExpiresAt =
        ent.expiresAt && ent.expiresAt.getTime() < customExp.getTime() ? ent.expiresAt : customExp;
    }

    const [created] = await db
      .insert(developerApiKeys)
      .values({
        projectId: project.id,
        userId,
        name: parsed.data.name.trim(),
        environment: parsed.data.environment,
        publicKeyId: pair.publicKeyId,
        keyPrefix: pair.keyPrefix,
        secretHash: pair.secretHash,
        signingSecretEncrypted,
        scopesJson: requestedScopes,
        status: 'active',
        expiresAt: keyExpiresAt,
      })
      .returning();

    await writeSubscriptionAudit(db, {
      actor: { userId, email: req.auth!.email, role: req.auth!.role },
      targetUserId: userId,
      action: 'DEVELOPER_API_KEY_ISSUED',
      entityType: 'developer_api_keys',
      entityId: created.id,
      afterState: {
        projectId: project.id,
        publicKeyId: created.publicKeyId,
        environment: created.environment,
        scopes: requestedScopes,
      },
    });

    res.status(201).json({
      key: {
        id: created.id,
        projectId: created.projectId,
        name: created.name,
        environment: created.environment,
        publicKeyId: created.publicKeyId,
        keyPrefix: created.keyPrefix,
        maskedSecretKey: `${created.keyPrefix}••••••••••••••••••••`,
        signingSecretPreview: maskSecretValue(pair.rawHmacSigningSecret),
        scopesJson: created.scopesJson,
        status: created.status,
        expiresAt: created.expiresAt,
        createdAt: created.createdAt,
      },
      // Issued ONCE; server never stores plaintext secretKey
      secretKey: pair.rawSecretKey,
      hmacSigningSecret: pair.rawHmacSigningSecret,
    });
  });

  router.post('/developer/keys/:id/rotate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const userId = req.auth!.sub;
    const keyId = String(req.params.id);

    await sweepExpiredEntitlements(db);
    const ent = await reconcileDeveloperEntitlement(db, userId);
    if (ent.status !== 'enabled') {
      res.status(403).json({
        error: 'Cannot rotate API keys while subscription is expired or inactive.',
        code: 'SUBSCRIPTION_EXPIRED',
      });
      return;
    }

    const [existing] = await db
      .select()
      .from(developerApiKeys)
      .where(and(eq(developerApiKeys.id, keyId), eq(developerApiKeys.userId, userId)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'API key not found.' });
      return;
    }

    const envMode = existing.environment === 'sandbox' ? 'sandbox' : 'live';
    const pair = generateDeveloperKeyPair(envMode);
    const signingSecretEncrypted = sealRuntimeSecret(pair.rawHmacSigningSecret);
    const now = new Date();

    const replacement = await db.transaction(async (tx) => {
      await tx
        .update(developerApiKeys)
        .set({ status: 'revoked', pausedReason: 'rotated_by_developer', revokedAt: now })
        .where(eq(developerApiKeys.id, existing.id));

      const [nextKey] = await tx
        .insert(developerApiKeys)
        .values({
          projectId: existing.projectId,
          userId,
          name: `${existing.name} (rotated)`,
          environment: existing.environment,
          publicKeyId: pair.publicKeyId,
          keyPrefix: pair.keyPrefix,
          secretHash: pair.secretHash,
          signingSecretEncrypted,
          scopesJson: existing.scopesJson,
          status: 'active',
          expiresAt: ent.expiresAt ?? existing.expiresAt,
        })
        .returning();

      return nextKey;
    });

    res.status(201).json({
      revokedKeyId: existing.id,
      key: {
        id: replacement.id,
        projectId: replacement.projectId,
        name: replacement.name,
        environment: replacement.environment,
        publicKeyId: replacement.publicKeyId,
        keyPrefix: replacement.keyPrefix,
        maskedSecretKey: `${replacement.keyPrefix}••••••••••••••••••••`,
        signingSecretPreview: maskSecretValue(pair.rawHmacSigningSecret),
        scopesJson: replacement.scopesJson,
        status: replacement.status,
        expiresAt: replacement.expiresAt,
        createdAt: replacement.createdAt,
      },
      secretKey: pair.rawSecretKey,
      hmacSigningSecret: pair.rawHmacSigningSecret,
    });
  });

  router.delete('/developer/keys/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const keyId = String(req.params.id);
    const [existing] = await db
      .select()
      .from(developerApiKeys)
      .where(and(eq(developerApiKeys.id, keyId), eq(developerApiKeys.userId, req.auth!.sub)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'API key not found.' });
      return;
    }

    await db
      .update(developerApiKeys)
      .set({
        status: 'revoked',
        pausedReason: 'revoked_by_owner',
        revokedAt: new Date(),
      })
      .where(eq(developerApiKeys.id, existing.id));

    await writeSubscriptionAudit(db, {
      actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
      targetUserId: req.auth!.sub,
      action: 'DEVELOPER_API_KEY_REVOKED',
      entityType: 'developer_api_keys',
      entityId: existing.id,
      afterState: { status: 'revoked' },
    });

    res.json({ ok: true, id: existing.id });
  });

  // =========================================================================
  // 2. EXTERNAL DEVELOPER API GATEWAY (/api/v1/dev/* — authenticated via qc_sk_*)
  // =========================================================================

  router.get('/dev/whoami', devGatewayAuth(), async (req: DevGatewayRequest, res: Response) => {
    const auth = req.devAuth!;
    res.json({
      ok: true,
      project: {
        id: auth.project.id,
        name: auth.project.name,
        clientId: auth.project.clientId,
        status: auth.project.status,
      },
      apiKeyId: auth.apiKeyId,
      scopes: auth.scopes,
      subscription: {
        status: auth.entitlement.status,
        planId: auth.entitlement.planId,
        expiresAt: auth.entitlement.expiresAt,
      },
      quota: {
        monthlyRequestLimit: auth.entitlement.monthlyRequestLimit,
        monthlyRequestsUsed: auth.entitlement.monthlyRequestsUsed,
        remainingRequests: Math.max(
          0,
          auth.entitlement.monthlyRequestLimit - auth.entitlement.monthlyRequestsUsed,
        ),
        rateLimitPerMin: auth.entitlement.rateLimitPerMin,
      },
    });
  });

  router.get(
    '/dev/servers',
    devGatewayAuth('vpn:servers:read'),
    async (_req: DevGatewayRequest, res: Response) => {
      const db = getDb();
      const [servers, carriers] = await Promise.all([
        db
          .select({
            id: vpnServers.id,
            name: vpnServers.name,
            tier: vpnServers.tier,
            endpointHost: vpnServers.endpointHost,
            udpPort: vpnServers.udpPort,
            publicKey: vpnServers.serverPublicKey,
            mtu: vpnServers.mtu,
            persistentKeepalive: vpnServers.persistentKeepalive,
            bandwidthPolicyMbps: vpnServers.bandwidthPolicyMbps,
            country: vpnServerLocations.country,
            countryCode: vpnServerLocations.countryCode,
            city: vpnServerLocations.city,
          })
          .from(vpnServers)
          .innerJoin(vpnServerLocations, eq(vpnServerLocations.id, vpnServers.locationId))
          .where(eq(vpnServers.status, 'online')),
        db.select().from(carrierSettings).where(eq(carrierSettings.enabled, true)),
      ]);
      res.json({ servers, carriers });
    },
  );

  router.post(
    '/dev/peers',
    devGatewayAuth('vpn:peers:write'),
    async (req: DevGatewayRequest, res: Response) => {
      const auth = req.devAuth!;
      const parsed = z
        .object({
          serverId: z.string().min(2).max(64),
          externalUserId: z.string().min(1).max(120),
          clientPublicKey: z.string().min(40).max(64),
        })
        .safeParse(req.body ?? {});

      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid peer provisioning request', details: parsed.error.flatten() });
        return;
      }
      if (!isValidWireGuardPublicKey(parsed.data.clientPublicKey)) {
        res.status(400).json({ error: 'clientPublicKey must be a valid 32-byte Curve25519 base64 key.' });
        return;
      }

      const db = getDb();
      const outcome = await db.transaction(async (tx) => {
        const [server] = await tx
          .select()
          .from(vpnServers)
          .where(eq(vpnServers.id, parsed.data.serverId))
          .for('update')
          .limit(1);

        if (!server || server.status !== 'online') {
          return { status: 404 as const, error: 'Selected WireGuard server is not online.' };
        }

        const activeRows = await tx
          .select({ assignedIp: wireguardPeers.assignedIp })
          .from(wireguardPeers)
          .where(and(eq(wireguardPeers.serverId, server.id), eq(wireguardPeers.status, 'active')));
        const usedIps = new Set(activeRows.map((r) => String(r.assignedIp).split('/')[0]));
        if (usedIps.size >= server.capacity) {
          return { status: 503 as const, error: 'Server peer capacity reached.' };
        }

        const assignedIp = allocateNextIpv4FromCidr(server.subnetCidr, usedIps);
        if (!assignedIp) {
          return { status: 503 as const, error: 'No IPv4 addresses available in server subnet.' };
        }

        const devDeviceFp = `devapi:${auth.projectId}:${parsed.data.externalUserId.trim().slice(0, 64)}`;
        const [devDevice] = await tx
          .insert(userDevices)
          .values({
            userId: auth.userId,
            deviceFingerprint: devDeviceFp,
            deviceModel: `DevAPI:${auth.project.name.slice(0, 48)}`,
            androidSdk: 0,
            appVersion: 'dev-api-v1',
          })
          .onConflictDoUpdate({
            target: [userDevices.userId, userDevices.deviceFingerprint],
            set: { updatedAt: new Date() },
          })
          .returning();

        const [peer] = await tx
          .insert(wireguardPeers)
          .values({
            userId: auth.userId,
            deviceId: devDevice.id,
            serverId: server.id,
            clientPublicKey: parsed.data.clientPublicKey,
            assignedIp,
            status: 'active',
          })
          .returning();

        await tx.insert(wireguardPeerAllocations).values({
          peerId: peer.id,
          serverId: server.id,
          assignedIp,
        });
        await tx.insert(wireguardPeerEvents).values({
          peerId: peer.id,
          eventType: 'DEV_API_PEER_ALLOCATED',
          detail: `Project ${auth.project.clientId} allocated ${assignedIp} for externalUser=${parsed.data.externalUserId}`,
        });
        await tx.insert(developerApiPeers).values({
          projectId: auth.projectId,
          userId: auth.userId,
          peerId: peer.id,
          externalUserId: parsed.data.externalUserId.trim(),
        });

        const [dns] = await tx.select().from(dnsSettings).where(eq(dnsSettings.id, 'default')).limit(1);
        return { status: 201 as const, peer, server, assignedIp, dns };
      });

      if ('error' in outcome) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }

      const vpsSync = await syncPeerWithVpsAgent({
        managementUrl: outcome.server.managementUrl,
        action: 'add',
        clientPublicKey: parsed.data.clientPublicKey,
        assignedIp: outcome.assignedIp,
      });

      if (auth.project.webhookUrl) {
        void dispatchProjectWebhookEvent({
          project: auth.project,
          event: 'peer.provisioned',
          payload: {
            peerId: outcome.peer.id,
            externalUserId: parsed.data.externalUserId.trim(),
            serverId: outcome.server.id,
            assignedIp: outcome.assignedIp,
          },
        }).catch(() => undefined);
      }

      res.status(201).json({
        peerId: outcome.peer.id,
        assignedIp: outcome.assignedIp,
        externalUserId: parsed.data.externalUserId.trim(),
        vpsAgentSynced: vpsSync.synced,
        vpsAgentMessage: vpsSync.detail,
        server: {
          id: outcome.server.id,
          name: outcome.server.name,
          endpointHost: outcome.server.endpointHost,
          udpPort: outcome.server.udpPort,
          publicKey: outcome.server.serverPublicKey,
        },
        tunnelConfig: renderClientTunnelConfig({
          assignedIp: outcome.assignedIp,
          primaryDns: outcome.dns?.primaryDns || '1.1.1.1',
          secondaryDns: outcome.dns?.secondaryDns || '9.9.9.9',
          mtu: outcome.server.mtu,
          serverPublicKey: outcome.server.serverPublicKey,
          endpointHost: outcome.server.endpointHost,
          endpointPort: outcome.server.udpPort,
          persistentKeepalive: outcome.server.persistentKeepalive,
        }),
      });
    },
  );

  router.delete(
    '/dev/peers/:peerId',
    devGatewayAuth('vpn:peers:write'),
    async (req: DevGatewayRequest, res: Response) => {
      const auth = req.devAuth!;
      const db = getDb();
      const peerId = String(req.params.peerId);

      const [devPeer] = await db
        .select()
        .from(developerApiPeers)
        .where(
          and(
            eq(developerApiPeers.peerId, peerId),
            eq(developerApiPeers.projectId, auth.projectId),
          ),
        )
        .limit(1);

      if (!devPeer) {
        res.status(404).json({ error: 'Peer not found for this developer project.' });
        return;
      }

      const [peer] = await db
        .select()
        .from(wireguardPeers)
        .where(eq(wireguardPeers.id, peerId))
        .limit(1);

      if (!peer) {
        res.status(404).json({ error: 'WireGuard peer record not found.' });
        return;
      }

      await db
        .update(wireguardPeers)
        .set({ status: 'revoked', updatedAt: new Date() })
        .where(eq(wireguardPeers.id, peer.id));
      await db.insert(wireguardPeerEvents).values({
        peerId: peer.id,
        eventType: 'DEV_API_PEER_REVOKED',
        detail: `Revoked by API project ${auth.project.clientId}`,
      });

      const [server] = await db
        .select()
        .from(vpnServers)
        .where(eq(vpnServers.id, peer.serverId))
        .limit(1);
      if (server) {
        await syncPeerWithVpsAgent({
          managementUrl: server.managementUrl,
          action: 'remove',
          clientPublicKey: peer.clientPublicKey,
        });
      }

      res.json({ ok: true, peerId: peer.id, status: 'revoked' });
    },
  );

  router.get(
    '/dev/usage',
    devGatewayAuth('vpn:usage:read'),
    async (req: DevGatewayRequest, res: Response) => {
      const auth = req.devAuth!;
      const db = getDb();
      const [recentLogs, activePeersRows, vpnEntRows] = await Promise.all([
        db
          .select()
          .from(developerApiUsageLogs)
          .where(eq(developerApiUsageLogs.projectId, auth.projectId))
          .orderBy(desc(developerApiUsageLogs.createdAt))
          .limit(25),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(developerApiPeers)
          .innerJoin(wireguardPeers, eq(wireguardPeers.id, developerApiPeers.peerId))
          .where(
            and(
              eq(developerApiPeers.projectId, auth.projectId),
              eq(wireguardPeers.status, 'active'),
            ),
          ),
        db
          .select()
          .from(vpnEntitlements)
          .where(eq(vpnEntitlements.userId, auth.userId))
          .limit(1),
      ]);

      res.json({
        projectId: auth.projectId,
        quota: {
          monthlyRequestLimit: auth.entitlement.monthlyRequestLimit,
          monthlyRequestsUsed: auth.entitlement.monthlyRequestsUsed,
          remainingRequests: Math.max(
            0,
            auth.entitlement.monthlyRequestLimit - auth.entitlement.monthlyRequestsUsed,
          ),
        },
        activeProvisionedPeers: activePeersRows[0]?.count ?? 0,
        vpnGatewayEntitlement: vpnEntRows[0]
          ? {
              status: vpnEntRows[0].status,
              dataQuotaGb: vpnEntRows[0].dataQuotaGb,
              usedBytesTotal: vpnEntRows[0].usedBytesTotal,
              expiresAt: vpnEntRows[0].expiresAt,
            }
          : null,
        recentRequests: recentLogs,
      });
    },
  );

  router.post(
    '/dev/webhooks/test',
    devGatewayAuth('projects:webhooks'),
    async (req: DevGatewayRequest, res: Response) => {
      const auth = req.devAuth!;
      const result = await dispatchProjectWebhookEvent({
        project: auth.project,
        event: 'webhook.test',
        payload: {
          message: 'QuickConnect CM signed webhook verification payload',
          clientId: auth.project.clientId,
          timestamp: new Date().toISOString(),
        },
      });
      res.status(result.delivered ? 200 : 400).json(result);
    },
  );

  // =========================================================================
  // 3. SUPER ADMIN DEVELOPER OVERVIEW, KEY REVOCATION & EMAIL TEST
  // =========================================================================

  router.get('/admin/developer/overview', requireAuth, requireAdmin, async (_req, res) => {
    const db = getDb();
    await sweepExpiredEntitlements(db);

    const [entitlements, projects, keys, usageLogs, usersRows] = await Promise.all([
      db.select().from(developerApiEntitlements).orderBy(desc(developerApiEntitlements.updatedAt)),
      db.select().from(developerProjects).orderBy(desc(developerProjects.createdAt)),
      db.select().from(developerApiKeys).orderBy(desc(developerApiKeys.createdAt)).limit(250),
      db
        .select()
        .from(developerApiUsageLogs)
        .orderBy(desc(developerApiUsageLogs.createdAt))
        .limit(100),
      db.select({ id: users.id, email: users.email }).from(users),
    ]);

    const emailMap = new Map(usersRows.map((u) => [u.id, u.email]));

    res.json({
      entitlements: entitlements.map((e) => ({
        ...e,
        userEmail: emailMap.get(e.userId) ?? 'unknown',
      })),
      projects: projects.map((p) => ({
        id: p.id,
        userId: p.userId,
        userEmail: emailMap.get(p.userId) ?? 'unknown',
        name: p.name,
        slug: p.slug,
        clientId: p.clientId,
        webhookUrl: p.webhookUrl,
        status: p.status,
        createdAt: p.createdAt,
      })),
      keys: keys.map((k) => ({
        id: k.id,
        projectId: k.projectId,
        userId: k.userId,
        userEmail: emailMap.get(k.userId) ?? 'unknown',
        name: k.name,
        environment: k.environment,
        publicKeyId: k.publicKeyId,
        keyPrefix: k.keyPrefix,
        maskedSecretKey: `${k.keyPrefix}••••••••••••••••••••`,
        scopesJson: k.scopesJson,
        status: k.status,
        pausedReason: k.pausedReason,
        lastUsedAt: k.lastUsedAt,
        requestCount: k.requestCount,
        expiresAt: k.expiresAt,
        revokedAt: k.revokedAt,
        createdAt: k.createdAt,
      })),
      usageLogs,
    });
  });

  router.post(
    '/admin/developer/keys/:id/revoke',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const keyId = String(req.params.id);
      const reason = String(req.body?.reason || 'Revoked by Super Admin').trim();
      const [existing] = await db
        .select()
        .from(developerApiKeys)
        .where(eq(developerApiKeys.id, keyId))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Developer API key not found.' });
        return;
      }

      const [updated] = await db
        .update(developerApiKeys)
        .set({
          status: 'revoked',
          pausedReason: reason,
          revokedAt: new Date(),
        })
        .where(eq(developerApiKeys.id, keyId))
        .returning();

      await writeSubscriptionAudit(db, {
        actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
        targetUserId: existing.userId,
        action: 'ADMIN_DEVELOPER_KEY_REVOKED',
        entityType: 'developer_api_keys',
        entityId: existing.id,
        afterState: { status: 'revoked', reason },
        reason,
      });

      res.json({
        ok: true,
        key: {
          id: updated.id,
          projectId: updated.projectId,
          userId: updated.userId,
          name: updated.name,
          environment: updated.environment,
          publicKeyId: updated.publicKeyId,
          keyPrefix: updated.keyPrefix,
          maskedSecretKey: `${updated.keyPrefix}••••••••••••••••`,
          scopesJson: updated.scopesJson,
          status: updated.status,
          pausedReason: updated.pausedReason,
          lastUsedAt: updated.lastUsedAt,
          requestCount: updated.requestCount,
          expiresAt: updated.expiresAt,
          revokedAt: updated.revokedAt,
          createdAt: updated.createdAt,
        },
      });
    },
  );

  router.post(
    '/admin/runtime-config/test-email',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = z
        .object({
          toEmail: z.string().email().max(160),
        })
        .safeParse(req.body ?? {});

      if (!parsed.success) {
        res.status(400).json({ error: 'A valid recipient email address is required.' });
        return;
      }

      const result = await sendTransactionalEmail({
        to: parsed.data.toEmail,
        subject: 'QuickConnect CM — Test Subscription & Expiry Alert',
        bodyText:
          'This is a live test email from QuickConnect CM Config & Diagnostics verifying that expiring-soon reminders and automatic expiration alerts can be delivered cleanly.',
        ctaLabel: 'Open Billing Console',
        ctaPath: '/login',
      });

      res.status(result.sent ? 200 : 400).json(result);
    },
  );

  // =========================================================================
  // 4. SERVERLESS AUTOMATIC EXPIRATION & EMAIL REMINDER CRON ENDPOINT
  // =========================================================================

  const handleCronSweep = async (req: Request, res: Response) => {
    const expectedSecret = process.env.CRON_SECRET?.trim();
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    const cronHeader = typeof req.headers['x-cron-secret'] === 'string' ? req.headers['x-cron-secret'].trim() : '';
    const isVercelCron = req.headers['x-vercel-cron'] === '1';

    let authorized = false;
    if (expectedSecret) {
      if (authHeader === `Bearer ${expectedSecret}` || cronHeader === expectedSecret) {
        authorized = true;
      }
    } else if (isVercelCron) {
      authorized = true;
    }

    if (!authorized && authHeader.toLowerCase().startsWith('bearer ')) {
      try {
        const claims = verifyAccessToken(authHeader.slice(7).trim());
        if (claims.role === 'admin' || claims.role === 'super_admin') {
          authorized = true;
        }
      } catch {
        // Invalid JWT
      }
    }

    if (!authorized) {
      res.status(401).json({ error: 'Unauthorized cron trigger' });
      return;
    }
    if (!requireNeon(res)) return;

    const db = getDb();
    const summary = await sweepExpiredEntitlements(db);
    res.json({ ok: true, timestamp: new Date().toISOString(), ...summary });
  };

  router.get('/cron/expire-plans', handleCronSweep);
  router.post('/cron/expire-plans', handleCronSweep);
}
