import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../config/database.js';
import {
  adminAuditLogs,
  appSettings,
  dataAddonPackages,
  fxExchangeRates,
  notificationConfigs,
  paymentMethods,
  paymentReceipts,
  paymentSubmissions,
  premiumTrials,
  subscriptionApprovals,
  subscriptionAuditLogs,
  subscriptionNotifications,
  subscriptionPlans,
  subscriptionTiers,
  userDevices,
  userProfiles,
  users,
  userSubscriptions,
  vpnEntitlements,
  wireguardPeers,
} from '../database/schema/index.js';
import {
  type AuthenticatedRequest,
  createVerificationToken,
  issueSessionTokens,
  registerSubscriberAccount,
  requireAdmin,
  requireAuth,
  requireNeon,
  requireSuperAdmin,
} from '../auth/authService.js';
import {
  activateFreeTrialForUser,
  ALLOWED_RECEIPT_MIME_TYPES,
  computeRemainingClock,
  convertXafToCurrency,
  getAdminBillingReports,
  MAX_RECEIPT_BYTES,
  reconcileUserEntitlement,
  resolvePlanEffectivePriceXaf,
  reviewPaymentSubmission,
  revokeUserActivePeers,
  sendSubscriptionNotification,
  submitManualPayment,
  sweepExpiredEntitlements,
  writeSubscriptionAudit,
} from '../services/subscriptionService.js';
import { computeUsageSummary } from '../services/usageService.js';

const tierPayloadSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{2,64}$/).optional(),
  slug: z.string().regex(/^[a-z0-9_-]{2,48}$/),
  name: z.string().min(2).max(64),
  serviceStandard: z.enum(['Low', 'Medium', 'High', 'Very High', 'Extra High']),
  tierRank: z.number().int().min(1).max(100),
  maxBandwidthMbps: z.number().int().min(0).max(100000),
  serverPriority: z.number().int().min(1).max(1000),
  connectionCapacity: z.number().int().min(1).max(500),
  maxDevices: z.number().int().min(1).max(500),
  allowedServerTiersCsv: z.string().min(1).max(64),
  allowedLocationIdsJson: z.array(z.string()).default([]),
  allowedProtocolsCsv: z.string().min(1).max(128).default('wireguard'),
  networkAllocation: z.enum(['shared', 'prioritized', 'dedicated_pool']).default('shared'),
  congestionPolicy: z.string().min(2).max(64).default('standard_fair_queue'),
  featuresJson: z.array(z.string()).default([]),
  active: z.boolean().default(true),
  displayOrder: z.number().int().min(0).max(1000).default(10),
});

const planPayloadSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{2,64}$/).optional(),
  code: z.string().regex(/^[a-z0-9_-]{2,48}$/),
  name: z.string().min(2).max(80),
  description: z.string().max(400).default(''),
  billingPeriod: z.enum(['daily', 'weekly', 'monthly', 'quarterly', 'annually', 'custom']).default('monthly'),
  tierId: z.string().min(2).max(64).nullable().optional(),
  priceXaf: z.number().int().min(0).max(50000000),
  priceUsdCents: z.number().int().min(0).nullable().optional(),
  priceEurCents: z.number().int().min(0).nullable().optional(),
  promotionalPriceXaf: z.number().int().min(0).nullable().optional(),
  promotionalLabel: z.string().max(64).nullable().optional(),
  promotionalEndsAt: z.string().datetime().nullable().optional(),
  currency: z.string().min(3).max(6).default('XAF'),
  durationDays: z.number().int().min(0).max(3650),
  dataQuotaGb: z.number().int().min(0).max(1000000),
  uploadQuotaGb: z.number().int().min(0).max(1000000).default(0),
  downloadQuotaGb: z.number().int().min(0).max(1000000).default(0),
  dailyQuotaGb: z.number().int().min(0).max(100000).default(0),
  weeklyQuotaGb: z.number().int().min(0).max(100000).default(0),
  rolloverEnabled: z.boolean().default(false),
  throttleOnQuotaMbps: z.number().int().min(0).max(10000).default(0),
  fairUseNote: z.string().max(400).default(''),
  isAddon: z.boolean().default(false),
  maxDevices: z.number().int().min(1).max(500),
  maxSimultaneousConnections: z.number().int().min(1).max(500).default(2),
  bandwidthLimitMbps: z.number().int().min(0).max(100000),
  unlimitedBandwidth: z.boolean().default(false),
  unlimitedData: z.boolean().default(false),
  priorityRouting: z.boolean().default(false),
  priorityLevel: z.number().int().min(0).max(1000).default(50),
  allowedLocationIdsJson: z.array(z.string()).default([]),
  allowedProtocolsCsv: z.string().min(1).max(128).default('wireguard'),
  allowedServerTiersCsv: z.string().min(1).max(64).default('free,premium'),
  featuresJson: z.array(z.string()).default([]),
  supportLevel: z.string().min(2).max(40).default('standard'),
  visibility: z.enum(['public', 'hidden', 'internal']).default('public'),
  planCategory: z.enum(['vpn_consumer', 'developer_api', 'bundle']).default('vpn_consumer'),
  apiMaxProjects: z.number().int().min(0).max(1000).default(0),
  apiMaxKeys: z.number().int().min(0).max(5000).default(0),
  apiMonthlyRequestLimit: z.number().int().min(0).max(1000000000).default(0),
  apiRateLimitPerMin: z.number().int().min(1).max(100000).default(60),
  apiAllowedScopesCsv: z.string().max(400).default(''),
  trialEligible: z.boolean().default(true),
  autoExpire: z.boolean().default(true),
  archived: z.boolean().default(false),
  displayOrder: z.number().int().min(0).max(1000).default(10),
  active: z.boolean().default(true),
});

const paymentMethodPayloadSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{2,64}$/).optional(),
  name: z.string().min(2).max(80),
  providerCode: z.string().min(2).max(48),
  accountHolderName: z.string().max(120).default(''),
  registeredNumber: z.string().max(120).default(''),
  countryAvailability: z.string().min(2).max(120).default('CM'),
  supportedCurrenciesCsv: z.string().min(3).max(64).default('XAF'),
  instructions: z.string().max(2000).default(''),
  internationalInstructions: z.string().max(2000).default(''),
  referenceRequirements: z.string().max(300).default(''),
  receiptRequired: z.boolean().default(true),
  minAmount: z.number().int().min(0).default(0),
  maxAmount: z.number().int().min(1).default(10000000),
  enabled: z.boolean().default(false),
  displayOrder: z.number().int().min(0).max(1000).default(10),
  notes: z.string().max(1000).default(''),
});

export function attachBillingRoutes(router: express.Router): void {
  // --- Web / PWA Subscriber Registration ---
  router.post('/auth/signup', async (req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const parsed = z
      .object({
        email: z.string().email().max(160),
        password: z.string().min(10).max(128),
        displayName: z.string().min(1).max(80),
        carrierHint: z.string().max(48).optional(),
        countryCode: z.string().min(2).max(8).optional(),
        deviceFingerprint: z.string().min(8).max(128).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email, displayName, and 10+ character password required.' });
      return;
    }
    try {
      const fp =
        parsed.data.deviceFingerprint ||
        `web-${crypto.createHash('sha256').update(`${parsed.data.email.toLowerCase()}:${req.headers['user-agent'] || 'browser'}`).digest('hex').slice(0, 24)}`;

      const { user, deviceId } = await registerSubscriberAccount({
        email: parsed.data.email,
        password: parsed.data.password,
        displayName: parsed.data.displayName,
        deviceFingerprint: fp,
        deviceModel: 'Web / PWA Client',
        androidSdk: 34,
        appVersion: 'web-1.0.0',
        ipAddress: req.ip,
      });

      const db = getDb();
      if (parsed.data.carrierHint || parsed.data.countryCode) {
        await db
          .update(userProfiles)
          .set({
            carrierHint: parsed.data.carrierHint || null,
            countryCode: parsed.data.countryCode?.toUpperCase() || 'CM',
            updatedAt: new Date(),
          })
          .where(eq(userProfiles.userId, user.id));
      }

      await reconcileUserEntitlement(db, user.id);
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
        email: user.email,
        role: 'subscriber',
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      });
    } catch {
      res.status(409).json({ error: 'An account with that email already exists.' });
    }
  });

  // --- Public Subscription & Payment Catalog (DB-driven, zero hardcoded numbers) ---
  router.get('/billing/catalog', async (_req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const [plans, tiers, methods, fxRates, settingsRows] = await Promise.all([
      db
        .select()
        .from(subscriptionPlans)
        .where(
          and(
            eq(subscriptionPlans.active, true),
            eq(subscriptionPlans.archived, false),
            eq(subscriptionPlans.visibility, 'public'),
          ),
        )
        .orderBy(subscriptionPlans.displayOrder),
      db.select().from(subscriptionTiers).where(eq(subscriptionTiers.active, true)).orderBy(subscriptionTiers.tierRank),
      db.select().from(paymentMethods).where(eq(paymentMethods.enabled, true)).orderBy(paymentMethods.displayOrder),
      db.select().from(fxExchangeRates),
      db.select().from(appSettings).where(eq(appSettings.id, 'default')).limit(1),
    ]);

    const appCfg = settingsRows[0];
    const enrichedPlans = plans.map((p) => {
      const effectivePriceXaf = resolvePlanEffectivePriceXaf(p);
      const usd =
        p.priceUsdCents !== null && p.priceUsdCents !== undefined
          ? Math.round(p.priceUsdCents / 100)
          : convertXafToCurrency(effectivePriceXaf, 'USD', fxRates).expectedAmount;
      const eur =
        p.priceEurCents !== null && p.priceEurCents !== undefined
          ? Math.round(p.priceEurCents / 100)
          : convertXafToCurrency(effectivePriceXaf, 'EUR', fxRates).expectedAmount;
      return {
        ...p,
        effectivePriceXaf,
        convertedPrices: {
          XAF: effectivePriceXaf,
          USD: effectivePriceXaf === 0 ? 0 : usd,
          EUR: effectivePriceXaf === 0 ? 0 : eur,
        },
      };
    });

    res.json({
      plans: enrichedPlans,
      tiers,
      paymentMethods: methods,
      fxRates,
      trialPolicy: {
        trialsEnabled: appCfg?.trialsEnabled ?? true,
        trialDurationDays: appCfg?.trialDurationDays ?? 7,
        minTrialEligibilityMb: appCfg?.minTrialEligibilityMb ?? 0,
        trialTierId: appCfg?.trialTierId ?? 'tier_advanced',
        trialMaxDevices: appCfg?.trialMaxDevices ?? 2,
        trialDataQuotaGb: appCfg?.trialDataQuotaGb ?? 25,
        trialBandwidthMbps: appCfg?.trialBandwidthMbps ?? 150,
        trialFeaturesCsv: appCfg?.trialFeaturesCsv ?? 'full_locations,priority_routing,leak_protection',
      },
    });
  });

  // --- Authenticated Subscriber Account Portal Summary ---
  router.get('/billing/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const userId = req.auth!.sub;

    await sweepExpiredEntitlements(db);
    const entitlement = await reconcileUserEntitlement(db, userId);

    const [
      subs,
      trials,
      submissions,
      notifications,
      devices,
      peers,
      plans,
      tiers,
      methods,
      settingsRows,
      addons,
    ] = await Promise.all([
      db
        .select()
        .from(userSubscriptions)
        .where(eq(userSubscriptions.userId, userId))
        .orderBy(desc(userSubscriptions.createdAt)),
      db.select().from(premiumTrials).where(eq(premiumTrials.userId, userId)).limit(1),
      db
        .select()
        .from(paymentSubmissions)
        .where(eq(paymentSubmissions.userId, userId))
        .orderBy(desc(paymentSubmissions.createdAt)),
      db
        .select()
        .from(subscriptionNotifications)
        .where(
          and(
            eq(subscriptionNotifications.userId, userId),
            eq(subscriptionNotifications.channel, 'in_app'),
          ),
        )
        .orderBy(desc(subscriptionNotifications.createdAt))
        .limit(50),
      db.select().from(userDevices).where(eq(userDevices.userId, userId)),
      db
        .select()
        .from(wireguardPeers)
        .where(eq(wireguardPeers.userId, userId))
        .orderBy(desc(wireguardPeers.createdAt)),
      db.select().from(subscriptionPlans),
      db.select().from(subscriptionTiers),
      db.select().from(paymentMethods),
      db.select().from(appSettings).where(eq(appSettings.id, 'default')).limit(1),
      db.select().from(dataAddonPackages).where(eq(dataAddonPackages.active, true)).orderBy(dataAddonPackages.displayOrder),
    ]);

    const submissionIds = submissions.map((s) => s.id);
    const receiptsMeta =
      submissionIds.length > 0
        ? await db
            .select({
              id: paymentReceipts.id,
              submissionId: paymentReceipts.submissionId,
              fileName: paymentReceipts.fileName,
              mimeType: paymentReceipts.mimeType,
              sizeBytes: paymentReceipts.sizeBytes,
              uploadedAt: paymentReceipts.uploadedAt,
            })
            .from(paymentReceipts)
            .where(inArray(paymentReceipts.submissionId, submissionIds))
        : [];

    const receiptsBySubmission = new Map<string, typeof receiptsMeta>();
    for (const r of receiptsMeta) {
      const list = receiptsBySubmission.get(r.submissionId) || [];
      list.push(r);
      receiptsBySubmission.set(r.submissionId, list);
    }

    const planMap = new Map(plans.map((p) => [p.id, p]));
    const tierMap = new Map(tiers.map((t) => [t.id, t]));
    const methodMap = new Map(methods.map((m) => [m.id, m]));
    const noticeHours = settingsRows[0]?.trialExpiringNoticeHours ?? 48;

    const activeSub =
      subs.find((s) => s.status === 'active' && s.expiresAt.getTime() > Date.now()) ?? null;
    const trialRow = trials[0] ?? null;

    res.json({
      entitlement: {
        ...entitlement,
        tier: entitlement.tierId ? tierMap.get(entitlement.tierId) ?? null : null,
        plan: entitlement.planId ? planMap.get(entitlement.planId) ?? null : null,
        clock: computeRemainingClock(entitlement.expiresAt, noticeHours),
      },
      activeSubscription: activeSub
        ? {
            ...activeSub,
            plan: planMap.get(activeSub.planId) ?? null,
            tier: activeSub.tierId ? tierMap.get(activeSub.tierId) ?? null : null,
            clock: computeRemainingClock(activeSub.expiresAt, noticeHours),
          }
        : null,
      subscriptions: subs.map((s) => ({
        ...s,
        planName: planMap.get(s.planId)?.name ?? s.planId,
        clock: computeRemainingClock(s.expiresAt, noticeHours),
      })),
      trial: trialRow
        ? {
            ...trialRow,
            clock: computeRemainingClock(trialRow.expiresAt, noticeHours),
          }
        : null,
      submissions: submissions.map((s) => ({
        ...s,
        planName: planMap.get(s.planId)?.name ?? s.planId,
        paymentMethodName: methodMap.get(s.paymentMethodId)?.name ?? s.paymentMethodId,
        receipts: receiptsBySubmission.get(s.id) ?? [],
      })),
      notifications,
      unreadNotifications: notifications.filter((n) => !n.readAt).length,
      devices: devices.filter((d) => !d.revokedAt),
      peers,
      usageSummary: computeUsageSummary(entitlement),
      addons,
    });
  });

  router.post('/billing/trial/activate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    let fp = String(req.body?.deviceFingerprint || '').trim();
    if (fp.length < 8) {
      const [dev] = await db
        .select({ deviceFingerprint: userDevices.deviceFingerprint })
        .from(userDevices)
        .where(eq(userDevices.userId, req.auth!.sub))
        .limit(1);
      fp = dev?.deviceFingerprint || '';
    }
    if (fp.length < 8) {
      res.status(400).json({ error: 'Valid deviceFingerprint or registered device required.' });
      return;
    }

    const result = await activateFreeTrialForUser(db, {
      userId: req.auth!.sub,
      deviceFingerprint: fp,
      actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
    });
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({
      trial: {
        ...result.trial,
        clock: computeRemainingClock(result.trial.expiresAt),
      },
      entitlement: result.entitlement,
    });
  });

  router.post('/billing/payments/submit', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const parsed = z
      .object({
        planId: z.string().min(2).max(64),
        paymentMethodId: z.string().min(2).max(64),
        amount: z.number().int().positive(),
        currency: z.string().min(3).max(6),
        transactionReference: z.string().min(3).max(120),
        senderNumber: z.string().min(4).max(64),
        paymentDate: z.string().min(4).max(64),
        userNotes: z.string().max(1000).optional(),
        receipt: z
          .object({
            fileName: z.string().min(1).max(160),
            mimeType: z.string().min(3).max(64),
            base64Content: z.string().min(4),
          })
          .nullable()
          .optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment submission fields', details: parsed.error.flatten() });
      return;
    }

    const parsedDate = new Date(parsed.data.paymentDate);
    if (Number.isNaN(parsedDate.getTime())) {
      res.status(400).json({ error: 'Invalid paymentDate format' });
      return;
    }

    const db = getDb();
    const result = await submitManualPayment(db, {
      userId: req.auth!.sub,
      actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
      planId: parsed.data.planId,
      paymentMethodId: parsed.data.paymentMethodId,
      amount: parsed.data.amount,
      currency: parsed.data.currency,
      transactionReference: parsed.data.transactionReference,
      senderNumber: parsed.data.senderNumber,
      paymentDate: parsedDate,
      userNotes: parsed.data.userNotes,
      receipt: parsed.data.receipt ?? null,
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({
      submission: result.submission,
      subscription: result.subscription,
    });
  });

  router.post(
    '/billing/payments/:submissionId/resubmit',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!requireNeon(res)) return;
      const parsed = z
        .object({
          transactionReference: z.string().min(3).max(120).optional(),
          senderNumber: z.string().min(4).max(64).optional(),
          userNotes: z.string().max(1000).optional(),
          receipt: z
            .object({
              fileName: z.string().min(1).max(160),
              mimeType: z.string().min(3).max(64),
              base64Content: z.string().min(4),
            })
            .nullable()
            .optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid additional evidence payload' });
        return;
      }

      let receiptBytes: Buffer | null = null;
      if (parsed.data.receipt) {
        if (!ALLOWED_RECEIPT_MIME_TYPES.has(parsed.data.receipt.mimeType)) {
          res.status(400).json({ error: 'Receipt must be PNG, JPEG, WEBP, or PDF.' });
          return;
        }
        const stripped = parsed.data.receipt.base64Content.replace(/^data:[^;]+;base64,/, '');
        receiptBytes = Buffer.from(stripped, 'base64');
        if (receiptBytes.length === 0 || receiptBytes.length > MAX_RECEIPT_BYTES) {
          res.status(400).json({ error: 'Receipt must be non-empty and under 2 MB.' });
          return;
        }
      }

      const db = getDb();
      const submissionId = String(req.params.submissionId);
      const outcome = await db.transaction(async (tx) => {
        const [subm] = await tx
          .select()
          .from(paymentSubmissions)
          .where(
            and(
              eq(paymentSubmissions.id, submissionId),
              eq(paymentSubmissions.userId, req.auth!.sub),
            ),
          )
          .for('update')
          .limit(1);
        if (!subm) return { status: 404 as const, error: 'Payment submission not found' };
        if (subm.status !== 'additional_evidence_requested' && subm.status !== 'pending') {
          return {
            status: 409 as const,
            error: `Cannot resubmit evidence for submission in status "${subm.status}"`,
          };
        }

        const now = new Date();
        const [updated] = await tx
          .update(paymentSubmissions)
          .set({
            status: 'pending',
            transactionReference: parsed.data.transactionReference?.trim() || subm.transactionReference,
            senderNumber: parsed.data.senderNumber?.trim() || subm.senderNumber,
            userNotes: parsed.data.userNotes !== undefined ? parsed.data.userNotes.trim() : subm.userNotes,
            updatedAt: now,
          })
          .where(eq(paymentSubmissions.id, subm.id))
          .returning();

        if (subm.subscriptionId) {
          await tx
            .update(userSubscriptions)
            .set({ status: 'payment_submitted', updatedAt: now })
            .where(eq(userSubscriptions.id, subm.subscriptionId));
        }

        if (receiptBytes && parsed.data.receipt) {
          const sha256Hash = crypto.createHash('sha256').update(receiptBytes).digest('hex');
          await tx.insert(paymentReceipts).values({
            submissionId: subm.id,
            userId: req.auth!.sub,
            fileName: parsed.data.receipt.fileName.replace(/[^\w.\- ()]/g, '_').slice(0, 120) || 'receipt',
            mimeType: parsed.data.receipt.mimeType,
            sizeBytes: receiptBytes.length,
            sha256Hash,
            contentBase64: receiptBytes.toString('base64'),
          });
        }

        await writeSubscriptionAudit(tx, {
          actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
          targetUserId: req.auth!.sub,
          action: 'PAYMENT_EVIDENCE_RESUBMITTED',
          entityType: 'payment_submissions',
          entityId: subm.id,
          afterState: { status: 'pending', receiptUploaded: Boolean(receiptBytes) },
        });

        return { status: 200 as const, submission: updated };
      });

      if ('error' in outcome) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json({ submission: outcome.submission });
    },
  );

  router.post(
    '/billing/notifications/:id/read',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!requireNeon(res)) return;
      const db = getDb();
      await db
        .update(subscriptionNotifications)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(subscriptionNotifications.id, String(req.params.id)),
            eq(subscriptionNotifications.userId, req.auth!.sub),
          ),
        );
      res.json({ ok: true });
    },
  );

  // Authenticated receipt access (owner or admin/super_admin only)
  router.get('/receipts/:receiptId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const [receipt] = await db
      .select()
      .from(paymentReceipts)
      .where(eq(paymentReceipts.id, String(req.params.receiptId)))
      .limit(1);

    if (!receipt) {
      res.status(404).json({ error: 'Receipt not found' });
      return;
    }

    const isOwner = receipt.userId === req.auth!.sub;
    const isAdminUser = req.auth!.role === 'admin' || req.auth!.role === 'super_admin';
    if (!isOwner && !isAdminUser) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    if (req.query.raw === '1') {
      const buf = Buffer.from(receipt.contentBase64, 'base64');
      res.setHeader('Content-Type', receipt.mimeType);
      res.setHeader('Content-Disposition', `inline; filename="${receipt.fileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(buf);
      return;
    }

    res.json({
      id: receipt.id,
      fileName: receipt.fileName,
      mimeType: receipt.mimeType,
      sizeBytes: receipt.sizeBytes,
      sha256Hash: receipt.sha256Hash,
      uploadedAt: receipt.uploadedAt,
      dataUrl: `data:${receipt.mimeType};base64,${receipt.contentBase64}`,
    });
  });

  // =========================================================================
  // SUPER ADMIN SUBSCRIPTION, TIER, TRIAL, PAYMENT, APPROVAL & REPORTING API
  // =========================================================================

  // A. Configurable Service Tiers
  router.get('/admin/tiers', requireAuth, requireAdmin, async (_req, res) => {
    const db = getDb();
    const tiers = await db
      .select()
      .from(subscriptionTiers)
      .orderBy(subscriptionTiers.tierRank, subscriptionTiers.displayOrder);
    res.json({ tiers });
  });

  router.post('/admin/tiers', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = tierPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid tier configuration', details: parsed.error.flatten() });
      return;
    }
    const db = getDb();
    const d = parsed.data;
    const id = d.id || `tier_${d.slug}`;
    const [tier] = await db
      .insert(subscriptionTiers)
      .values({ ...d, id, updatedAt: new Date() })
      .returning();
    await writeSubscriptionAudit(db, {
      actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
      action: 'TIER_CREATED',
      entityType: 'subscription_tiers',
      entityId: tier.id,
      afterState: tier,
    });
    res.status(201).json({ tier });
  });

  router.put('/admin/tiers/:id', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = tierPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid tier configuration', details: parsed.error.flatten() });
      return;
    }
    const db = getDb();
    const id = String(req.params.id);
    const [existing] = await db.select().from(subscriptionTiers).where(eq(subscriptionTiers.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Tier not found' });
      return;
    }
    const d = parsed.data;
    const [updated] = await db
      .update(subscriptionTiers)
      .set({
        slug: d.slug,
        name: d.name,
        serviceStandard: d.serviceStandard,
        tierRank: d.tierRank,
        maxBandwidthMbps: d.maxBandwidthMbps,
        serverPriority: d.serverPriority,
        connectionCapacity: d.connectionCapacity,
        maxDevices: d.maxDevices,
        allowedServerTiersCsv: d.allowedServerTiersCsv,
        allowedLocationIdsJson: d.allowedLocationIdsJson,
        allowedProtocolsCsv: d.allowedProtocolsCsv,
        networkAllocation: d.networkAllocation,
        congestionPolicy: d.congestionPolicy,
        featuresJson: d.featuresJson,
        active: d.active,
        displayOrder: d.displayOrder,
        updatedAt: new Date(),
      })
      .where(eq(subscriptionTiers.id, id))
      .returning();

    await writeSubscriptionAudit(db, {
      actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
      action: 'TIER_UPDATED',
      entityType: 'subscription_tiers',
      entityId: id,
      beforeState: existing,
      afterState: updated,
    });
    res.json({ tier: updated });
  });

  router.delete('/admin/tiers/:id', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const id = String(req.params.id);
    const [inUse] = await db
      .select({ id: subscriptionPlans.id })
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.tierId, id))
      .limit(1);
    if (inUse) {
      res.status(409).json({ error: 'Tier is linked to one or more plans. Reassign those plans before deleting.' });
      return;
    }
    await db.delete(subscriptionTiers).where(eq(subscriptionTiers.id, id));
    await writeSubscriptionAudit(db, {
      actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
      action: 'TIER_DELETED',
      entityType: 'subscription_tiers',
      entityId: id,
    });
    res.json({ ok: true });
  });

  // B. Configurable Subscription Plans
  router.get('/admin/plans', requireAuth, requireAdmin, async (_req, res) => {
    const db = getDb();
    const plans = await db
      .select()
      .from(subscriptionPlans)
      .orderBy(subscriptionPlans.displayOrder, subscriptionPlans.priceXaf);
    res.json({ plans });
  });

  router.post('/admin/plans', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = planPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid subscription plan payload', details: parsed.error.flatten() });
      return;
    }
    const db = getDb();
    const d = parsed.data;
    const id = d.id || `plan_${d.code}`;
    try {
      const [plan] = await db
        .insert(subscriptionPlans)
        .values({
          ...d,
          id,
          promotionalEndsAt: d.promotionalEndsAt ? new Date(d.promotionalEndsAt) : null,
          updatedAt: new Date(),
        })
        .returning();
      await writeSubscriptionAudit(db, {
        actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
        action: 'PLAN_CREATED',
        entityType: 'subscription_plans',
        entityId: plan.id,
        afterState: plan,
      });
      res.status(201).json({ plan });
    } catch {
      res.status(409).json({ error: 'Plan ID or code already exists.' });
    }
  });

  router.patch('/admin/plans/:id/status', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = z
      .object({
        active: z.boolean().optional(),
        archived: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status payload' });
      return;
    }
    const db = getDb();
    const id = String(req.params.id);
    const [existing] = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Plan not found' });
      return;
    }
    const [updated] = await db
      .update(subscriptionPlans)
      .set({
        active: parsed.data.active ?? existing.active,
        archived: parsed.data.archived ?? existing.archived,
        updatedAt: new Date(),
      })
      .where(eq(subscriptionPlans.id, id))
      .returning();
    await writeSubscriptionAudit(db, {
      actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
      action: 'PLAN_STATUS_UPDATED',
      entityType: 'subscription_plans',
      entityId: id,
      beforeState: { active: existing.active, archived: existing.archived },
      afterState: { active: updated.active, archived: updated.archived },
    });
    res.json({ plan: updated });
  });

  router.delete('/admin/plans/:id', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const id = String(req.params.id);
    const [hasSub] = await db
      .select({ id: userSubscriptions.id })
      .from(userSubscriptions)
      .where(eq(userSubscriptions.planId, id))
      .limit(1);
    const [hasPay] = await db
      .select({ id: paymentSubmissions.id })
      .from(paymentSubmissions)
      .where(eq(paymentSubmissions.planId, id))
      .limit(1);
    if (hasSub || hasPay) {
      res.status(409).json({
        error: 'Plan has historical subscriptions or payments and cannot be hard-deleted. Archive or deactivate it instead.',
      });
      return;
    }
    await db.delete(subscriptionPlans).where(eq(subscriptionPlans.id, id));
    await writeSubscriptionAudit(db, {
      actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
      action: 'PLAN_DELETED',
      entityType: 'subscription_plans',
      entityId: id,
    });
    res.json({ ok: true });
  });

  // C. Free Trial Settings & Controls
  router.get('/admin/trials/settings', requireAuth, requireAdmin, async (_req, res) => {
    const db = getDb();
    const [cfg] = await db.select().from(appSettings).where(eq(appSettings.id, 'default')).limit(1);
    res.json({ settings: cfg ?? null });
  });

  router.put('/admin/trials/settings', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = z
      .object({
        trialsEnabled: z.boolean(),
        trialDurationDays: z.number().int().min(1).max(90),
        minTrialEligibilityMb: z.number().int().min(0).max(10000),
        trialTierId: z.string().min(2).max(64),
        trialMaxDevices: z.number().int().min(1).max(20),
        trialDataQuotaGb: z.number().int().min(1).max(10000),
        trialBandwidthMbps: z.number().int().min(0).max(100000),
        trialFeaturesCsv: z.string().max(400),
        trialEnforceDeviceFingerprint: z.boolean(),
        trialExpiringNoticeHours: z.number().int().min(1).max(240),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid trial settings payload', details: parsed.error.flatten() });
      return;
    }
    const db = getDb();
    const [existing] = await db.select().from(appSettings).where(eq(appSettings.id, 'default')).limit(1);
    const [updated] = await db
      .insert(appSettings)
      .values({ id: 'default', ...parsed.data, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: appSettings.id,
        set: { ...parsed.data, updatedAt: new Date() },
      })
      .returning();

    await writeSubscriptionAudit(db, {
      actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
      action: 'TRIAL_POLICY_UPDATED',
      entityType: 'app_settings',
      entityId: 'default',
      beforeState: existing ?? null,
      afterState: updated,
    });
    res.json({ settings: updated });
  });

  router.post(
    '/admin/trials/:userId/extend',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = z
        .object({
          extendDays: z.number().int().min(1).max(90),
          reason: z.string().min(2).max(300).default('Extended by Super Admin'),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid extendDays (1-90) required' });
        return;
      }
      const db = getDb();
      const userId = String(req.params.userId);
      const [trial] = await db
        .select()
        .from(premiumTrials)
        .where(eq(premiumTrials.userId, userId))
        .limit(1);
      if (!trial) {
        res.status(404).json({ error: 'No trial record found for this user.' });
        return;
      }
      const anchor = trial.expiresAt.getTime() > Date.now() ? trial.expiresAt : new Date();
      const nextExpiresAt = new Date(anchor.getTime() + parsed.data.extendDays * 86_400_000);
      const [updated] = await db
        .update(premiumTrials)
        .set({
          status: 'active',
          expiresAt: nextExpiresAt,
          durationDays: trial.durationDays + parsed.data.extendDays,
          extendedCount: trial.extendedCount + 1,
          reminderSentAt: null,
          updatedAt: new Date(),
        })
        .where(eq(premiumTrials.id, trial.id))
        .returning();

      await reconcileUserEntitlement(db, userId);
      await sendSubscriptionNotification(db, {
        userId,
        eventType: 'trial_extended',
        title: 'Free Trial Extended',
        body: `Your free trial was extended by ${parsed.data.extendDays} days and is now active until ${nextExpiresAt.toUTCString()}.`,
      });
      await writeSubscriptionAudit(db, {
        actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
        targetUserId: userId,
        action: 'TRIAL_EXTENDED',
        entityType: 'premium_trials',
        entityId: trial.id,
        beforeState: { expiresAt: trial.expiresAt.toISOString(), status: trial.status },
        afterState: { expiresAt: nextExpiresAt.toISOString(), status: 'active' },
        reason: parsed.data.reason,
      });
      res.json({ trial: updated });
    },
  );

  router.post(
    '/admin/trials/:userId/revoke',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const reason = String(req.body?.reason || 'Revoked by Super Admin').trim();
      const db = getDb();
      const userId = String(req.params.userId);
      const [trial] = await db
        .select()
        .from(premiumTrials)
        .where(eq(premiumTrials.userId, userId))
        .limit(1);
      if (!trial) {
        res.status(404).json({ error: 'No trial record found for this user.' });
        return;
      }
      const now = new Date();
      const [updated] = await db
        .update(premiumTrials)
        .set({
          status: 'revoked',
          revokedAt: now,
          revokedByUserId: req.auth!.sub,
          revokeReason: reason,
          updatedAt: now,
        })
        .where(eq(premiumTrials.id, trial.id))
        .returning();

      await reconcileUserEntitlement(db, userId);
      const rev = await revokeUserActivePeers(db, {
        userId,
        reason: `Trial revoked: ${reason}`,
        includeFreePeers: false,
      });
      await sendSubscriptionNotification(db, {
        userId,
        eventType: 'trial_revoked',
        title: 'Free Trial Revoked',
        body: `Your free trial access was revoked: ${reason}`,
      });
      await writeSubscriptionAudit(db, {
        actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
        targetUserId: userId,
        action: 'TRIAL_REVOKED',
        entityType: 'premium_trials',
        entityId: trial.id,
        beforeState: { status: trial.status },
        afterState: { status: 'revoked', revokedPeers: rev.revokedCount },
        reason,
      });
      res.json({ trial: updated, revokedPeers: rev.revokedCount });
    },
  );

  // D. Configurable Manual Payment Methods, FX Rates & Notifications
  router.get('/admin/payment-methods', requireAuth, requireAdmin, async (_req, res) => {
    const db = getDb();
    const methods = await db.select().from(paymentMethods).orderBy(paymentMethods.displayOrder);
    res.json({ paymentMethods: methods });
  });

  router.post(
    '/admin/payment-methods',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = paymentMethodPayloadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid payment method payload', details: parsed.error.flatten() });
        return;
      }
      const db = getDb();
      const d = parsed.data;
      if (d.enabled && (!d.registeredNumber.trim() || !d.accountHolderName.trim() || !d.instructions.trim())) {
        res.status(400).json({
          error: 'Account holder name, registered payment number/account, and payment instructions are required before enabling.',
        });
        return;
      }
      const id =
        d.id ||
        `pm_${d.providerCode.replace(/[^a-zA-Z0-9_]/g, '_')}_${Date.now().toString(36)}`;
      const [method] = await db
        .insert(paymentMethods)
        .values({ ...d, id, updatedAt: new Date() })
        .returning();
      await writeSubscriptionAudit(db, {
        actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
        action: 'PAYMENT_METHOD_CREATED',
        entityType: 'payment_methods',
        entityId: method.id,
        afterState: method,
      });
      res.status(201).json({ paymentMethod: method });
    },
  );

  router.put(
    '/admin/payment-methods/:id',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = paymentMethodPayloadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid payment method payload', details: parsed.error.flatten() });
        return;
      }
      const db = getDb();
      const id = String(req.params.id);
      const [existing] = await db.select().from(paymentMethods).where(eq(paymentMethods.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Payment method not found' });
        return;
      }
      const d = parsed.data;
      if (d.enabled && (!d.registeredNumber.trim() || !d.accountHolderName.trim() || !d.instructions.trim())) {
        res.status(400).json({
          error: 'Configure account holder name, registered number/account, and payment instructions before enabling.',
        });
        return;
      }
      const [updated] = await db
        .update(paymentMethods)
        .set({
          name: d.name,
          providerCode: d.providerCode,
          accountHolderName: d.accountHolderName,
          registeredNumber: d.registeredNumber,
          countryAvailability: d.countryAvailability,
          supportedCurrenciesCsv: d.supportedCurrenciesCsv.toUpperCase(),
          instructions: d.instructions,
          internationalInstructions: d.internationalInstructions,
          referenceRequirements: d.referenceRequirements,
          receiptRequired: d.receiptRequired,
          minAmount: d.minAmount,
          maxAmount: d.maxAmount,
          enabled: d.enabled,
          displayOrder: d.displayOrder,
          notes: d.notes,
          updatedAt: new Date(),
        })
        .where(eq(paymentMethods.id, id))
        .returning();

      await writeSubscriptionAudit(db, {
        actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
        action: 'PAYMENT_METHOD_UPDATED',
        entityType: 'payment_methods',
        entityId: id,
        beforeState: existing,
        afterState: updated,
      });
      res.json({ paymentMethod: updated });
    },
  );

  router.delete(
    '/admin/payment-methods/:id',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const id = String(req.params.id);
      const [inUse] = await db
        .select({ id: paymentSubmissions.id })
        .from(paymentSubmissions)
        .where(eq(paymentSubmissions.paymentMethodId, id))
        .limit(1);
      if (inUse) {
        res.status(409).json({ error: 'Payment method has submission history and cannot be deleted. Disable it instead.' });
        return;
      }
      await db.delete(paymentMethods).where(eq(paymentMethods.id, id));
      res.json({ ok: true });
    },
  );

  router.get('/admin/fx-rates', requireAuth, requireAdmin, async (_req, res) => {
    const db = getDb();
    const fxRates = await db.select().from(fxExchangeRates);
    res.json({ fxRates });
  });

  router.put('/admin/fx-rates', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = z
      .object({
        rates: z.array(
          z.object({
            baseCurrency: z.string().min(3).max(6),
            quoteCurrency: z.literal('XAF'),
            rate: z.number().positive(),
          }),
        ),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid FX rates payload' });
      return;
    }
    const db = getDb();
    for (const r of parsed.data.rates) {
      const base = r.baseCurrency.toUpperCase();
      const id = `${base}_XAF`;
      await db
        .insert(fxExchangeRates)
        .values({
          id,
          baseCurrency: base,
          quoteCurrency: 'XAF',
          rate: r.rate.toFixed(6),
          updatedByUserId: req.auth!.sub,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: fxExchangeRates.id,
          set: {
            rate: r.rate.toFixed(6),
            updatedByUserId: req.auth!.sub,
            updatedAt: new Date(),
          },
        });
    }
    await writeSubscriptionAudit(db, {
      actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
      action: 'FX_RATES_UPDATED',
      entityType: 'fx_exchange_rates',
      entityId: 'XAF',
      afterState: parsed.data.rates,
    });
    const fxRates = await db.select().from(fxExchangeRates);
    res.json({ fxRates });
  });

  router.get('/admin/notifications/config', requireAuth, requireAdmin, async (_req, res) => {
    const db = getDb();
    const [cfg] = await db
      .select()
      .from(notificationConfigs)
      .where(eq(notificationConfigs.id, 'default'))
      .limit(1);
    res.json({ config: cfg ?? null });
  });

  router.put(
    '/admin/notifications/config',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = z
        .object({
          emailEnabled: z.boolean(),
          smsEnabled: z.boolean(),
          inAppEnabled: z.boolean(),
          senderName: z.string().min(1).max(120),
          senderEmail: z.string().email().max(160),
          smsWebhookUrl: z.string().max(300).default(''),
          trialExpiringDaysBefore: z.number().int().min(1).max(14),
          subscriptionExpiringDaysBefore: z.number().int().min(1).max(30),
          templatesJson: z.record(z.string(), z.string()).default({}),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid notification configuration' });
        return;
      }
      const db = getDb();
      const [config] = await db
        .insert(notificationConfigs)
        .values({ id: 'default', ...parsed.data, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: notificationConfigs.id,
          set: { ...parsed.data, updatedAt: new Date() },
        })
        .returning();
      res.json({ config });
    },
  );

  // E. Manual Payment Verification Queue & Approval Actions
  router.get('/admin/payments/submissions', requireAuth, requireAdmin, async (req, res) => {
    const db = getDb();
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const methodFilter = typeof req.query.methodId === 'string' ? req.query.methodId.trim() : '';
    const planFilter = typeof req.query.planId === 'string' ? req.query.planId.trim() : '';
    const searchFilter = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const conditions = [];
    if (statusFilter) conditions.push(eq(paymentSubmissions.status, statusFilter));
    if (methodFilter) conditions.push(eq(paymentSubmissions.paymentMethodId, methodFilter));
    if (planFilter) conditions.push(eq(paymentSubmissions.planId, planFilter));

    const [rows, allUsers, allProfiles, allPlans, allMethods, allReceipts, allApprovals] =
      await Promise.all([
        conditions.length > 0
          ? db
              .select()
              .from(paymentSubmissions)
              .where(and(...conditions))
              .orderBy(desc(paymentSubmissions.createdAt))
              .limit(200)
          : db.select().from(paymentSubmissions).orderBy(desc(paymentSubmissions.createdAt)).limit(200),
        db.select({ id: users.id, email: users.email }).from(users),
        db.select({ userId: userProfiles.userId, displayName: userProfiles.displayName }).from(userProfiles),
        db.select().from(subscriptionPlans),
        db.select().from(paymentMethods),
        db
          .select({
            id: paymentReceipts.id,
            submissionId: paymentReceipts.submissionId,
            fileName: paymentReceipts.fileName,
            mimeType: paymentReceipts.mimeType,
            sizeBytes: paymentReceipts.sizeBytes,
            sha256Hash: paymentReceipts.sha256Hash,
            uploadedAt: paymentReceipts.uploadedAt,
          })
          .from(paymentReceipts),
        db.select().from(subscriptionApprovals).orderBy(desc(subscriptionApprovals.decidedAt)),
      ]);

    const userMap = new Map(allUsers.map((u) => [u.id, u.email]));
    const profileMap = new Map(allProfiles.map((p) => [p.userId, p.displayName]));
    const planMap = new Map(allPlans.map((p) => [p.id, p]));
    const methodMap = new Map(allMethods.map((m) => [m.id, m]));
    const receiptsMap = new Map<string, typeof allReceipts>();
    for (const r of allReceipts) {
      const arr = receiptsMap.get(r.submissionId) || [];
      arr.push(r);
      receiptsMap.set(r.submissionId, arr);
    }
    const approvalsMap = new Map<string, typeof allApprovals>();
    for (const a of allApprovals) {
      if (!a.submissionId) continue;
      const arr = approvalsMap.get(a.submissionId) || [];
      arr.push(a);
      approvalsMap.set(a.submissionId, arr);
    }

    const mapped = rows
      .map((r) => ({
        ...r,
        userEmail: userMap.get(r.userId) ?? 'unknown',
        userDisplayName: profileMap.get(r.userId) ?? null,
        planName: planMap.get(r.planId)?.name ?? r.planId,
        paymentMethodName: methodMap.get(r.paymentMethodId)?.name ?? r.paymentMethodId,
        receipts: receiptsMap.get(r.id) ?? [],
        approvals: approvalsMap.get(r.id) ?? [],
      }))
      .filter((r) => {
        if (!searchFilter) return true;
        return (
          r.transactionReference.toLowerCase().includes(searchFilter) ||
          r.senderNumber.toLowerCase().includes(searchFilter) ||
          r.userEmail.toLowerCase().includes(searchFilter) ||
          (r.userDisplayName || '').toLowerCase().includes(searchFilter)
        );
      });

    res.json({ submissions: mapped });
  });

  router.post(
    '/admin/payments/submissions/:id/review',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = z
        .object({
          decision: z.enum(['approved', 'rejected', 'evidence_requested']),
          verificationNotes: z.string().max(1000).optional(),
          rejectionReason: z.string().max(1000).optional(),
          additionalEvidencePrompt: z.string().max(1000).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid review decision payload' });
        return;
      }
      const db = getDb();
      const result = await reviewPaymentSubmission(db, {
        submissionId: String(req.params.id),
        decision: parsed.data.decision,
        verificationNotes: parsed.data.verificationNotes,
        rejectionReason: parsed.data.rejectionReason,
        additionalEvidencePrompt: parsed.data.additionalEvidencePrompt,
        admin: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
      });
      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json(result);
    },
  );

  // F. Subscription Management & Manual Grants
  router.get('/admin/subscriptions', requireAuth, requireAdmin, async (_req, res) => {
    const db = getDb();
    await sweepExpiredEntitlements(db);
    const [subs, allUsers, allPlans, allTiers] = await Promise.all([
      db.select().from(userSubscriptions).orderBy(desc(userSubscriptions.createdAt)).limit(250),
      db.select({ id: users.id, email: users.email }).from(users),
      db.select().from(subscriptionPlans),
      db.select().from(subscriptionTiers),
    ]);
    const userMap = new Map(allUsers.map((u) => [u.id, u.email]));
    const planMap = new Map(allPlans.map((p) => [p.id, p]));
    const tierMap = new Map(allTiers.map((t) => [t.id, t]));

    res.json({
      subscriptions: subs.map((s) => ({
        ...s,
        userEmail: userMap.get(s.userId) ?? 'unknown',
        planName: planMap.get(s.planId)?.name ?? s.planId,
        tierName: s.tierId ? tierMap.get(s.tierId)?.name ?? s.tierId : null,
        clock: computeRemainingClock(s.expiresAt),
      })),
    });
  });

  router.post(
    '/admin/subscriptions/grant',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = z
        .object({
          userId: z.string().uuid(),
          planId: z.string().min(2).max(64),
          durationDays: z.number().int().min(1).max(3650).optional(),
          reason: z.string().min(2).max(400).default('Granted by Super Admin'),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid manual subscription grant payload' });
        return;
      }
      const db = getDb();
      const [user] = await db.select().from(users).where(eq(users.id, parsed.data.userId)).limit(1);
      const [plan] = await db
        .select()
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.id, parsed.data.planId))
        .limit(1);
      if (!user || !plan) {
        res.status(404).json({ error: 'User or subscription plan not found.' });
        return;
      }

      const now = new Date();
      const days = parsed.data.durationDays ?? Math.max(1, plan.durationDays || 30);
      const expiresAt = new Date(now.getTime() + days * 86_400_000);

      const sub = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(userSubscriptions)
          .values({
            userId: user.id,
            planId: plan.id,
            tierId: plan.tierId,
            status: 'active',
            currency: plan.currency,
            amountPaid: 0,
            approvedByUserId: req.auth!.sub,
            approvedAt: now,
            autoExpire: plan.autoExpire,
            startsAt: now,
            expiresAt,
            updatedAt: now,
          })
          .returning();

        await reconcileUserEntitlement(tx, user.id);
        await tx.insert(subscriptionApprovals).values({
          subscriptionId: created.id,
          approvedByUserId: req.auth!.sub,
          decision: 'approved',
          verificationNotes: parsed.data.reason,
          provisioningStatus: 'provisioned',
          provisioningDetail: `Direct Super Admin grant (${days}d)`,
          decidedAt: now,
        });
        await sendSubscriptionNotification(tx, {
          userId: user.id,
          eventType: 'subscription_granted',
          title: 'Subscription Activated',
          body: `${plan.name} was activated on your account until ${expiresAt.toUTCString()}.`,
        });
        await writeSubscriptionAudit(tx, {
          actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
          targetUserId: user.id,
          action: 'SUBSCRIPTION_GRANTED',
          entityType: 'user_subscriptions',
          entityId: created.id,
          afterState: created,
          reason: parsed.data.reason,
        });
        return created;
      });

      res.status(201).json({ subscription: sub });
    },
  );

  router.post(
    '/admin/subscriptions/:id/action',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = z
        .object({
          action: z.enum(['activate', 'renew', 'extend', 'suspend', 'cancel', 'change_plan']),
          extendDays: z.number().int().min(1).max(3650).optional(),
          planId: z.string().min(2).max(64).optional(),
          reason: z.string().max(400).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid subscription action payload' });
        return;
      }

      const db = getDb();
      const id = String(req.params.id);
      const [sub] = await db.select().from(userSubscriptions).where(eq(userSubscriptions.id, id)).limit(1);
      if (!sub) {
        res.status(404).json({ error: 'Subscription not found.' });
        return;
      }

      const [plan] = await db
        .select()
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.id, parsed.data.planId || sub.planId))
        .limit(1);
      if (!plan) {
        res.status(404).json({ error: 'Plan not found.' });
        return;
      }

      const now = new Date();
      let nextStatus = sub.status;
      let nextExpiresAt = sub.expiresAt;
      let nextPlanId = sub.planId;
      let nextTierId = sub.tierId;
      let suspendedReason = sub.suspendedReason;
      let cancelledAt = sub.cancelledAt;

      if (parsed.data.action === 'activate') {
        nextStatus = 'active';
        if (nextExpiresAt.getTime() <= now.getTime()) {
          nextExpiresAt = new Date(now.getTime() + Math.max(1, plan.durationDays || 30) * 86_400_000);
        }
        suspendedReason = null;
      } else if (parsed.data.action === 'renew' || parsed.data.action === 'extend') {
        const days = parsed.data.extendDays ?? Math.max(1, plan.durationDays || 30);
        const anchor = sub.expiresAt.getTime() > now.getTime() ? sub.expiresAt : now;
        nextExpiresAt = new Date(anchor.getTime() + days * 86_400_000);
        nextStatus = 'active';
        suspendedReason = null;
      } else if (parsed.data.action === 'suspend') {
        nextStatus = 'suspended';
        suspendedReason = parsed.data.reason?.trim() || 'Suspended by Super Admin';
      } else if (parsed.data.action === 'cancel') {
        nextStatus = 'cancelled';
        cancelledAt = now;
      } else if (parsed.data.action === 'change_plan') {
        nextPlanId = plan.id;
        nextTierId = plan.tierId;
      }

      const resetNotices =
        parsed.data.action === 'activate' ||
        parsed.data.action === 'renew' ||
        parsed.data.action === 'extend';

      const [updated] = await db
        .update(userSubscriptions)
        .set({
          planId: nextPlanId,
          tierId: nextTierId,
          status: nextStatus,
          expiresAt: nextExpiresAt,
          suspendedReason,
          cancelledAt,
          ...(resetNotices ? { reminderSentAt: null, expiredNoticeSentAt: null } : {}),
          updatedAt: now,
        })
        .where(eq(userSubscriptions.id, sub.id))
        .returning();

      const ent = await reconcileUserEntitlement(db, sub.userId);
      let revokedPeers = 0;
      if (parsed.data.action === 'suspend' || parsed.data.action === 'cancel') {
        const rev = await revokeUserActivePeers(db, {
          userId: sub.userId,
          reason: `Subscription ${parsed.data.action}: ${parsed.data.reason || 'Admin action'}`,
          includeFreePeers: parsed.data.action === 'suspend' || ent.status !== 'enabled',
        });
        revokedPeers = rev.revokedCount;
      }

      await sendSubscriptionNotification(db, {
        userId: sub.userId,
        eventType: `subscription_${parsed.data.action}`,
        title: `Subscription ${parsed.data.action.replace('_', ' ')}`,
        body:
          parsed.data.reason ||
          `Your subscription (${plan.name}) status is now "${nextStatus}".`,
      });

      await writeSubscriptionAudit(db, {
        actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
        targetUserId: sub.userId,
        action: `SUBSCRIPTION_${parsed.data.action.toUpperCase()}`,
        entityType: 'user_subscriptions',
        entityId: sub.id,
        beforeState: { status: sub.status, planId: sub.planId, expiresAt: sub.expiresAt.toISOString() },
        afterState: {
          status: nextStatus,
          planId: nextPlanId,
          expiresAt: nextExpiresAt.toISOString(),
          revokedPeers,
        },
        reason: parsed.data.reason ?? null,
      });

      res.json({ subscription: updated, entitlement: ent, revokedPeers });
    },
  );

  // G. VPN Entitlement Management & Sweep
  router.get('/admin/entitlements', requireAuth, requireAdmin, async (_req, res) => {
    const db = getDb();
    await sweepExpiredEntitlements(db);
    const [rows, allUsers, allPlans, allTiers] = await Promise.all([
      db.select().from(vpnEntitlements).orderBy(desc(vpnEntitlements.updatedAt)),
      db.select({ id: users.id, email: users.email, accountStatus: users.accountStatus }).from(users),
      db.select().from(subscriptionPlans),
      db.select().from(subscriptionTiers),
    ]);
    const userMap = new Map(allUsers.map((u) => [u.id, u]));
    const planMap = new Map(allPlans.map((p) => [p.id, p]));
    const tierMap = new Map(allTiers.map((t) => [t.id, t]));

    res.json({
      entitlements: rows.map((e) => ({
        ...e,
        userEmail: userMap.get(e.userId)?.email ?? 'unknown',
        accountStatus: userMap.get(e.userId)?.accountStatus ?? 'active',
        planName: e.planId ? planMap.get(e.planId)?.name ?? e.planId : null,
        tierName: e.tierId ? tierMap.get(e.tierId)?.name ?? e.tierId : null,
        clock: computeRemainingClock(e.expiresAt),
      })),
    });
  });

  router.post(
    '/admin/entitlements/:userId/action',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = z
        .object({
          action: z.enum(['revoke', 'restore', 'reconcile', 'retry_provision']),
          reason: z.string().max(400).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid entitlement action payload' });
        return;
      }

      const db = getDb();
      const userId = String(req.params.userId);
      const now = new Date();
      let ent: typeof vpnEntitlements.$inferSelect;
      let revokedPeers = 0;

      if (parsed.data.action === 'revoke') {
        const [u] = await db
          .insert(vpnEntitlements)
          .values({
            userId,
            sourceType: 'none',
            status: 'disabled',
            maxDevices: 0,
            maxConnections: 0,
            allowedServerTiersCsv: '',
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: vpnEntitlements.userId,
            set: {
              status: 'disabled',
              maxDevices: 0,
              maxConnections: 0,
              allowedServerTiersCsv: '',
              provisioningError: parsed.data.reason || 'Revoked by Super Admin',
              updatedAt: now,
            },
          })
          .returning();
        ent = u;
        const rev = await revokeUserActivePeers(db, {
          userId,
          reason: parsed.data.reason || 'Entitlement disabled by Super Admin',
          includeFreePeers: true,
        });
        revokedPeers = rev.revokedCount;
      } else {
        ent = await reconcileUserEntitlement(db, userId);
      }

      await writeSubscriptionAudit(db, {
        actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
        targetUserId: userId,
        action: `ENTITLEMENT_${parsed.data.action.toUpperCase()}`,
        entityType: 'vpn_entitlements',
        entityId: ent.id,
        afterState: { status: ent.status, sourceType: ent.sourceType, revokedPeers },
        reason: parsed.data.reason ?? null,
      });

      res.json({ entitlement: ent, revokedPeers });
    },
  );

  router.post(
    '/admin/entitlements/sweep',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const summary = await sweepExpiredEntitlements(db);
      await db.insert(adminAuditLogs).values({
        actorUserId: req.auth!.sub,
        actorEmail: req.auth!.email,
        action: 'ENTITLEMENTS_SWEEP_RUN',
        targetType: 'vpn_entitlements',
        targetId: 'global',
        detail: summary,
      });
      res.json(summary);
    },
  );

  // H. Reports & Analytics
  router.get('/admin/billing/reports', requireAuth, requireAdmin, async (_req, res) => {
    const db = getDb();
    await sweepExpiredEntitlements(db);
    const reports = await getAdminBillingReports(db);
    res.json(reports);
  });

  router.get('/admin/billing/audit-logs', requireAuth, requireAdmin, async (_req, res) => {
    const db = getDb();
    const logs = await db
      .select()
      .from(subscriptionAuditLogs)
      .orderBy(desc(subscriptionAuditLogs.createdAt))
      .limit(150);
    res.json({ auditLogs: logs });
  });

}
