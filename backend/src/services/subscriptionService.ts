import crypto from 'node:crypto';
import { and, desc, eq, gt, gte, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { type AppDatabase, getDb, isNeonConfigured } from '../config/database.js';
import {
  adminAuditLogs,
  appSettings,
  blogArticles,
  dataAddonPackages,
  fxExchangeRates,
  notificationConfigs,
  paymentMethods,
  paymentReceipts,
  paymentSubmissions,
  premiumTrials,
  siteConfigs,
  subscriptionApprovals,
  subscriptionAuditLogs,
  subscriptionNotifications,
  subscriptionPlans,
  subscriptionTiers,
  subscriptionTransactions,
  trialActivations,
  trialEligibility,
  userDevices,
  users,
  userSubscriptions,
  vpnEntitlements,
  vpnServers,
  wireguardPeerEvents,
  wireguardPeers,
} from '../database/schema/index.js';
import { seedBaselineReferenceData } from '../database/seed.js';
import { syncPeerWithVpsAgent } from '../wireguard/wgManager.js';
import { sendTransactionalEmail } from './emailService.js';
import { reconcileDeveloperEntitlement } from './developerApiService.js';

export type DbExecutor = AppDatabase | Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

export interface ActorContext {
  userId: string | null;
  email: string;
  role: string;
}

export const ALLOWED_RECEIPT_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
]);

export const MAX_RECEIPT_BYTES = 2 * 1024 * 1024; // 2 MB

declare global {
  var _billingSeedPromise: Promise<void> | undefined;
}

export async function ensureBillingDefaultsSeeded(): Promise<void> {
  if (!isNeonConfigured()) return;
  if (!globalThis._billingSeedPromise) {
    globalThis._billingSeedPromise = (async () => {
      const db = getDb();
      const [tierCheck] = await db.select({ id: subscriptionTiers.id }).from(subscriptionTiers).limit(1);
      const [methodCheck] = await db.select({ id: paymentMethods.id }).from(paymentMethods).limit(1);
      const [siteCheck] = await db.select({ id: siteConfigs.id }).from(siteConfigs).limit(1);
      const [articleCheck] = await db.select({ id: blogArticles.id }).from(blogArticles).limit(1);
      const [addonCheck] = await db.select({ id: dataAddonPackages.id }).from(dataAddonPackages).limit(1);
      const [devPlanCheck] = await db
        .select({ id: subscriptionPlans.id })
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.id, 'plan_dev_starter'))
        .limit(1);
      if (!tierCheck || !methodCheck || !siteCheck || !articleCheck || !addonCheck || !devPlanCheck) {
        await seedBaselineReferenceData();
      }
    })().catch((err) => {
      globalThis._billingSeedPromise = undefined;
      throw err;
    });
  }
  return globalThis._billingSeedPromise;
}

export function computeRemainingClock(
  expiresAt: Date | null | undefined,
  noticeHours = 48,
): {
  remainingMs: number;
  daysRemaining: number;
  hoursRemaining: number;
  isExpired: boolean;
  isExpiringSoon: boolean;
} {
  if (!expiresAt) {
    return {
      remainingMs: 0,
      daysRemaining: 0,
      hoursRemaining: 0,
      isExpired: false,
      isExpiringSoon: false,
    };
  }
  const diff = expiresAt.getTime() - Date.now();
  const remainingMs = Math.max(0, diff);
  const hoursRemaining = Math.ceil(remainingMs / (60 * 60 * 1000));
  const daysRemaining = Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
  const isExpired = diff <= 0;
  const isExpiringSoon = !isExpired && hoursRemaining <= noticeHours;
  return { remainingMs, daysRemaining, hoursRemaining, isExpired, isExpiringSoon };
}

export function resolvePlanEffectivePriceXaf(plan: {
  priceXaf: number;
  promotionalPriceXaf: number | null;
  promotionalEndsAt: Date | null;
}): number {
  if (
    plan.promotionalPriceXaf !== null &&
    plan.promotionalPriceXaf >= 0 &&
    (!plan.promotionalEndsAt || plan.promotionalEndsAt.getTime() > Date.now())
  ) {
    return plan.promotionalPriceXaf;
  }
  return plan.priceXaf;
}

export function convertXafToCurrency(
  amountXaf: number,
  currency: string,
  fxRates: Array<{ id: string; baseCurrency: string; quoteCurrency: string; rate: string }>,
): { expectedAmount: number; fxRateToXaf: number } {
  const upper = currency.trim().toUpperCase();
  if (upper === 'XAF') {
    return { expectedAmount: amountXaf, fxRateToXaf: 1 };
  }
  const direct = fxRates.find((r) => r.baseCurrency === upper && r.quoteCurrency === 'XAF');
  const rate = direct ? Number(direct.rate) : upper === 'USD' ? 615 : upper === 'EUR' ? 655.957 : 1;
  const expectedAmount = Math.max(1, Math.round(amountXaf / rate));
  return { expectedAmount, fxRateToXaf: rate };
}

export async function writeSubscriptionAudit(
  db: DbExecutor,
  params: {
    actor: ActorContext;
    targetUserId?: string | null;
    action: string;
    entityType: string;
    entityId: string;
    beforeState?: unknown;
    afterState?: unknown;
    reason?: string | null;
  },
): Promise<void> {
  await db.insert(subscriptionAuditLogs).values({
    actorUserId: params.actor.userId,
    actorEmail: params.actor.email,
    actorRole: params.actor.role,
    targetUserId: params.targetUserId ?? null,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    beforeState: (params.beforeState ?? null) as Record<string, unknown> | null,
    afterState: (params.afterState ?? null) as Record<string, unknown> | null,
    reason: params.reason ?? null,
  });

  if (params.actor.role === 'admin' || params.actor.role === 'super_admin') {
    await db.insert(adminAuditLogs).values({
      actorUserId: params.actor.userId,
      actorEmail: params.actor.email,
      action: params.action,
      targetType: params.entityType,
      targetId: params.entityId,
      detail: {
        targetUserId: params.targetUserId ?? null,
        reason: params.reason ?? null,
        afterState: params.afterState ?? null,
      },
    });
  }
}

export async function sendSubscriptionNotification(
  db: DbExecutor,
  params: {
    userId: string;
    recipientEmail?: string;
    eventType: string;
    title: string;
    body: string;
    metadata?: Record<string, unknown>;
    skipLiveEmail?: boolean;
  },
): Promise<void> {
  const [cfg] = await db
    .select()
    .from(notificationConfigs)
    .where(eq(notificationConfigs.id, 'default'))
    .limit(1);

  if (!cfg || cfg.inAppEnabled) {
    await db.insert(subscriptionNotifications).values({
      userId: params.userId,
      eventType: params.eventType,
      title: params.title,
      body: params.body,
      channel: 'in_app',
      deliveryStatus: 'delivered',
      metadataJson: params.metadata ?? {},
    });
  }

  if (!cfg || cfg.emailEnabled) {
    let targetEmail = params.recipientEmail?.trim() || '';
    if (!targetEmail) {
      const [uRow] = await db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, params.userId))
        .limit(1);
      targetEmail = uRow?.email || '';
    }

    let deliveryStatus = 'queued';
    let emailMeta: Record<string, unknown> = { ...(params.metadata ?? {}), toEmail: targetEmail || null };

    if (!params.skipLiveEmail && targetEmail) {
      const sendRes = await sendTransactionalEmail({
        to: targetEmail,
        subject: params.title,
        bodyText: params.body,
        senderNameOverride: cfg?.senderName,
        senderEmailOverride: cfg?.senderEmail,
        ctaLabel: 'Open QC VPN Portal',
        ctaPath: '/login',
      });
      deliveryStatus = sendRes.sent
        ? 'delivered'
        : sendRes.provider === 'unconfigured'
        ? 'skipped_not_configured'
        : 'failed';
      emailMeta = {
        ...emailMeta,
        provider: sendRes.provider,
        messageId: sendRes.messageId ?? null,
        error: sendRes.error ?? null,
      };
    }

    await db.insert(subscriptionNotifications).values({
      userId: params.userId,
      eventType: params.eventType,
      title: params.title,
      body: params.body,
      channel: 'email',
      deliveryStatus,
      metadataJson: emailMeta,
    });
  }

  if (cfg?.smsEnabled) {
    const webhook = cfg.smsWebhookUrl.trim();
    let deliveryStatus = 'skipped_not_configured';
    if (webhook && webhook.startsWith('https://')) {
      try {
        const resp = await fetch(webhook, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: params.userId,
            eventType: params.eventType,
            title: params.title,
            body: params.body,
          }),
          signal: AbortSignal.timeout(3000),
        });
        deliveryStatus = resp.ok ? 'delivered' : 'failed';
      } catch {
        deliveryStatus = 'failed';
      }
    }
    await db.insert(subscriptionNotifications).values({
      userId: params.userId,
      eventType: params.eventType,
      title: params.title,
      body: params.body,
      channel: 'sms',
      deliveryStatus,
      metadataJson: params.metadata ?? {},
    });
  }
}

export async function revokeUserActivePeers(
  db: AppDatabase,
  params: { userId: string; reason: string; includeFreePeers?: boolean },
): Promise<{ revokedCount: number; vpsFailures: string[] }> {
  const activePeers = await db
    .select({
      id: wireguardPeers.id,
      serverId: wireguardPeers.serverId,
      clientPublicKey: wireguardPeers.clientPublicKey,
      serverTier: vpnServers.tier,
      managementUrl: vpnServers.managementUrl,
    })
    .from(wireguardPeers)
    .innerJoin(vpnServers, eq(vpnServers.id, wireguardPeers.serverId))
    .where(and(eq(wireguardPeers.userId, params.userId), eq(wireguardPeers.status, 'active')));

  const targetPeers = params.includeFreePeers
    ? activePeers
    : activePeers.filter((p) => p.serverTier === 'premium');

  const vpsFailures: string[] = [];
  for (const peer of targetPeers) {
    await db
      .update(wireguardPeers)
      .set({ status: 'revoked', updatedAt: new Date() })
      .where(eq(wireguardPeers.id, peer.id));
    await db.insert(wireguardPeerEvents).values({
      peerId: peer.id,
      eventType: 'PEER_REVOKED_AUTO',
      detail: params.reason,
    });
    if (peer.managementUrl) {
      const syncRes = await syncPeerWithVpsAgent({
        managementUrl: peer.managementUrl,
        action: 'remove',
        clientPublicKey: peer.clientPublicKey,
      });
      if (!syncRes.synced) {
        vpsFailures.push(`${peer.serverId}: ${syncRes.detail}`);
      }
    }
  }
  return { revokedCount: targetPeers.length, vpsFailures };
}

export async function reconcileUserEntitlement(
  db: DbExecutor,
  userId: string,
): Promise<typeof vpnEntitlements.$inferSelect> {
  const now = new Date();
  const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!userRow || userRow.accountStatus !== 'active') {
    const [existing] = await db
      .insert(vpnEntitlements)
      .values({
        userId,
        sourceType: 'none',
        status: 'suspended',
        maxDevices: 0,
        maxConnections: 0,
        bandwidthLimitMbps: 0,
        dataQuotaGb: 0,
        priorityLevel: 0,
        allowedServerTiersCsv: '',
        allowedLocationIdsJson: [],
        allowedProtocolsCsv: '',
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: vpnEntitlements.userId,
        set: {
          sourceType: 'none',
          status: 'suspended',
          maxDevices: 0,
          maxConnections: 0,
          allowedServerTiersCsv: '',
          updatedAt: now,
        },
      })
      .returning();
    await reconcileDeveloperEntitlement(db, userId);
    return existing;
  }

  // 1. Check active paid subscription
  const [activeSub] = await db
    .select()
    .from(userSubscriptions)
    .where(
      and(
        eq(userSubscriptions.userId, userId),
        eq(userSubscriptions.status, 'active'),
        gt(userSubscriptions.expiresAt, now),
      ),
    )
    .orderBy(desc(userSubscriptions.expiresAt))
    .limit(1);

  if (activeSub) {
    const [plan] = await db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.id, activeSub.planId))
      .limit(1);
    const tierId = activeSub.tierId || plan?.tierId || null;
    const [tier] = tierId
      ? await db.select().from(subscriptionTiers).where(eq(subscriptionTiers.id, tierId)).limit(1)
      : [undefined];

    const allowedLocs =
      plan && plan.allowedLocationIdsJson.length > 0
        ? plan.allowedLocationIdsJson
        : tier?.allowedLocationIdsJson ?? [];

    const payload = {
      sourceType: 'paid_subscription' as const,
      sourceId: activeSub.id,
      planId: plan?.id ?? null,
      tierId: tier?.id ?? tierId,
      status: 'enabled' as const,
      maxDevices: plan?.maxDevices ?? tier?.maxDevices ?? 3,
      maxConnections: plan?.maxSimultaneousConnections ?? tier?.connectionCapacity ?? 3,
      bandwidthLimitMbps: plan?.unlimitedBandwidth
        ? 0
        : plan?.bandwidthLimitMbps ?? tier?.maxBandwidthMbps ?? 150,
      dataQuotaGb: plan?.unlimitedData ? 0 : plan?.dataQuotaGb ?? 150,
      unlimitedBandwidth: plan?.unlimitedBandwidth ?? false,
      unlimitedData: plan?.unlimitedData ?? false,
      throttleLimitMbps: plan?.throttleOnQuotaMbps ?? 0,
      quotaEnforcementMode:
        plan && plan.throttleOnQuotaMbps > 0 ? 'throttle' : ('hard_cap' as const),
      priorityLevel: plan?.priorityLevel ?? tier?.serverPriority ?? 65,
      allowedServerTiersCsv: plan?.allowedServerTiersCsv || tier?.allowedServerTiersCsv || 'free,premium',
      allowedLocationIdsJson: allowedLocs,
      allowedProtocolsCsv: plan?.allowedProtocolsCsv || tier?.allowedProtocolsCsv || 'wireguard',
      expiresAt: activeSub.expiresAt,
      lastSyncedAt: now,
      provisioningError: null,
      updatedAt: now,
    };

    const [ent] = await db
      .insert(vpnEntitlements)
      .values({ userId, ...payload, lastProvisionedAt: now })
      .onConflictDoUpdate({ target: vpnEntitlements.userId, set: payload })
      .returning();
    await reconcileDeveloperEntitlement(db, userId);
    return ent;
  }

  // 2. Check active free trial
  const [activeTrial] = await db
    .select()
    .from(premiumTrials)
    .where(
      and(
        eq(premiumTrials.userId, userId),
        eq(premiumTrials.status, 'active'),
        gt(premiumTrials.expiresAt, now),
      ),
    )
    .limit(1);

  if (activeTrial) {
    const [settings] = await db.select().from(appSettings).where(eq(appSettings.id, 'default')).limit(1);
    const tierId = activeTrial.tierId || settings?.trialTierId || 'tier_advanced';
    const [tier] = await db
      .select()
      .from(subscriptionTiers)
      .where(eq(subscriptionTiers.id, tierId))
      .limit(1);

    const payload = {
      sourceType: 'free_trial' as const,
      sourceId: activeTrial.id,
      planId: null,
      tierId: tier?.id ?? tierId,
      status: 'enabled' as const,
      maxDevices: settings?.trialMaxDevices ?? tier?.maxDevices ?? 2,
      maxConnections: tier?.connectionCapacity ?? settings?.trialMaxDevices ?? 2,
      bandwidthLimitMbps: settings?.trialBandwidthMbps ?? tier?.maxBandwidthMbps ?? 150,
      dataQuotaGb: settings?.trialDataQuotaGb ?? 25,
      unlimitedBandwidth: false,
      unlimitedData: false,
      priorityLevel: tier?.serverPriority ?? 65,
      allowedServerTiersCsv: tier?.allowedServerTiersCsv || 'free,premium',
      allowedLocationIdsJson: tier?.allowedLocationIdsJson ?? [],
      allowedProtocolsCsv: tier?.allowedProtocolsCsv || 'wireguard',
      expiresAt: activeTrial.expiresAt,
      lastSyncedAt: now,
      provisioningError: null,
      updatedAt: now,
    };

    const [ent] = await db
      .insert(vpnEntitlements)
      .values({ userId, ...payload, lastProvisionedAt: now })
      .onConflictDoUpdate({ target: vpnEntitlements.userId, set: payload })
      .returning();
    await reconcileDeveloperEntitlement(db, userId);
    return ent;
  }

  // 3. Enforce strict lockout when prior paid subscription or free trial has expired / was suspended / cancelled
  const [latestSub] = await db
    .select()
    .from(userSubscriptions)
    .where(eq(userSubscriptions.userId, userId))
    .orderBy(desc(userSubscriptions.updatedAt))
    .limit(1);

  const [latestTrial] = await db
    .select()
    .from(premiumTrials)
    .where(eq(premiumTrials.userId, userId))
    .limit(1);

  const [freePlan] = await db
    .select()
    .from(subscriptionPlans)
    .where(and(eq(subscriptionPlans.priceXaf, 0), eq(subscriptionPlans.active, true)))
    .limit(1);

  // If latest subscription was suspended by Super Admin, enforce suspension on entitlement
  if (latestSub && latestSub.status === 'suspended') {
    const suspendedSet = {
      sourceType: 'none' as const,
      sourceId: latestSub.id,
      planId: latestSub.planId,
      tierId: latestSub.tierId,
      status: 'suspended' as const,
      maxDevices: 0,
      maxConnections: 0,
      bandwidthLimitMbps: 0,
      dataQuotaGb: 0,
      unlimitedBandwidth: false,
      unlimitedData: false,
      priorityLevel: 0,
      allowedServerTiersCsv: '',
      allowedLocationIdsJson: [] as string[],
      allowedProtocolsCsv: '',
      expiresAt: latestSub.expiresAt,
      lastSyncedAt: now,
      provisioningError: latestSub.suspendedReason || 'Subscription suspended',
      updatedAt: now,
    };
    const [ent] = await db
      .insert(vpnEntitlements)
      .values({ userId, ...suspendedSet })
      .onConflictDoUpdate({
        target: vpnEntitlements.userId,
        set: suspendedSet,
      })
      .returning();
    await reconcileDeveloperEntitlement(db, userId);
    return ent;
  }

  // 2b. Ad-supported Free & Unlimited VPN service tier (defaults ON when configured in Super Admin).
  // Users still bring their own Wi-Fi or mobile data bundle; zero carrier-billing bypasses.
  const [siteCfg] = await db
    .select({ freeUnlimitedVpnEnabled: siteConfigs.freeUnlimitedVpnEnabled })
    .from(siteConfigs)
    .where(eq(siteConfigs.id, 'default'))
    .limit(1);
  const freeUnlimitedEnabled = siteCfg?.freeUnlimitedVpnEnabled ?? true;

  if (freeUnlimitedEnabled) {
    const freeUnlimitedPayload = {
      sourceType: 'free_tier' as const,
      sourceId: null,
      planId: freePlan?.id ?? null,
      tierId: freePlan?.tierId ?? 'tier_basic',
      status: 'enabled' as const,
      maxDevices: 5,
      maxConnections: 5,
      bandwidthLimitMbps: 0,
      dataQuotaGb: 0,
      unlimitedBandwidth: true,
      unlimitedData: true,
      throttleLimitMbps: 0,
      quotaEnforcementMode: 'hard_cap' as const,
      priorityLevel: 50,
      allowedServerTiersCsv: 'free,premium',
      allowedLocationIdsJson: [] as string[],
      allowedProtocolsCsv: 'wireguard',
      expiresAt: null,
      lastSyncedAt: now,
      provisioningError: null,
      updatedAt: now,
    };
    const [ent] = await db
      .insert(vpnEntitlements)
      .values({ userId, ...freeUnlimitedPayload, lastProvisionedAt: now })
      .onConflictDoUpdate({
        target: vpnEntitlements.userId,
        set: freeUnlimitedPayload,
      })
      .returning();
    await reconcileDeveloperEntitlement(db, userId);
    return ent;
  }

  const subExpiredOrEnded =
    latestSub &&
    (latestSub.status === 'expired' ||
      latestSub.status === 'cancelled' ||
      (latestSub.status === 'active' && latestSub.expiresAt.getTime() <= now.getTime()));
  const trialExpiredOrRevoked =
    latestTrial &&
    (latestTrial.status === 'expired' ||
      latestTrial.status === 'revoked' ||
      (latestTrial.status === 'active' && latestTrial.expiresAt.getTime() <= now.getTime()));

  // Strict automatic plan expiration rule: once a subscription or trial expires, ALL activity stops until renewal/upgrade.
  if (subExpiredOrEnded || trialExpiredOrRevoked) {
    const endedStatus = latestSub?.status === 'cancelled' ? ('cancelled' as const) : ('expired' as const);
    const expiredSet = {
      sourceType: 'none' as const,
      sourceId: latestSub?.id ?? latestTrial?.id ?? null,
      planId: latestSub?.planId ?? null,
      tierId: latestSub?.tierId ?? latestTrial?.tierId ?? null,
      status: endedStatus,
      maxDevices: 0,
      maxConnections: 0,
      bandwidthLimitMbps: 0,
      dataQuotaGb: 0,
      unlimitedBandwidth: false,
      unlimitedData: false,
      priorityLevel: 0,
      allowedServerTiersCsv: '',
      allowedLocationIdsJson: [] as string[],
      allowedProtocolsCsv: '',
      expiresAt: latestSub?.expiresAt ?? latestTrial?.expiresAt ?? null,
      lastSyncedAt: now,
      provisioningError: 'Plan expired — all VPN and API activity stopped until renewal or upgrade.',
      updatedAt: now,
    };
    const [ent] = await db
      .insert(vpnEntitlements)
      .values({ userId, ...expiredSet })
      .onConflictDoUpdate({ target: vpnEntitlements.userId, set: expiredSet })
      .returning();
    await reconcileDeveloperEntitlement(db, userId);
    return ent;
  }

  // Brand-new subscriber onboarding (no prior expired sub or expired trial): initial free-tier baseline if configured
  const [ent] = await db
    .insert(vpnEntitlements)
    .values({
      userId,
      sourceType: freePlan ? 'free_tier' : 'none',
      sourceId: freePlan?.id ?? null,
      planId: freePlan?.id ?? null,
      tierId: freePlan?.tierId ?? 'tier_basic',
      status: freePlan ? 'enabled' : 'disabled',
      maxDevices: freePlan?.maxDevices ?? 1,
      maxConnections: freePlan?.maxSimultaneousConnections ?? 1,
      bandwidthLimitMbps: freePlan?.bandwidthLimitMbps ?? 20,
      dataQuotaGb: freePlan?.dataQuotaGb ?? 5,
      unlimitedBandwidth: freePlan?.unlimitedBandwidth ?? false,
      unlimitedData: freePlan?.unlimitedData ?? false,
      priorityLevel: freePlan?.priorityLevel ?? 20,
      allowedServerTiersCsv: freePlan?.allowedServerTiersCsv ?? 'free',
      allowedLocationIdsJson: freePlan?.allowedLocationIdsJson ?? [],
      allowedProtocolsCsv: freePlan?.allowedProtocolsCsv ?? 'wireguard',
      expiresAt: null,
      lastSyncedAt: now,
      provisioningError: null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: vpnEntitlements.userId,
      set: {
        sourceType: freePlan ? 'free_tier' : 'none',
        sourceId: freePlan?.id ?? null,
        planId: freePlan?.id ?? null,
        tierId: freePlan?.tierId ?? 'tier_basic',
        status: freePlan ? 'enabled' : 'disabled',
        maxDevices: freePlan?.maxDevices ?? 1,
        maxConnections: freePlan?.maxSimultaneousConnections ?? 1,
        bandwidthLimitMbps: freePlan?.bandwidthLimitMbps ?? 20,
        dataQuotaGb: freePlan?.dataQuotaGb ?? 5,
        unlimitedBandwidth: freePlan?.unlimitedBandwidth ?? false,
        unlimitedData: freePlan?.unlimitedData ?? false,
        priorityLevel: freePlan?.priorityLevel ?? 20,
        allowedServerTiersCsv: freePlan?.allowedServerTiersCsv ?? 'free',
        allowedLocationIdsJson: freePlan?.allowedLocationIdsJson ?? [],
        allowedProtocolsCsv: freePlan?.allowedProtocolsCsv ?? 'wireguard',
        expiresAt: null,
        lastSyncedAt: now,
        provisioningError: null,
        updatedAt: now,
      },
    })
    .returning();
  await reconcileDeveloperEntitlement(db, userId);
  return ent;
}

export async function sweepExpiredEntitlements(db: AppDatabase): Promise<{
  expiredTrials: number;
  expiredSubscriptions: number;
  revokedPeers: number;
  remindersSent: number;
}> {
  const now = new Date();
  let expiredTrials = 0;
  let expiredSubscriptions = 0;
  let revokedPeers = 0;
  let remindersSent = 0;

  const [settings] = await db.select().from(appSettings).where(eq(appSettings.id, 'default')).limit(1);
  const [notifCfg] = await db
    .select()
    .from(notificationConfigs)
    .where(eq(notificationConfigs.id, 'default'))
    .limit(1);
  const trialNoticeHours =
    settings?.trialExpiringNoticeHours ?? Math.max(12, (notifCfg?.trialExpiringDaysBefore ?? 2) * 24);
  const subNoticeDays = Math.max(1, notifCfg?.subscriptionExpiringDaysBefore ?? 3);
  const subNoticeHours = subNoticeDays * 24;

  // 1. Expire elapsed active trials — stops all activity until subscriber upgrades or renews
  const elapsedTrials = await db
    .select()
    .from(premiumTrials)
    .where(and(eq(premiumTrials.status, 'active'), lte(premiumTrials.expiresAt, now)));

  for (const trial of elapsedTrials) {
    const updated = await db
      .update(premiumTrials)
      .set({ status: 'expired', updatedAt: now })
      .where(and(eq(premiumTrials.id, trial.id), eq(premiumTrials.status, 'active')))
      .returning();

    if (updated.length > 0) {
      expiredTrials += 1;
      const nextEnt = await reconcileUserEntitlement(db, trial.userId);
      const rev = await revokeUserActivePeers(db, {
        userId: trial.userId,
        reason: '7-day free trial expired automatically — all activity stopped',
        includeFreePeers: nextEnt.status !== 'enabled',
      });
      revokedPeers += rev.revokedCount;
      await sendSubscriptionNotification(db, {
        userId: trial.userId,
        eventType: 'trial_expired',
        title: 'Free Trial Expired — Service Paused',
        body: 'Your QC VPN free trial has expired and all VPN connections have stopped until you upgrade to a subscription plan.',
        metadata: { trialId: trial.id, revokedPeers: rev.revokedCount },
      });
      await writeSubscriptionAudit(db, {
        actor: { userId: null, email: 'system@quickconnectcm.online', role: 'system' },
        targetUserId: trial.userId,
        action: 'TRIAL_EXPIRED_AUTO',
        entityType: 'premium_trials',
        entityId: trial.id,
        afterState: { status: 'expired', revokedPeers: rev.revokedCount },
      });
    }
  }

  // 2. Trial approaching expiration notifications (in-app + email)
  const trialNoticeThreshold = new Date(now.getTime() + trialNoticeHours * 60 * 60 * 1000);
  const expiringTrials = await db
    .select()
    .from(premiumTrials)
    .where(
      and(
        eq(premiumTrials.status, 'active'),
        gt(premiumTrials.expiresAt, now),
        lte(premiumTrials.expiresAt, trialNoticeThreshold),
        isNull(premiumTrials.reminderSentAt),
      ),
    );
  for (const trial of expiringTrials) {
    const clock = computeRemainingClock(trial.expiresAt, trialNoticeHours);
    await db
      .update(premiumTrials)
      .set({ reminderSentAt: now, updatedAt: now })
      .where(eq(premiumTrials.id, trial.id));
    await sendSubscriptionNotification(db, {
      userId: trial.userId,
      eventType: 'trial_expiring',
      title: 'Action Required: Your Free Trial Will Soon Expire',
      body: `Your QC VPN free trial expires in ${clock.hoursRemaining} hours (${clock.daysRemaining} day(s) remaining) on ${trial.expiresAt.toUTCString()}. Renew or choose a paid plan now so your VPN access does not stop.`,
      metadata: { trialId: trial.id, expiresAt: trial.expiresAt.toISOString() },
    });
    remindersSent += 1;
  }

  // 3. Paid subscriptions approaching expiration notifications (in-app + transactional email)
  const subNoticeThreshold = new Date(now.getTime() + subNoticeHours * 60 * 60 * 1000);
  const expiringSubs = await db
    .select({
      sub: userSubscriptions,
      planName: subscriptionPlans.name,
    })
    .from(userSubscriptions)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, userSubscriptions.planId))
    .where(
      and(
        eq(userSubscriptions.status, 'active'),
        eq(userSubscriptions.autoExpire, true),
        gt(userSubscriptions.expiresAt, now),
        lte(userSubscriptions.expiresAt, subNoticeThreshold),
        isNull(userSubscriptions.reminderSentAt),
      ),
    );

  for (const { sub, planName } of expiringSubs) {
    const clock = computeRemainingClock(sub.expiresAt, subNoticeHours);
    await db
      .update(userSubscriptions)
      .set({ reminderSentAt: now, updatedAt: now })
      .where(eq(userSubscriptions.id, sub.id));
    await sendSubscriptionNotification(db, {
      userId: sub.userId,
      eventType: 'subscription_expiring',
      title: `Renewal Alert: Your ${planName} Plan Will Soon Expire`,
      body: `Your QC VPN "${planName}" subscription expires in ${clock.daysRemaining} day(s) (${clock.hoursRemaining} hours) on ${sub.expiresAt.toUTCString()}. When your plan expires, all VPN tunnels and Developer API keys stop automatically until you renew or upgrade.`,
      metadata: {
        subscriptionId: sub.id,
        planId: sub.planId,
        planName,
        expiresAt: sub.expiresAt.toISOString(),
        hoursRemaining: clock.hoursRemaining,
      },
    });
    remindersSent += 1;
  }

  // 4. Expire elapsed paid subscriptions with autoExpire=true — stops ALL VPN & Developer API activity immediately
  const elapsedSubs = await db
    .select()
    .from(userSubscriptions)
    .where(
      and(
        eq(userSubscriptions.status, 'active'),
        eq(userSubscriptions.autoExpire, true),
        lte(userSubscriptions.expiresAt, now),
      ),
    );

  for (const sub of elapsedSubs) {
    const updated = await db
      .update(userSubscriptions)
      .set({ status: 'expired', expiredNoticeSentAt: now, updatedAt: now })
      .where(and(eq(userSubscriptions.id, sub.id), eq(userSubscriptions.status, 'active')))
      .returning();

    if (updated.length > 0) {
      expiredSubscriptions += 1;
      const nextEnt = await reconcileUserEntitlement(db, sub.userId);
      const fellBackToFreeUnlimited = nextEnt.status === 'enabled' && nextEnt.unlimitedData;
      if (nextEnt.status !== 'enabled') {
        const rev = await revokeUserActivePeers(db, {
          userId: sub.userId,
          reason: `Subscription ${sub.id} expired at ${sub.expiresAt.toISOString()} — all activity stopped`,
          includeFreePeers: true,
        });
        revokedPeers += rev.revokedCount;
      }
      await sendSubscriptionNotification(db, {
        userId: sub.userId,
        eventType: 'subscription_expired',
        title: fellBackToFreeUnlimited
          ? 'Paid Plan Ended — Switched to Free Unlimited VPN'
          : 'Plan Expired — All VPN & API Activity Stopped',
        body: fellBackToFreeUnlimited
          ? 'Your paid QC VPN plan has ended. Your VPN access continues on the free, unlimited ad-supported tier (using your own Wi-Fi or mobile data). Paid Developer API keys require renewal.'
          : 'Your QC VPN subscription has expired. All active WireGuard connections and Developer API keys have been paused until you submit a renewal or upgrade payment.',
        metadata: { subscriptionId: sub.id, expiresAt: sub.expiresAt.toISOString() },
      });
      await writeSubscriptionAudit(db, {
        actor: { userId: null, email: 'system@quickconnectcm.online', role: 'system' },
        targetUserId: sub.userId,
        action: 'SUBSCRIPTION_EXPIRED_AUTO',
        entityType: 'user_subscriptions',
        entityId: sub.id,
        afterState: { status: 'expired', expiredNoticeSentAt: now.toISOString() },
      });
    }
  }

  return { expiredTrials, expiredSubscriptions, revokedPeers, remindersSent };
}

export async function activateFreeTrialForUser(
  db: AppDatabase,
  params: {
    userId: string;
    deviceFingerprint: string;
    actor: ActorContext;
  },
): Promise<{ status: 201; trial: typeof premiumTrials.$inferSelect; entitlement: typeof vpnEntitlements.$inferSelect } | { status: 400 | 403 | 409; error: string }> {
  const [settings] = await db.select().from(appSettings).where(eq(appSettings.id, 'default')).limit(1);
  if (settings && !settings.trialsEnabled) {
    return { status: 403, error: 'Free trials are currently disabled by the administrator.' };
  }

  const trialDays = Math.max(1, settings?.trialDurationDays ?? 7);
  const minEligibilityMb = settings?.minTrialEligibilityMb ?? 0;
  const enforceDeviceFp = settings?.trialEnforceDeviceFingerprint ?? true;
  const trialTierId = settings?.trialTierId ?? 'tier_advanced';
  const now = new Date();
  const expiresAt = new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000);

  const txOutcome = await db.transaction(async (tx) => {
    const [existingAccountTrial] = await tx
      .select()
      .from(premiumTrials)
      .where(eq(premiumTrials.userId, params.userId))
      .limit(1);

    if (existingAccountTrial) {
      return {
        status: 409 as const,
        error: `Free trial already used by this account (status: ${existingAccountTrial.status}).`,
      };
    }

    if (enforceDeviceFp) {
      const [existingDeviceTrial] = await tx
        .select()
        .from(premiumTrials)
        .where(eq(premiumTrials.deviceFingerprint, params.deviceFingerprint))
        .limit(1);
      if (existingDeviceTrial) {
        return {
          status: 409 as const,
          error: 'A free trial has already been activated on this device.',
        };
      }
    }

    const [elig] = await tx
      .select()
      .from(trialEligibility)
      .where(eq(trialEligibility.userId, params.userId))
      .limit(1);

    if (elig && !elig.eligible) {
      return { status: 403 as const, error: elig.reason || 'Account is not eligible for free trial.' };
    }
    if (minEligibilityMb > 0 && (elig?.verifiedVpnDataMb ?? 0) < minEligibilityMb) {
      return {
        status: 403 as const,
        error: `Minimum ${minEligibilityMb} MB verified VPN usage required before activating trial.`,
      };
    }

    // Also block trial if user already had an active paid subscription
    const [existingPaid] = await tx
      .select({ id: userSubscriptions.id })
      .from(userSubscriptions)
      .where(
        and(
          eq(userSubscriptions.userId, params.userId),
          eq(userSubscriptions.status, 'active'),
          gt(userSubscriptions.expiresAt, now),
        ),
      )
      .limit(1);
    if (existingPaid) {
      return { status: 409 as const, error: 'Account already has an active paid subscription.' };
    }

    const effectiveFingerprint = enforceDeviceFp
      ? params.deviceFingerprint
      : `${params.deviceFingerprint}:${params.userId.slice(0, 8)}`;

    const [trial] = await tx
      .insert(premiumTrials)
      .values({
        userId: params.userId,
        deviceFingerprint: effectiveFingerprint,
        status: 'active',
        durationDays: trialDays,
        tierId: trialTierId,
        activatedAt: now,
        expiresAt,
        updatedAt: now,
      })
      .returning();

    await tx.insert(trialActivations).values({
      trialId: trial.id,
      userId: params.userId,
      deviceFingerprint: effectiveFingerprint,
    });

    const entitlement = await reconcileUserEntitlement(tx, params.userId);

    await sendSubscriptionNotification(tx, {
      userId: params.userId,
      eventType: 'trial_activated',
      title: `${trialDays}-Day Free Trial Activated`,
      body: `Your ${trialDays}-day QC VPN free trial is active until ${expiresAt.toUTCString()}.`,
      metadata: { trialId: trial.id, expiresAt: expiresAt.toISOString(), durationDays: trialDays },
      skipLiveEmail: true,
    });

    await writeSubscriptionAudit(tx, {
      actor: params.actor,
      targetUserId: params.userId,
      action: 'TRIAL_ACTIVATED',
      entityType: 'premium_trials',
      entityId: trial.id,
      afterState: { status: 'active', durationDays: trialDays, expiresAt: expiresAt.toISOString() },
    });

    return { status: 201 as const, trial, entitlement };
  });

  if (!('error' in txOutcome) && params.actor.email) {
    void sendTransactionalEmail({
      to: params.actor.email,
      subject: `${trialDays}-Day Free Trial Activated`,
      bodyText: `Your ${trialDays}-day QC VPN free trial is active until ${expiresAt.toUTCString()}.`,
    }).catch(() => undefined);
  }
  return txOutcome;
}

export async function submitManualPayment(
  db: AppDatabase,
  params: {
    userId: string;
    actor: ActorContext;
    planId: string;
    paymentMethodId: string;
    amount: number;
    currency: string;
    transactionReference: string;
    senderNumber: string;
    paymentDate: Date;
    userNotes?: string;
    receipt?: {
      fileName: string;
      mimeType: string;
      base64Content: string;
    } | null;
  },
): Promise<
  | { status: 201; submission: typeof paymentSubmissions.$inferSelect; subscription: typeof userSubscriptions.$inferSelect }
  | { status: 400 | 404 | 409; error: string }
> {
  const cleanRef = params.transactionReference.trim();
  const cleanSender = params.senderNumber.trim();
  const cleanCurrency = params.currency.trim().toUpperCase();
  if (cleanRef.length < 3 || cleanRef.length > 120) {
    return { status: 400, error: 'Transaction reference must be 3 to 120 characters.' };
  }
  if (cleanSender.length < 4 || cleanSender.length > 64) {
    return { status: 400, error: 'Sender phone number or account identifier is required.' };
  }

  let receiptBytes: Buffer | null = null;
  if (params.receipt) {
    if (!ALLOWED_RECEIPT_MIME_TYPES.has(params.receipt.mimeType)) {
      return { status: 400, error: 'Receipt must be PNG, JPEG, WEBP, or PDF.' };
    }
    const stripped = params.receipt.base64Content.replace(/^data:[^;]+;base64,/, '');
    receiptBytes = Buffer.from(stripped, 'base64');
    if (receiptBytes.length === 0 || receiptBytes.length > MAX_RECEIPT_BYTES) {
      return { status: 400, error: 'Receipt file must be non-empty and under 2 MB.' };
    }
  }

  return db.transaction(async (tx) => {
    const [plan] = await tx
      .select()
      .from(subscriptionPlans)
      .where(
        and(
          eq(subscriptionPlans.id, params.planId),
          eq(subscriptionPlans.active, true),
          eq(subscriptionPlans.archived, false),
        ),
      )
      .limit(1);

    if (!plan || plan.priceXaf <= 0) {
      return { status: 404 as const, error: 'Selected paid subscription plan is unavailable.' };
    }

    const [method] = await tx
      .select()
      .from(paymentMethods)
      .where(and(eq(paymentMethods.id, params.paymentMethodId), eq(paymentMethods.enabled, true)))
      .limit(1);

    if (!method) {
      return { status: 404 as const, error: 'Selected payment method is not enabled.' };
    }

    const supportedCurrencies = method.supportedCurrenciesCsv
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    if (!supportedCurrencies.includes(cleanCurrency)) {
      return {
        status: 400 as const,
        error: `Currency ${cleanCurrency} is not supported by ${method.name}. Supported: ${method.supportedCurrenciesCsv}`,
      };
    }

    if (method.receiptRequired && !receiptBytes) {
      return { status: 400 as const, error: `A payment receipt file is required for ${method.name}.` };
    }

    if (params.amount < method.minAmount || params.amount > method.maxAmount) {
      return {
        status: 400 as const,
        error: `Payment amount must be between ${method.minAmount} and ${method.maxAmount}.`,
      };
    }

    // Duplicate non-rejected reference protection
    const [dup] = await tx
      .select({ id: paymentSubmissions.id, status: paymentSubmissions.status })
      .from(paymentSubmissions)
      .where(
        and(
          sql`lower(${paymentSubmissions.transactionReference}) = ${cleanRef.toLowerCase()}`,
          ne(paymentSubmissions.status, 'rejected'),
        ),
      )
      .limit(1);

    if (dup) {
      return {
        status: 409 as const,
        error: `Transaction reference "${cleanRef}" has already been submitted (status: ${dup.status}).`,
      };
    }

    const fxRates = await tx.select().from(fxExchangeRates);
    const effectivePriceXaf = resolvePlanEffectivePriceXaf(plan);
    const { fxRateToXaf } = convertXafToCurrency(effectivePriceXaf, cleanCurrency, fxRates);
    const now = new Date();
    const estimatedExpires = new Date(now.getTime() + Math.max(1, plan.durationDays) * 86_400_000);

    // Create pending subscription record — NEVER active until Super Admin approves!
    const [subscription] = await tx
      .insert(userSubscriptions)
      .values({
        userId: params.userId,
        planId: plan.id,
        tierId: plan.tierId,
        status: 'payment_submitted',
        currency: cleanCurrency,
        amountPaid: params.amount,
        autoExpire: plan.autoExpire,
        startsAt: now,
        expiresAt: estimatedExpires,
        updatedAt: now,
      })
      .returning();

    const [submission] = await tx
      .insert(paymentSubmissions)
      .values({
        userId: params.userId,
        planId: plan.id,
        subscriptionId: subscription.id,
        paymentMethodId: method.id,
        amount: params.amount,
        currency: cleanCurrency,
        expectedAmountXaf: effectivePriceXaf,
        fxRateUsed: fxRateToXaf.toFixed(6),
        transactionReference: cleanRef,
        senderNumber: cleanSender,
        paymentDate: params.paymentDate,
        userNotes: (params.userNotes || '').trim().slice(0, 1000),
        status: 'pending',
        updatedAt: now,
      })
      .returning();

    if (receiptBytes && params.receipt) {
      const sha256Hash = crypto.createHash('sha256').update(receiptBytes).digest('hex');
      await tx.insert(paymentReceipts).values({
        submissionId: submission.id,
        userId: params.userId,
        fileName: params.receipt.fileName.replace(/[^\w.\- ()]/g, '_').slice(0, 120) || 'receipt',
        mimeType: params.receipt.mimeType,
        sizeBytes: receiptBytes.length,
        sha256Hash,
        contentBase64: receiptBytes.toString('base64'),
      });
    }

    await tx.insert(subscriptionTransactions).values({
      userId: params.userId,
      subscriptionId: subscription.id,
      action: 'MANUAL_PAYMENT_SUBMITTED',
      detail: `${method.name} ref=${cleanRef} amount=${params.amount} ${cleanCurrency}`,
    });

    await sendSubscriptionNotification(tx, {
      userId: params.userId,
      eventType: 'payment_submitted',
      title: 'Payment Submitted for Verification',
      body: `We received your ${method.name} submission (${cleanRef}) for ${plan.name}. A Super Admin will review and activate your subscription shortly.`,
      metadata: { submissionId: submission.id, subscriptionId: subscription.id, reference: cleanRef },
      skipLiveEmail: true,
    });

    await writeSubscriptionAudit(tx, {
      actor: params.actor,
      targetUserId: params.userId,
      action: 'PAYMENT_SUBMISSION_CREATED',
      entityType: 'payment_submissions',
      entityId: submission.id,
      afterState: {
        planId: plan.id,
        paymentMethodId: method.id,
        amount: params.amount,
        currency: cleanCurrency,
        transactionReference: cleanRef,
        subscriptionStatus: 'payment_submitted',
      },
    });

    return { status: 201 as const, submission, subscription };
  });
}

export async function reviewPaymentSubmission(
  db: AppDatabase,
  params: {
    submissionId: string;
    decision: 'approved' | 'rejected' | 'evidence_requested';
    verificationNotes?: string;
    rejectionReason?: string;
    additionalEvidencePrompt?: string;
    admin: ActorContext;
  },
): Promise<
  | {
      status: 200;
      submission: typeof paymentSubmissions.$inferSelect;
      subscription: typeof userSubscriptions.$inferSelect | null;
      approval: typeof subscriptionApprovals.$inferSelect;
    }
  | { status: 400 | 404 | 409; error: string }
> {
  if (params.decision === 'rejected' && (!params.rejectionReason || params.rejectionReason.trim().length < 3)) {
    return { status: 400, error: 'A clear rejection reason is required when rejecting a payment.' };
  }
  if (
    params.decision === 'evidence_requested' &&
    (!params.additionalEvidencePrompt || params.additionalEvidencePrompt.trim().length < 3)
  ) {
    return { status: 400, error: 'Specify what additional evidence is required.' };
  }

  const outcome = await db.transaction(async (tx) => {
    const [subm] = await tx
      .select()
      .from(paymentSubmissions)
      .where(eq(paymentSubmissions.id, params.submissionId))
      .for('update')
      .limit(1);

    if (!subm) {
      return { status: 404 as const, error: 'Payment submission not found.' };
    }
    if (subm.status === 'approved' || subm.status === 'rejected') {
      return {
        status: 409 as const,
        error: `Payment submission already finalized with status "${subm.status}".`,
      };
    }

    const now = new Date();
    const [plan] = await tx
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.id, subm.planId))
      .limit(1);
    if (!plan) {
      return { status: 404 as const, error: 'Associated subscription plan not found.' };
    }

    if (params.decision === 'evidence_requested') {
      const prompt = params.additionalEvidencePrompt!.trim();
      const [updatedSubm] = await tx
        .update(paymentSubmissions)
        .set({
          status: 'additional_evidence_requested',
          additionalEvidencePrompt: prompt,
          verificationNotes: params.verificationNotes?.trim() || subm.verificationNotes,
          reviewedByUserId: params.admin.userId,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(eq(paymentSubmissions.id, subm.id))
        .returning();

      let updatedSub: typeof userSubscriptions.$inferSelect | null = null;
      if (subm.subscriptionId) {
        const [s] = await tx
          .update(userSubscriptions)
          .set({ status: 'under_review', updatedAt: now })
          .where(eq(userSubscriptions.id, subm.subscriptionId))
          .returning();
        updatedSub = s ?? null;
      }

      const [approval] = await tx
        .insert(subscriptionApprovals)
        .values({
          subscriptionId: subm.subscriptionId!,
          submissionId: subm.id,
          approvedByUserId: params.admin.userId,
          decision: 'evidence_requested',
          verificationNotes: params.verificationNotes?.trim() || prompt,
          provisioningStatus: 'pending',
          provisioningDetail: 'Awaiting user additional payment proof',
          decidedAt: now,
        })
        .returning();

      await sendSubscriptionNotification(tx, {
        userId: subm.userId,
        eventType: 'evidence_requested',
        title: 'Additional Payment Evidence Requested',
        body: `Review note for reference ${subm.transactionReference}: ${prompt}`,
        metadata: { submissionId: subm.id, subscriptionId: subm.subscriptionId },
        skipLiveEmail: true,
      });

      await writeSubscriptionAudit(tx, {
        actor: params.admin,
        targetUserId: subm.userId,
        action: 'PAYMENT_EVIDENCE_REQUESTED',
        entityType: 'payment_submissions',
        entityId: subm.id,
        beforeState: { status: subm.status },
        afterState: { status: 'additional_evidence_requested', prompt },
        reason: prompt,
      });

      return {
        status: 200 as const,
        submission: updatedSubm,
        subscription: updatedSub,
        approval,
        emailSubject: 'Additional Payment Evidence Requested',
        emailBody: `Review note for reference ${subm.transactionReference}: ${prompt}`,
      };
    }

    if (params.decision === 'rejected') {
      const reason = params.rejectionReason!.trim();
      const [updatedSubm] = await tx
        .update(paymentSubmissions)
        .set({
          status: 'rejected',
          rejectionReason: reason,
          verificationNotes: params.verificationNotes?.trim() || null,
          reviewedByUserId: params.admin.userId,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(eq(paymentSubmissions.id, subm.id))
        .returning();

      let updatedSub: typeof userSubscriptions.$inferSelect | null = null;
      if (subm.subscriptionId) {
        const [s] = await tx
          .update(userSubscriptions)
          .set({ status: 'payment_rejected', updatedAt: now })
          .where(eq(userSubscriptions.id, subm.subscriptionId))
          .returning();
        updatedSub = s ?? null;
      }

      const [approval] = await tx
        .insert(subscriptionApprovals)
        .values({
          subscriptionId: subm.subscriptionId!,
          submissionId: subm.id,
          approvedByUserId: params.admin.userId,
          decision: 'rejected',
          verificationNotes: reason,
          provisioningStatus: 'pending',
          provisioningDetail: 'Payment rejected; VPN entitlement not provisioned',
          decidedAt: now,
        })
        .returning();

      await sendSubscriptionNotification(tx, {
        userId: subm.userId,
        eventType: 'payment_rejected',
        title: 'Payment Rejected',
        body: `Your payment (${subm.transactionReference}) for ${plan.name} was rejected: ${reason}`,
        metadata: { submissionId: subm.id, reason },
        skipLiveEmail: true,
      });

      await writeSubscriptionAudit(tx, {
        actor: params.admin,
        targetUserId: subm.userId,
        action: 'PAYMENT_REJECTED',
        entityType: 'payment_submissions',
        entityId: subm.id,
        beforeState: { status: subm.status },
        afterState: { status: 'rejected', reason },
        reason,
      });

      return {
        status: 200 as const,
        submission: updatedSubm,
        subscription: updatedSub,
        approval,
        emailSubject: 'Payment Rejected — QC VPN',
        emailBody: `Your payment (${subm.transactionReference}) for ${plan.name} was rejected: ${reason}`,
      };
    }

    // --- APPROVED BY SUPER ADMIN ---
    // Extend from current active subscription expiry if same user already has active paid time remaining
    const [currentActivePaid] = await tx
      .select()
      .from(userSubscriptions)
      .where(
        and(
          eq(userSubscriptions.userId, subm.userId),
          eq(userSubscriptions.status, 'active'),
          gt(userSubscriptions.expiresAt, now),
        ),
      )
      .orderBy(desc(userSubscriptions.expiresAt))
      .limit(1);

    const anchorDate =
      currentActivePaid && currentActivePaid.expiresAt.getTime() > now.getTime()
        ? currentActivePaid.expiresAt
        : now;
    const durationDays = Math.max(1, plan.durationDays || 30);
    const nextExpiresAt = new Date(anchorDate.getTime() + durationDays * 24 * 60 * 60 * 1000);

    // If renewing/upgrading, expire/replace superseded active row cleanly if distinct
    let renewedFromId: string | null = null;
    if (currentActivePaid && currentActivePaid.id !== subm.subscriptionId) {
      renewedFromId = currentActivePaid.id;
      await tx
        .update(userSubscriptions)
        .set({ status: 'expired', updatedAt: now })
        .where(eq(userSubscriptions.id, currentActivePaid.id));
    }

    let subId = subm.subscriptionId;
    let activatedSub: typeof userSubscriptions.$inferSelect;
    if (subId) {
      const [u] = await tx
        .update(userSubscriptions)
        .set({
          tierId: plan.tierId,
          status: 'active',
          approvedByUserId: params.admin.userId,
          approvedAt: now,
          startsAt: now,
          expiresAt: nextExpiresAt,
          renewedFromSubscriptionId: renewedFromId,
          reminderSentAt: null,
          expiredNoticeSentAt: null,
          updatedAt: now,
        })
        .where(eq(userSubscriptions.id, subId))
        .returning();
      activatedSub = u;
    } else {
      const [inserted] = await tx
        .insert(userSubscriptions)
        .values({
          userId: subm.userId,
          planId: plan.id,
          tierId: plan.tierId,
          status: 'active',
          currency: subm.currency,
          amountPaid: subm.amount,
          approvedByUserId: params.admin.userId,
          approvedAt: now,
          startsAt: now,
          expiresAt: nextExpiresAt,
          autoExpire: plan.autoExpire,
          renewedFromSubscriptionId: renewedFromId,
          updatedAt: now,
        })
        .returning();
      activatedSub = inserted;
      subId = inserted.id;
    }

    // Convert any active trial to converted
    await tx
      .update(premiumTrials)
      .set({ status: 'converted', updatedAt: now })
      .where(and(eq(premiumTrials.userId, subm.userId), eq(premiumTrials.status, 'active')));

    const [updatedSubm] = await tx
      .update(paymentSubmissions)
      .set({
        status: 'approved',
        subscriptionId: subId,
        verificationNotes: params.verificationNotes?.trim() || 'Verified and approved by Super Admin',
        reviewedByUserId: params.admin.userId,
        reviewedAt: now,
        updatedAt: now,
      })
      .where(eq(paymentSubmissions.id, subm.id))
      .returning();

    // Provision VPN & Developer API entitlements inside same transaction
    await reconcileUserEntitlement(tx, subm.userId);

    const [approval] = await tx
      .insert(subscriptionApprovals)
      .values({
        subscriptionId: subId,
        submissionId: subm.id,
        approvedByUserId: params.admin.userId,
        decision: 'approved',
        verificationNotes: params.verificationNotes?.trim() || 'Payment verified against manual channel',
        provisioningStatus: 'provisioned',
        provisioningDetail: `Entitlement enabled for ${plan.name} until ${nextExpiresAt.toISOString()}`,
        decidedAt: now,
      })
      .returning();

    await tx.insert(subscriptionTransactions).values({
      userId: subm.userId,
      subscriptionId: subId,
      action: 'SUBSCRIPTION_APPROVED_AND_ACTIVATED',
      detail: `Approved by ${params.admin.email}; expires ${nextExpiresAt.toISOString()}`,
    });

    await sendSubscriptionNotification(tx, {
      userId: subm.userId,
      eventType: 'payment_approved',
      title: 'Subscription Approved & Active',
      body: `Your payment (${subm.transactionReference}) was verified! ${plan.name} is now active until ${nextExpiresAt.toUTCString()}.`,
      metadata: {
        submissionId: subm.id,
        subscriptionId: subId,
        planId: plan.id,
        expiresAt: nextExpiresAt.toISOString(),
      },
      skipLiveEmail: true,
    });

    await writeSubscriptionAudit(tx, {
      actor: params.admin,
      targetUserId: subm.userId,
      action: 'PAYMENT_APPROVED_SUBSCRIPTION_ACTIVE',
      entityType: 'payment_submissions',
      entityId: subm.id,
      beforeState: { status: subm.status },
      afterState: {
        status: 'approved',
        subscriptionId: subId,
        subscriptionStatus: 'active',
        expiresAt: nextExpiresAt.toISOString(),
      },
      reason: params.verificationNotes?.trim() || 'Manual payment verified',
    });

    return {
      status: 200 as const,
      submission: updatedSubm,
      subscription: activatedSub,
      approval,
      emailSubject: `Subscription Approved: ${plan.name} is Active`,
      emailBody: `Your payment (${subm.transactionReference}) was verified! ${plan.name} is now active until ${nextExpiresAt.toUTCString()}. Log in to manage VPN tunnels or issue Developer API keys.`,
    };
  });

  if (!('error' in outcome)) {
    const [recipient] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, outcome.submission.userId))
      .limit(1);
    if (recipient?.email) {
      void sendTransactionalEmail({
        to: recipient.email,
        subject: outcome.emailSubject,
        bodyText: outcome.emailBody,
      }).catch(() => undefined);
    }
    return {
      status: outcome.status,
      submission: outcome.submission,
      subscription: outcome.subscription,
      approval: outcome.approval,
    };
  }
  return outcome;
}

export async function getAdminBillingReports(db: AppDatabase) {
  const now = new Date();
  const in7Days = new Date(now.getTime() + 7 * 86_400_000);

  const [
    allSubs,
    allTrials,
    allSubmissions,
    allPlans,
    allTiers,
    allMethods,
    allEntitlements,
    fxRates,
    auditLogs,
  ] = await Promise.all([
    db.select().from(userSubscriptions),
    db.select().from(premiumTrials),
    db.select().from(paymentSubmissions),
    db.select().from(subscriptionPlans),
    db.select().from(subscriptionTiers),
    db.select().from(paymentMethods),
    db.select().from(vpnEntitlements),
    db.select().from(fxExchangeRates),
    db.select().from(subscriptionAuditLogs).orderBy(desc(subscriptionAuditLogs.createdAt)).limit(100),
  ]);

  const activePaidSubscriptions = allSubs.filter(
    (s) => s.status === 'active' && s.expiresAt.getTime() > now.getTime(),
  );
  const expiredSubscriptions = allSubs.filter((s) => s.status === 'expired');
  const suspendedSubscriptions = allSubs.filter((s) => s.status === 'suspended');
  const cancelledSubscriptions = allSubs.filter((s) => s.status === 'cancelled');
  const expiringWithin7Days = activePaidSubscriptions.filter(
    (s) => s.expiresAt.getTime() <= in7Days.getTime(),
  );

  const activeTrials = allTrials.filter(
    (t) => t.status === 'active' && t.expiresAt.getTime() > now.getTime(),
  );
  const expiredTrials = allTrials.filter((t) => t.status === 'expired');
  const convertedTrials = allTrials.filter((t) => t.status === 'converted');
  const revokedTrials = allTrials.filter((t) => t.status === 'revoked');

  const pendingPayments = allSubmissions.filter(
    (p) =>
      p.status === 'pending' ||
      p.status === 'under_review' ||
      p.status === 'additional_evidence_requested',
  );
  const approvedPayments = allSubmissions.filter((p) => p.status === 'approved');
  const rejectedPayments = allSubmissions.filter((p) => p.status === 'rejected');

  const rateLookup = new Map<string, number>();
  for (const r of fxRates) {
    if (r.quoteCurrency === 'XAF') {
      rateLookup.set(r.baseCurrency.toUpperCase(), Number(r.rate));
    }
  }

  let totalRevenueXaf = 0;
  const revenueByCurrency: Record<string, number> = {};
  const revenueByPlan: Record<string, { planId: string; planName: string; count: number; totalXaf: number }> = {};
  const revenueByMethod: Record<string, { methodId: string; methodName: string; count: number; totalXaf: number }> = {};

  const planMap = new Map(allPlans.map((p) => [p.id, p]));
  const methodMap = new Map(allMethods.map((m) => [m.id, m]));

  for (const p of approvedPayments) {
    const cur = p.currency.toUpperCase();
    revenueByCurrency[cur] = (revenueByCurrency[cur] || 0) + p.amount;
    const rate = cur === 'XAF' ? 1 : rateLookup.get(cur) || Number(p.fxRateUsed) || 1;
    const xafEq = Math.round(p.amount * rate);
    totalRevenueXaf += xafEq;

    const planName = planMap.get(p.planId)?.name || p.planId;
    if (!revenueByPlan[p.planId]) {
      revenueByPlan[p.planId] = { planId: p.planId, planName, count: 0, totalXaf: 0 };
    }
    revenueByPlan[p.planId].count += 1;
    revenueByPlan[p.planId].totalXaf += xafEq;

    const methodName = methodMap.get(p.paymentMethodId)?.name || p.paymentMethodId;
    if (!revenueByMethod[p.paymentMethodId]) {
      revenueByMethod[p.paymentMethodId] = {
        methodId: p.paymentMethodId,
        methodName,
        count: 0,
        totalXaf: 0,
      };
    }
    revenueByMethod[p.paymentMethodId].count += 1;
    revenueByMethod[p.paymentMethodId].totalXaf += xafEq;
  }

  const totalTrialsCount = allTrials.length;
  const trialConversionRatePct =
    totalTrialsCount > 0 ? Number(((convertedTrials.length / totalTrialsCount) * 100).toFixed(1)) : 0;

  const renewedSubsCount = allSubs.filter((s) => Boolean(s.renewedFromSubscriptionId)).length;
  const finishedOrRenewedDenominator = expiredSubscriptions.length + renewedSubsCount;
  const renewalRatePct =
    finishedOrRenewedDenominator > 0
      ? Number(((renewedSubsCount / finishedOrRenewedDenominator) * 100).toFixed(1))
      : 0;

  return {
    summary: {
      activePaidSubscriptions: activePaidSubscriptions.length,
      expiredSubscriptions: expiredSubscriptions.length,
      suspendedSubscriptions: suspendedSubscriptions.length,
      cancelledSubscriptions: cancelledSubscriptions.length,
      expiringWithin7Days: expiringWithin7Days.length,
      activeTrials: activeTrials.length,
      expiredTrials: expiredTrials.length,
      convertedTrials: convertedTrials.length,
      revokedTrials: revokedTrials.length,
      pendingPayments: pendingPayments.length,
      approvedPayments: approvedPayments.length,
      rejectedPayments: rejectedPayments.length,
      totalRevenueXaf,
      trialConversionRatePct,
      renewalRatePct,
      enabledEntitlements: allEntitlements.filter((e) => e.status === 'enabled').length,
      failedProvisioningCount: allEntitlements.filter((e) => e.status === 'provisioning_failed').length,
      totalTiers: allTiers.length,
    },
    revenueByCurrency,
    revenueByPlan: Object.values(revenueByPlan),
    revenueByMethod: Object.values(revenueByMethod),
    expiringSubscriptions: expiringWithin7Days,
    recentAuditLogs: auditLogs,
  };
}
