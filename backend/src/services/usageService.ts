import { and, desc, eq, sql } from 'drizzle-orm';
import {
  dataPolicies,
  dataUsageDaily,
  dataUsageMonthly,
  dataUsageRecords,
  subscriptionPlans,
  usageSyncCheckpoints,
  userSubscriptions,
  vpnEntitlements,
  wireguardPeers,
} from '../database/schema/index.js';
import {
  type ActorContext,
  type DbExecutor,
  reconcileUserEntitlement,
  revokeUserActivePeers,
  sendSubscriptionNotification,
  writeSubscriptionAudit,
} from './subscriptionService.js';

const BYTES_PER_GB = 1024 * 1024 * 1024;
const BYTES_PER_MB = 1024 * 1024;

export interface EntitlementUsageSummary {
  allowanceGb: number;
  bonusDataGb: number;
  rolloverGb: number;
  allowanceBytes: number;
  usedBytesTotal: number;
  usedBytesUpload: number;
  usedBytesDownload: number;
  usedMb: number;
  usedGb: number;
  remainingBytes: number;
  remainingGb: number;
  percentUsed: number;
  unlimitedData: boolean;
  throttled: boolean;
  throttleLimitMbps: number;
  quotaEnforcementMode: string;
  quotaExceeded: boolean;
  lastSyncedAt: string | null;
}

export function computeUsageSummary(ent: {
  dataQuotaGb: number;
  bonusDataGb?: number | null;
  rolloverBytes?: number | null;
  usedBytesTotal?: number | null;
  usedBytesUpload?: number | null;
  usedBytesDownload?: number | null;
  unlimitedData?: boolean | null;
  throttled?: boolean | null;
  throttleLimitMbps?: number | null;
  quotaEnforcementMode?: string | null;
  lastSyncedAt?: Date | null;
}): EntitlementUsageSummary {
  const baseQuotaGb = Math.max(0, Number(ent.dataQuotaGb ?? 0));
  const bonusDataGb = Math.max(0, Number(ent.bonusDataGb ?? 0));
  const rolloverBytes = Math.max(0, Number(ent.rolloverBytes ?? 0));
  const usedBytesTotal = Math.max(0, Number(ent.usedBytesTotal ?? 0));
  const usedBytesUpload = Math.max(0, Number(ent.usedBytesUpload ?? 0));
  const usedBytesDownload = Math.max(0, Number(ent.usedBytesDownload ?? 0));
  const unlimitedData = Boolean(ent.unlimitedData);

  const allowanceGb = baseQuotaGb + bonusDataGb;
  const allowanceBytes = unlimitedData ? 0 : allowanceGb * BYTES_PER_GB + rolloverBytes;
  const remainingBytes = unlimitedData ? 0 : Math.max(0, allowanceBytes - usedBytesTotal);
  const usedMb = Math.round((usedBytesTotal / BYTES_PER_MB) * 100) / 100;
  const usedGb = Math.round((usedBytesTotal / BYTES_PER_GB) * 1000) / 1000;
  const remainingGb = unlimitedData
    ? 0
    : Math.round((remainingBytes / BYTES_PER_GB) * 1000) / 1000;
  const percentUsed =
    unlimitedData || allowanceBytes <= 0
      ? 0
      : Math.min(100, Math.round((usedBytesTotal / allowanceBytes) * 1000) / 10);
  const quotaExceeded = !unlimitedData && allowanceBytes > 0 && usedBytesTotal >= allowanceBytes;

  return {
    allowanceGb,
    bonusDataGb,
    rolloverGb: Math.round((rolloverBytes / BYTES_PER_GB) * 100) / 100,
    allowanceBytes,
    usedBytesTotal,
    usedBytesUpload,
    usedBytesDownload,
    usedMb,
    usedGb,
    remainingBytes,
    remainingGb,
    percentUsed,
    unlimitedData,
    throttled: Boolean(ent.throttled),
    throttleLimitMbps: Number(ent.throttleLimitMbps ?? 0),
    quotaEnforcementMode: ent.quotaEnforcementMode || 'hard_cap',
    quotaExceeded,
    lastSyncedAt: ent.lastSyncedAt ? ent.lastSyncedAt.toISOString() : null,
  };
}

export async function checkUserAllowanceBeforeConnect(
  db: DbExecutor,
  userId: string,
): Promise<{
  allowed: boolean;
  reason?: string;
  summary: EntitlementUsageSummary;
}> {
  const ent = await reconcileUserEntitlement(db, userId);
  const summary = computeUsageSummary(ent);
  if (summary.quotaExceeded && summary.quotaEnforcementMode === 'hard_cap') {
    return {
      allowed: false,
      reason: `Your subscription data allowance (${summary.allowanceGb} GB) has reached 100%. Upgrade your plan or purchase an extra data package.`,
      summary,
    };
  }
  return { allowed: true, summary };
}

export async function recordIdempotentWireGuardTraffic(
  db: DbExecutor,
  params: {
    serverId: string;
    peerId?: string;
    clientPublicKey?: string;
    rawRxBytes?: number;
    rawTxBytes?: number;
    explicitDeltaRxBytes?: number;
    explicitDeltaTxBytes?: number;
    syncSource?: 'vps_agent' | 'android_telemetry' | 'admin_adjustment';
    idempotencyKey?: string;
  },
): Promise<{
  applied: boolean;
  deduplicated: boolean;
  deltaRxBytes: number;
  deltaTxBytes: number;
  quotaExceeded: boolean;
}> {
  return db.transaction(async (tx) => {
    if (params.idempotencyKey) {
      const [dup] = await tx
        .select({ id: dataUsageRecords.id })
        .from(dataUsageRecords)
        .where(eq(dataUsageRecords.idempotencyKey, params.idempotencyKey))
        .limit(1);
      if (dup) {
        return {
          applied: false,
          deduplicated: true,
          deltaRxBytes: 0,
          deltaTxBytes: 0,
          quotaExceeded: false,
        };
      }
    }

    const [peer] = await tx
      .select()
      .from(wireguardPeers)
      .where(
        params.peerId
          ? eq(wireguardPeers.id, params.peerId)
          : and(
              eq(wireguardPeers.serverId, params.serverId),
              eq(wireguardPeers.clientPublicKey, params.clientPublicKey || ''),
            ),
      )
      .limit(1);

    if (!peer) {
      return {
        applied: false,
        deduplicated: false,
        deltaRxBytes: 0,
        deltaTxBytes: 0,
        quotaExceeded: false,
      };
    }

    const [checkpoint] = await tx
      .select()
      .from(usageSyncCheckpoints)
      .where(eq(usageSyncCheckpoints.peerId, peer.id))
      .for('update')
      .limit(1);

    if (
      params.idempotencyKey &&
      checkpoint?.lastIdempotencyKey &&
      checkpoint.lastIdempotencyKey === params.idempotencyKey
    ) {
      return {
        applied: false,
        deduplicated: true,
        deltaRxBytes: 0,
        deltaTxBytes: 0,
        quotaExceeded: false,
      };
    }

    let deltaRx = 0;
    let deltaTx = 0;
    let nextRawRx = checkpoint?.lastRawRxBytes ?? 0;
    let nextRawTx = checkpoint?.lastRawTxBytes ?? 0;

    if (
      typeof params.explicitDeltaRxBytes === 'number' ||
      typeof params.explicitDeltaTxBytes === 'number'
    ) {
      deltaRx = Math.max(0, Math.floor(params.explicitDeltaRxBytes ?? 0));
      deltaTx = Math.max(0, Math.floor(params.explicitDeltaTxBytes ?? 0));
    } else {
      const rawRx = Math.max(0, Math.floor(params.rawRxBytes ?? 0));
      const rawTx = Math.max(0, Math.floor(params.rawTxBytes ?? 0));
      deltaRx = rawRx >= nextRawRx ? rawRx - nextRawRx : rawRx;
      deltaTx = rawTx >= nextRawTx ? rawTx - nextRawTx : rawTx;
      nextRawRx = rawRx;
      nextRawTx = rawTx;
    }

    const [ent] = await tx
      .select()
      .from(vpnEntitlements)
      .where(eq(vpnEntitlements.userId, peer.userId))
      .for('update')
      .limit(1);

    const activeSubRows = await tx
      .select()
      .from(userSubscriptions)
      .where(
        and(eq(userSubscriptions.userId, peer.userId), eq(userSubscriptions.status, 'active')),
      )
      .orderBy(desc(userSubscriptions.expiresAt))
      .limit(1);
    const activeSub = activeSubRows[0] ?? null;

    if (checkpoint) {
      await tx
        .update(usageSyncCheckpoints)
        .set({
          lastRawRxBytes: nextRawRx,
          lastRawTxBytes: nextRawTx,
          cumulativeDeltaRxBytes: sql`${usageSyncCheckpoints.cumulativeDeltaRxBytes} + ${deltaRx}`,
          cumulativeDeltaTxBytes: sql`${usageSyncCheckpoints.cumulativeDeltaTxBytes} + ${deltaTx}`,
          lastIdempotencyKey: params.idempotencyKey ?? checkpoint.lastIdempotencyKey,
          lastSyncedAt: new Date(),
        })
        .where(eq(usageSyncCheckpoints.id, checkpoint.id));
    } else {
      await tx.insert(usageSyncCheckpoints).values({
        peerId: peer.id,
        serverId: params.serverId,
        userId: peer.userId,
        subscriptionId: activeSub?.id ?? null,
        lastRawRxBytes: nextRawRx,
        lastRawTxBytes: nextRawTx,
        cumulativeDeltaRxBytes: deltaRx,
        cumulativeDeltaTxBytes: deltaTx,
        lastIdempotencyKey: params.idempotencyKey ?? null,
      });
    }

    if (deltaRx + deltaTx === 0) {
      if (ent) {
        await tx
          .update(vpnEntitlements)
          .set({ lastSyncedAt: new Date() })
          .where(eq(vpnEntitlements.id, ent.id));
      }
      return {
        applied: true,
        deduplicated: false,
        deltaRxBytes: 0,
        deltaTxBytes: 0,
        quotaExceeded: false,
      };
    }

    const totalDelta = deltaRx + deltaTx;
    const now = new Date();
    const usageDate = now.toISOString().slice(0, 10);
    const yearMonth = now.toISOString().slice(0, 7);

    await tx.insert(dataUsageRecords).values({
      userId: peer.userId,
      deviceId: peer.deviceId,
      serverId: params.serverId,
      subscriptionId: activeSub?.id ?? null,
      tier: ent?.sourceType || 'free_tier',
      bytesRx: deltaRx,
      bytesTx: deltaTx,
      syncSource: params.syncSource || 'vps_agent',
      idempotencyKey: params.idempotencyKey ?? null,
    });

    await tx
      .insert(dataUsageDaily)
      .values({
        userId: peer.userId,
        usageDate,
        bytesRx: deltaRx,
        bytesTx: deltaTx,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [dataUsageDaily.userId, dataUsageDaily.usageDate],
        set: {
          bytesRx: sql`${dataUsageDaily.bytesRx} + ${deltaRx}`,
          bytesTx: sql`${dataUsageDaily.bytesTx} + ${deltaTx}`,
          updatedAt: now,
        },
      });

    await tx
      .insert(dataUsageMonthly)
      .values({
        userId: peer.userId,
        yearMonth,
        bytesRx: deltaRx,
        bytesTx: deltaTx,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [dataUsageMonthly.userId, dataUsageMonthly.yearMonth],
        set: {
          bytesRx: sql`${dataUsageMonthly.bytesRx} + ${deltaRx}`,
          bytesTx: sql`${dataUsageMonthly.bytesTx} + ${deltaTx}`,
          updatedAt: now,
        },
      });

    let quotaExceeded = false;
    if (ent) {
      const nextTotal = Math.max(0, Number(ent.usedBytesTotal || 0)) + totalDelta;
      const nextDown = Math.max(0, Number(ent.usedBytesDownload || 0)) + deltaRx;
      const nextUp = Math.max(0, Number(ent.usedBytesUpload || 0)) + deltaTx;

      const summary = computeUsageSummary({
        ...ent,
        usedBytesTotal: nextTotal,
        usedBytesDownload: nextDown,
        usedBytesUpload: nextUp,
      });

      const [policyCfg] = await tx
        .select()
        .from(dataPolicies)
        .where(eq(dataPolicies.id, 'default'))
        .limit(1);
      const thresholds = (policyCfg?.usageWarningThresholdsCsv || '75,90,100')
        .split(',')
        .map((n) => Number(n.trim()))
        .filter((n) => Number.isFinite(n) && n > 0)
        .sort((a, b) => a - b);

      let nextNotifiedPct = ent.lastThresholdNotifiedPct || 0;
      if (!summary.unlimitedData && summary.allowanceBytes > 0) {
        for (const t of thresholds) {
          if (summary.percentUsed >= t && nextNotifiedPct < t) {
            nextNotifiedPct = t;
            await sendSubscriptionNotification(tx, {
              userId: peer.userId,
              eventType: t >= 100 ? 'data_quota_reached' : 'data_quota_warning',
              title:
                t >= 100
                  ? 'VPN Data Allowance Reached (100%)'
                  : `VPN Data Usage Alert (${t}% Used)`,
              body:
                t >= 100
                  ? `You have consumed ${summary.usedGb} GB of your ${summary.allowanceGb} GB service allowance. Upgrade or add extra data to continue at full speed.`
                  : `You have used ${summary.usedGb} GB (${summary.percentUsed}%) of your ${summary.allowanceGb} GB QuickConnect CM service allowance.`,
              metadata: {
                percentUsed: summary.percentUsed,
                usedGb: summary.usedGb,
                allowanceGb: summary.allowanceGb,
              },
            });
          }
        }
      }

      let nextThrottled = ent.throttled;
      let nextThrottleMbps = ent.throttleLimitMbps;
      if (summary.quotaExceeded) {
        quotaExceeded = true;
        if (ent.quotaEnforcementMode === 'throttle') {
          nextThrottled = true;
          if (!nextThrottleMbps) {
            nextThrottleMbps = policyCfg?.throttleSpeedMbps ?? 2;
          }
        } else if (ent.quotaEnforcementMode === 'hard_cap') {
          await revokeUserActivePeers(tx, {
            userId: peer.userId,
            reason: 'Data allowance reached (100%)',
            includeFreePeers: true,
          });
        }
      }

      await tx
        .update(vpnEntitlements)
        .set({
          usedBytesTotal: nextTotal,
          usedBytesDownload: nextDown,
          usedBytesUpload: nextUp,
          throttled: nextThrottled,
          throttleLimitMbps: nextThrottleMbps,
          lastThresholdNotifiedPct: nextNotifiedPct,
          lastSyncedAt: now,
          updatedAt: now,
        })
        .where(eq(vpnEntitlements.id, ent.id));
    }

    return {
      applied: true,
      deduplicated: false,
      deltaRxBytes: deltaRx,
      deltaTxBytes: deltaTx,
      quotaExceeded,
    };
  });
}

export async function grantUserExtraData(
  db: DbExecutor,
  params: {
    userId: string;
    extraGb: number;
    reason: string;
    actor: ActorContext;
  },
): Promise<{ entitlement: typeof vpnEntitlements.$inferSelect }> {
  return db.transaction(async (tx) => {
    const ent = await reconcileUserEntitlement(tx, params.userId);
    const nextBonus = Math.max(0, (ent.bonusDataGb || 0) + params.extraGb);
    const [updated] = await tx
      .update(vpnEntitlements)
      .set({
        bonusDataGb: nextBonus,
        throttled: false,
        lastThresholdNotifiedPct: 0,
        updatedAt: new Date(),
      })
      .where(eq(vpnEntitlements.id, ent.id))
      .returning();

    await sendSubscriptionNotification(tx, {
      userId: params.userId,
      eventType: 'extra_data_granted',
      title: `+${params.extraGb} GB Extra VPN Data Added`,
      body: `Your QuickConnect CM service allowance has been topped up by ${params.extraGb} GB. Reason: ${params.reason}`,
      metadata: { extraGb: params.extraGb },
    });

    await writeSubscriptionAudit(tx, {
      actor: params.actor,
      targetUserId: params.userId,
      action: 'EXTRA_DATA_GRANTED',
      entityType: 'vpn_entitlements',
      entityId: ent.id,
      beforeState: { bonusDataGb: ent.bonusDataGb },
      afterState: { bonusDataGb: nextBonus },
      reason: params.reason,
    });

    return { entitlement: updated };
  });
}

export async function resetUserUsagePeriod(
  db: DbExecutor,
  params: {
    userId: string;
    applyRollover: boolean;
    reason: string;
    actor: ActorContext;
  },
): Promise<{ entitlement: typeof vpnEntitlements.$inferSelect }> {
  return db.transaction(async (tx) => {
    const ent = await reconcileUserEntitlement(tx, params.userId);
    const summary = computeUsageSummary(ent);
    const rolloverBytes =
      params.applyRollover && !summary.unlimitedData
        ? Math.max(0, summary.remainingBytes)
        : 0;

    const [updated] = await tx
      .update(vpnEntitlements)
      .set({
        usedBytesTotal: 0,
        usedBytesUpload: 0,
        usedBytesDownload: 0,
        rolloverBytes,
        throttled: false,
        lastThresholdNotifiedPct: 0,
        usageResetAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(vpnEntitlements.id, ent.id))
      .returning();

    await writeSubscriptionAudit(tx, {
      actor: params.actor,
      targetUserId: params.userId,
      action: 'USAGE_PERIOD_RESET',
      entityType: 'vpn_entitlements',
      entityId: ent.id,
      beforeState: {
        usedBytesTotal: ent.usedBytesTotal,
        rolloverBytes: ent.rolloverBytes,
      },
      afterState: { usedBytesTotal: 0, rolloverBytes },
      reason: params.reason,
    });

    return { entitlement: updated };
  });
}

export async function updatePlanEntitlementQuotaSettings(
  db: DbExecutor,
  planId: string,
): Promise<void> {
  const [plan] = await db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.id, planId))
    .limit(1);
  if (!plan) return;
  await db
    .update(vpnEntitlements)
    .set({
      dataQuotaGb: plan.dataQuotaGb,
      unlimitedData: plan.unlimitedData,
      throttleLimitMbps: plan.throttleOnQuotaMbps,
      quotaEnforcementMode: plan.throttleOnQuotaMbps > 0 ? 'throttle' : 'hard_cap',
      updatedAt: new Date(),
    })
    .where(eq(vpnEntitlements.planId, planId));
}
