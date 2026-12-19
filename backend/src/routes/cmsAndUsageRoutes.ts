import express, { type Request, type Response } from 'express';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { type AppDatabase, getDb } from '../config/database.js';
import {
  adminAuditLogs,
  appSettings,
  blogArticles,
  carrierSettings,
  contactMessages,
  dataAddonPackages,
  dataPolicies,
  dataUsageDaily,
  dataUsageMonthly,
  dataUsageRecords,
  fxExchangeRates,
  paymentMethods,
  siteConfigs,
  subscriptionPlans,
  subscriptionTiers,
  supportTickets,
  userProfiles,
  users,
  vpnEntitlements,
  vpnServerLocations,
  vpnServers,
  vpnSettings,
  wireguardPeers,
} from '../database/schema/index.js';
import { seedBaselineReferenceData } from '../database/seed.js';
import {
  type AuthenticatedRequest,
  requireAdmin,
  requireAuth,
  requireNeon,
  requireSuperAdmin,
} from '../auth/authService.js';
import {
  convertXafToCurrency,
  reconcileUserEntitlement,
  resolvePlanEffectivePriceXaf,
  sendSubscriptionNotification,
  sweepExpiredEntitlements,
  writeSubscriptionAudit,
} from '../services/subscriptionService.js';
import {
  computeUsageSummary,
  grantUserExtraData,
  recordIdempotentWireGuardTraffic,
  resetUserUsagePeriod,
} from '../services/usageService.js';

const STATIC_PUBLIC_PATHS = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/features', changefreq: 'weekly', priority: '0.8' },
  { path: '/servers', changefreq: 'daily', priority: '0.8' },
  { path: '/pricing', changefreq: 'weekly', priority: '0.9' },
  { path: '/how-it-works', changefreq: 'monthly', priority: '0.8' },
  { path: '/android-app', changefreq: 'monthly', priority: '0.8' },
  { path: '/about', changefreq: 'monthly', priority: '0.7' },
  { path: '/faq', changefreq: 'weekly', priority: '0.8' },
  { path: '/blog', changefreq: 'daily', priority: '0.9' },
  { path: '/contact', changefreq: 'monthly', priority: '0.7' },
  { path: '/privacy', changefreq: 'yearly', priority: '0.5' },
  { path: '/terms', changefreq: 'yearly', priority: '0.5' },
  { path: '/refund', changefreq: 'yearly', priority: '0.5' },
];

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function buildDynamicSitemapXml(db: AppDatabase): Promise<string> {
  const [siteRow] = await db.select().from(siteConfigs).where(eq(siteConfigs.id, 'default')).limit(1);
  if (siteRow && siteRow.sitemapEnabled === false) {
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\n';
  }
  const baseUrl = (siteRow?.seoCanonicalBaseUrl || 'https://quickconnectcm.online').replace(/\/+$/, '');
  const articles = await db
    .select({
      slug: blogArticles.slug,
      updatedAt: blogArticles.updatedAt,
    })
    .from(blogArticles)
    .where(eq(blogArticles.published, true))
    .orderBy(desc(blogArticles.publishedAt));

  const today = new Date().toISOString().slice(0, 10);
  const urlEntries = STATIC_PUBLIC_PATHS.map(
    (entry) =>
      `  <url>\n    <loc>${escapeXml(`${baseUrl}${entry.path}`)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${entry.changefreq}</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`,
  );

  for (const article of articles) {
    const modDate = (article.updatedAt || new Date()).toISOString().slice(0, 10);
    urlEntries.push(
      `  <url>\n    <loc>${escapeXml(`${baseUrl}/blog/${article.slug}`)}</loc>\n    <lastmod>${modDate}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.8</priority>\n  </url>`,
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries.join('\n')}\n</urlset>\n`;
}

export async function buildDynamicRobotsTxt(db: AppDatabase): Promise<string> {
  const [siteRow] = await db.select().from(siteConfigs).where(eq(siteConfigs.id, 'default')).limit(1);
  if (siteRow?.robotsTxtContent?.trim()) {
    const content = siteRow.robotsTxtContent.trim();
    if (/Mediapartners-Google/i.test(content)) {
      return `${content}\n`;
    }
    return `${content}\n\nUser-agent: Mediapartners-Google\nAllow: /\n`;
  }
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/v1/admin/',
    '',
    'User-agent: Mediapartners-Google',
    'Allow: /',
    '',
    'Sitemap: https://quickconnectcm.online/sitemap.xml',
    '',
  ].join('\n');
}

const blogArticleSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{2,80}$/).optional(),
  slug: z.string().regex(/^[a-z0-9-]{3,120}$/),
  title: z.string().min(5).max(160),
  excerpt: z.string().min(10).max(500),
  contentMarkdown: z.string().min(40).max(40000),
  category: z.string().min(2).max(60).default('VPN Security'),
  authorName: z.string().min(2).max(100).default('QC VPN Engineering Team'),
  coverImageUrl: z.string().min(1).max(300).default('/src/assets/images/article_wireguard_crypto_1797512085510.jpg'),
  imageAltText: z.string().min(4).max(200).default('QC VPN WireGuard security illustration'),
  metaTitle: z.string().min(5).max(160),
  metaDescription: z.string().min(10).max(320),
  canonicalPath: z.string().min(1).max(200).optional(),
  internalLinksJson: z
    .array(z.object({ label: z.string().min(2).max(120), slug: z.string().min(2).max(120) }))
    .default([]),
  readingMinutes: z.number().int().min(1).max(60).default(5),
  published: z.boolean().default(true),
  featured: z.boolean().default(false),
});

const addonPayloadSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{2,64}$/).optional(),
  code: z.string().regex(/^[a-z0-9_-]{2,48}$/),
  name: z.string().min(2).max(80),
  description: z.string().max(400).default(''),
  extraDataGb: z.number().int().min(1).max(10000),
  priceXaf: z.number().int().min(0).max(50000000),
  validityDays: z.number().int().min(1).max(3650).default(30),
  active: z.boolean().default(true),
  displayOrder: z.number().int().min(0).max(1000).default(10),
});

export function attachCmsAndUsageRoutes(router: express.Router): void {
  // --- Public Website Catalog, CMS, Blog, SEO & Contact ---
  router.get('/public/site', async (_req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();

    let [siteRow] = await db.select().from(siteConfigs).where(eq(siteConfigs.id, 'default')).limit(1);
    if (!siteRow) {
      await seedBaselineReferenceData();
      [siteRow] = await db.select().from(siteConfigs).where(eq(siteConfigs.id, 'default')).limit(1);
    }

    const [plans, tiers, addons, fxRates, policyCfg, appCfg, vpnCfg, onlineServers, targetLocations, carriers, publishedArticles] =
      await Promise.all([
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
        db.select().from(dataAddonPackages).where(eq(dataAddonPackages.active, true)).orderBy(dataAddonPackages.displayOrder),
        db.select().from(fxExchangeRates),
        db.select().from(dataPolicies).where(eq(dataPolicies.id, 'default')).limit(1),
        db.select().from(appSettings).where(eq(appSettings.id, 'default')).limit(1),
        db.select().from(vpnSettings).where(eq(vpnSettings.id, 'default')).limit(1),
        db
          .select({
            id: vpnServers.id,
            name: vpnServers.name,
            tier: vpnServers.tier,
            endpointHost: vpnServers.endpointHost,
            udpPort: vpnServers.udpPort,
            bandwidthPolicyMbps: vpnServers.bandwidthPolicyMbps,
            status: vpnServers.status,
            country: vpnServerLocations.country,
            countryCode: vpnServerLocations.countryCode,
            city: vpnServerLocations.city,
          })
          .from(vpnServers)
          .innerJoin(vpnServerLocations, eq(vpnServerLocations.id, vpnServers.locationId))
          .where(eq(vpnServers.status, 'online'))
          .orderBy(vpnServers.priority),
        db.select().from(vpnServerLocations),
        db.select().from(carrierSettings).where(eq(carrierSettings.enabled, true)),
        db
          .select({
            id: blogArticles.id,
            slug: blogArticles.slug,
            title: blogArticles.title,
            excerpt: blogArticles.excerpt,
            category: blogArticles.category,
            authorName: blogArticles.authorName,
            coverImageUrl: blogArticles.coverImageUrl,
            imageAltText: blogArticles.imageAltText,
            readingMinutes: blogArticles.readingMinutes,
            featured: blogArticles.featured,
            publishedAt: blogArticles.publishedAt,
          })
          .from(blogArticles)
          .where(eq(blogArticles.published, true))
          .orderBy(desc(blogArticles.featured), desc(blogArticles.publishedAt)),
      ]);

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
      siteConfig: siteRow ?? null,
      plans: enrichedPlans,
      tiers,
      addons,
      fxRates,
      dataPolicy: policyCfg[0] ?? null,
      trialPolicy: {
        trialsEnabled: appCfg[0]?.trialsEnabled ?? true,
        trialDurationDays: appCfg[0]?.trialDurationDays ?? 7,
        trialDataQuotaGb: appCfg[0]?.trialDataQuotaGb ?? 25,
        trialMaxDevices: appCfg[0]?.trialMaxDevices ?? 2,
      },
      vpnDefaults: vpnCfg[0]
        ? {
            defaultMtu: vpnCfg[0].defaultMtu,
            keepaliveSeconds: vpnCfg[0].keepaliveSeconds,
            allowAltUdp443: vpnCfg[0].allowAltUdp443,
            endpointSelectionPolicy: vpnCfg[0].endpointSelectionPolicy,
            autoFailoverEnabled: vpnCfg[0].autoFailoverEnabled,
            dataSaverDefaultEnabled: vpnCfg[0].dataSaverDefaultEnabled,
            saverKeepaliveSeconds: vpnCfg[0].saverKeepaliveSeconds,
            saverMtu: vpnCfg[0].saverMtu,
          }
        : null,
      onlineServers,
      plannedLocations: targetLocations,
      carriers,
      articles: publishedArticles,
    });
  });

  router.get('/public/articles', async (req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const rows = await db
      .select()
      .from(blogArticles)
      .where(
        category
          ? and(eq(blogArticles.published, true), eq(blogArticles.category, category))
          : eq(blogArticles.published, true),
      )
      .orderBy(desc(blogArticles.featured), desc(blogArticles.publishedAt));
    res.json({ articles: rows });
  });

  router.get('/public/articles/:slug', async (req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const [article] = await db
      .select()
      .from(blogArticles)
      .where(and(eq(blogArticles.slug, slug), eq(blogArticles.published, true)))
      .limit(1);
    if (!article) {
      res.status(404).json({ error: 'Article not found' });
      return;
    }
    res.json({ article });
  });

  router.post('/public/contact', async (req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const parsed = z
      .object({
        name: z.string().min(2).max(120),
        email: z.string().email().max(160),
        carrier: z.string().max(80).optional(),
        subject: z.string().min(3).max(200),
        message: z.string().min(10).max(5000),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid name, email, subject, and 10+ character message.' });
      return;
    }
    const db = getDb();
    const [saved] = await db
      .insert(contactMessages)
      .values({
        name: parsed.data.name.trim(),
        email: parsed.data.email.trim().toLowerCase(),
        carrier: parsed.data.carrier?.trim() || '',
        subject: parsed.data.subject.trim(),
        message: parsed.data.message.trim(),
        status: 'new',
      })
      .returning();
    res.status(201).json({
      ok: true,
      id: saved.id,
      message: 'Your inquiry has been stored in Neon and queued for the QC VPN support team.',
    });
  });

  // --- Authenticated Subscriber Usage Metering & Extra Data Add-ons ---
  router.get('/usage/summary', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const userId = req.auth!.sub;
    const entitlement = await reconcileUserEntitlement(db, userId);
    const summary = computeUsageSummary(entitlement);

    const [dailyUsage, monthlyUsage, recentRecords, policyCfg, addons] = await Promise.all([
      db
        .select()
        .from(dataUsageDaily)
        .where(eq(dataUsageDaily.userId, userId))
        .orderBy(desc(dataUsageDaily.usageDate))
        .limit(30),
      db
        .select()
        .from(dataUsageMonthly)
        .where(eq(dataUsageMonthly.userId, userId))
        .orderBy(desc(dataUsageMonthly.yearMonth))
        .limit(12),
      db
        .select()
        .from(dataUsageRecords)
        .where(eq(dataUsageRecords.userId, userId))
        .orderBy(desc(dataUsageRecords.recordedAt))
        .limit(25),
      db.select().from(dataPolicies).where(eq(dataPolicies.id, 'default')).limit(1),
      db.select().from(dataAddonPackages).where(eq(dataAddonPackages.active, true)).orderBy(dataAddonPackages.displayOrder),
    ]);

    res.json({
      summary,
      entitlement,
      dailyUsage,
      monthlyUsage,
      recentRecords,
      dataPolicy: policyCfg[0] ?? null,
      addons,
    });
  });

  router.post('/usage/report', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const parsed = z
      .object({
        peerId: z.string().uuid(),
        rawRxBytes: z.number().int().min(0).optional(),
        rawTxBytes: z.number().int().min(0).optional(),
        explicitDeltaRxBytes: z.number().int().min(0).optional(),
        explicitDeltaTxBytes: z.number().int().min(0).optional(),
        idempotencyKey: z.string().min(6).max(128).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid usage report payload', details: parsed.error.flatten() });
      return;
    }

    const db = getDb();
    await sweepExpiredEntitlements(db);
    const currentEnt = await reconcileUserEntitlement(db, req.auth!.sub);
    if (currentEnt.status !== 'enabled' || (currentEnt.expiresAt && currentEnt.expiresAt.getTime() <= Date.now())) {
      res.status(403).json({
        error: 'Your QC VPN subscription has expired. All VPN activity has stopped until you renew or upgrade.',
        code: 'SUBSCRIPTION_EXPIRED',
      });
      return;
    }

    const [peer] = await db
      .select()
      .from(wireguardPeers)
      .where(and(eq(wireguardPeers.id, parsed.data.peerId), eq(wireguardPeers.userId, req.auth!.sub)))
      .limit(1);
    if (!peer) {
      res.status(404).json({ error: 'Peer not found for this account' });
      return;
    }

    const result = await recordIdempotentWireGuardTraffic(db, {
      serverId: peer.serverId,
      peerId: peer.id,
      rawRxBytes: parsed.data.rawRxBytes,
      rawTxBytes: parsed.data.rawTxBytes,
      explicitDeltaRxBytes: parsed.data.explicitDeltaRxBytes,
      explicitDeltaTxBytes: parsed.data.explicitDeltaTxBytes,
      syncSource: 'android_telemetry',
      idempotencyKey: parsed.data.idempotencyKey,
    });

    const updatedEnt = await reconcileUserEntitlement(db, req.auth!.sub);
    res.json({
      ...result,
      summary: computeUsageSummary(updatedEnt),
    });
  });

  router.get('/billing/addons', async (_req: Request, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const addons = await db
      .select()
      .from(dataAddonPackages)
      .where(eq(dataAddonPackages.active, true))
      .orderBy(dataAddonPackages.displayOrder);
    res.json({ addons });
  });

  router.post('/billing/addons/:id/request', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const addonId = String(req.params.id || '');
    const [addon] = await db
      .select()
      .from(dataAddonPackages)
      .where(and(eq(dataAddonPackages.id, addonId), eq(dataAddonPackages.active, true)))
      .limit(1);
    if (!addon) {
      res.status(404).json({ error: 'Data add-on package not found' });
      return;
    }
    const txRef = typeof req.body?.transactionReference === 'string' ? req.body.transactionReference.trim() : '';
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    if (!txRef || txRef.length < 3) {
      res.status(400).json({ error: 'Valid mobile money or transfer transactionReference is required for admin approval.' });
      return;
    }

    await db.transaction(async (tx) => {
      await tx.insert(supportTickets).values({
        userId: req.auth!.sub,
        carrier: 'BILLING_ADDON',
        networkType: 'WEB',
        dnsLeakDetected: false,
        ipv6LeakDetected: false,
        handshakeOk: true,
        latencyMs: 0,
        subject: `Extra Data Top-Up Request: ${addon.name} (+${addon.extraDataGb} GB) | Ref: ${txRef}`.slice(0, 240),
        status: 'open',
      });
      await sendSubscriptionNotification(tx, {
        userId: req.auth!.sub,
        eventType: 'addon_requested',
        title: `Add-On Request Submitted: ${addon.name}`,
        body: `Your top-up request (+${addon.extraDataGb} GB, Ref ${txRef}) has been queued for Super Admin verification.${notes ? ` Note: ${notes}` : ''}`,
        metadata: { addonId: addon.id, extraDataGb: addon.extraDataGb, transactionReference: txRef },
      });
    });

    res.status(201).json({
      ok: true,
      message: `Top-up request for ${addon.name} queued. Super Admin approval is required before extra data is credited.`,
    });
  });

  // --- Super Admin Website CMS, SEO, Blog, Contact Messages & 500 GB Data Governance ---
  router.get('/admin/cms', requireAuth, requireSuperAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const [siteRow] = await db.select().from(siteConfigs).where(eq(siteConfigs.id, 'default')).limit(1);
    const [articles, messages, addons] = await Promise.all([
      db.select().from(blogArticles).orderBy(desc(blogArticles.publishedAt)),
      db.select().from(contactMessages).orderBy(desc(contactMessages.createdAt)).limit(100),
      db.select().from(dataAddonPackages).orderBy(dataAddonPackages.displayOrder),
    ]);
    res.json({
      siteConfig: siteRow ?? null,
      articles,
      contactMessages: messages,
      addons,
    });
  });

  router.put('/admin/cms', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const body = req.body ?? {};
    const db = getDb();
    const allowedFields: Array<keyof typeof siteConfigs.$inferInsert> = [
      'siteName',
      'tagline',
      'logoUrl',
      'announcementEnabled',
      'announcementText',
      'announcementLink',
      'heroHeadline',
      'heroSubheadline',
      'heroPrimaryCta',
      'heroSecondaryCta',
      'heroTertiaryCta',
      'heroImageUrl',
      'heroVideoUrl',
      'package500Title',
      'package500Subtitle',
      'package500Description',
      'package500FairUseSummary',
      'package500CarrierDisclaimer',
      'aboutTitle',
      'aboutBody',
      'featuresJson',
      'howItWorksJson',
      'securityHighlightsJson',
      'faqsJson',
      'navigationItemsJson',
      'contactEmail',
      'supportPhone',
      'supportWhatsapp',
      'supportHours',
      'contactLocation',
      'momoMtnNumber',
      'momoMtnAccountName',
      'momoOrangeNumber',
      'momoOrangeAccountName',
      'momoContactInstructions',
      'socialLinksJson',
      'footerSummary',
      'androidAppVersion',
      'androidApkDownloadUrl',
      'androidPlayStoreUrl',
      'androidUpdateNotes',
      'androidMinSdk',
      'androidPrivacyDisclosures',
      'androidDataSafetyJson',
      'privacyPolicyBody',
      'termsBody',
      'refundPolicyBody',
      'subscriptionPolicyBody',
      'acceptableUsePolicyBody',
      'cookiePolicyBody',
      'cookieConsentEnabled',
      'cookieBannerText',
      'adsenseDisclosureText',
      'freeUnlimitedVpnEnabled',
      'adsenseEnabled',
      'adsenseClientId',
      'adsenseSlotHeader',
      'adsenseSlotArticle',
      'adsenseSlotFooter',
      'dataRetentionDays',
      'seoDefaultTitle',
      'seoDefaultDescription',
      'seoCanonicalBaseUrl',
      'seoOgImageUrl',
      'robotsTxtContent',
      'sitemapEnabled',
      'structuredDataOrgName',
      'pageSeoJson',
    ];

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    for (const key of allowedFields) {
      if (body[key] !== undefined) {
        patch[key] = body[key];
      }
    }

    if (typeof patch.adsenseClientId === 'string') {
      const normalizedClientId = patch.adsenseClientId.trim();
      if (normalizedClientId && !/^ca-pub-\d{10,20}$/.test(normalizedClientId)) {
        res.status(400).json({
          error: 'AdSense Publisher ID must match ca-pub- followed by 10 to 20 digits (e.g. ca-pub-1234567890123456).',
        });
        return;
      }
      patch.adsenseClientId = normalizedClientId;
    }

    for (const slotKey of ['adsenseSlotHeader', 'adsenseSlotArticle', 'adsenseSlotFooter'] as const) {
      if (typeof patch[slotKey] === 'string') {
        const normalizedSlot = (patch[slotKey] as string).trim();
        if (normalizedSlot && !/^\d{6,20}$/.test(normalizedSlot)) {
          res.status(400).json({
            error: `${slotKey} must be a numeric AdSense ad unit slot ID (6 to 20 digits) or blank.`,
          });
          return;
        }
        patch[slotKey] = normalizedSlot;
      }
    }

    if (patch.adsenseEnabled === true) {
      const [existingSite] = await db
        .select({ adsenseClientId: siteConfigs.adsenseClientId })
        .from(siteConfigs)
        .where(eq(siteConfigs.id, 'default'))
        .limit(1);
      const effectiveClientId =
        typeof patch.adsenseClientId === 'string'
          ? patch.adsenseClientId
          : existingSite?.adsenseClientId || '';
      if (!/^ca-pub-\d{10,20}$/.test(effectiveClientId)) {
        res.status(400).json({
          error: 'Enter your valid Google AdSense Publisher ID (ca-pub-...) before enabling AdSense.',
        });
        return;
      }
    }

    if (typeof patch.contactEmail === 'string') {
      const normalizedEmail = patch.contactEmail.trim();
      if (normalizedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        res.status(400).json({ error: 'Support email must be a valid email address or left blank.' });
        return;
      }
      patch.contactEmail = normalizedEmail;
    }

    for (const textKey of [
      'supportPhone',
      'supportWhatsapp',
      'momoMtnNumber',
      'momoMtnAccountName',
      'momoOrangeNumber',
      'momoOrangeAccountName',
      'momoContactInstructions',
    ] as const) {
      if (typeof patch[textKey] === 'string') {
        patch[textKey] = (patch[textKey] as string).trim().slice(0, textKey === 'momoContactInstructions' ? 1000 : 120);
      }
    }

    const [updated] = await db
      .insert(siteConfigs)
      .values({ id: 'default', ...patch } as typeof siteConfigs.$inferInsert)
      .onConflictDoUpdate({
        target: siteConfigs.id,
        set: patch as Partial<typeof siteConfigs.$inferInsert>,
      })
      .returning();

    // Sync Mobile Money contact fields directly into manual billing payment_methods rows so Super Admin never enters them twice.
    if (
      patch.momoMtnNumber !== undefined ||
      patch.momoMtnAccountName !== undefined ||
      patch.momoContactInstructions !== undefined
    ) {
      await db
        .update(paymentMethods)
        .set({
          registeredNumber: updated.momoMtnNumber,
          accountHolderName: updated.momoMtnAccountName,
          instructions: updated.momoContactInstructions,
          updatedAt: new Date(),
        })
        .where(eq(paymentMethods.id, 'pm_mtn_momo_cm'));
    }
    if (
      patch.momoOrangeNumber !== undefined ||
      patch.momoOrangeAccountName !== undefined ||
      patch.momoContactInstructions !== undefined
    ) {
      await db
        .update(paymentMethods)
        .set({
          registeredNumber: updated.momoOrangeNumber,
          accountHolderName: updated.momoOrangeAccountName,
          instructions: updated.momoContactInstructions,
          updatedAt: new Date(),
        })
        .where(eq(paymentMethods.id, 'pm_orange_money_cm'));
    }

    await db.insert(adminAuditLogs).values({
      actorUserId: req.auth!.sub,
      actorEmail: req.auth!.email,
      action: 'SITE_CMS_SEO_UPDATED',
      targetType: 'site_configs',
      targetId: 'default',
      detail: { updatedKeys: Object.keys(patch).filter((k) => k !== 'updatedAt') },
    });

    res.json({ ok: true, siteConfig: updated });
  });

  router.post('/admin/articles', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const parsed = blogArticleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid article payload', details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const db = getDb();
    const id = d.id || `art_${d.slug.replace(/[^a-z0-9-]/g, '').slice(0, 48)}`;
    const [created] = await db
      .insert(blogArticles)
      .values({
        id,
        slug: d.slug,
        title: d.title,
        excerpt: d.excerpt,
        contentMarkdown: d.contentMarkdown,
        category: d.category,
        authorName: d.authorName,
        coverImageUrl: d.coverImageUrl,
        imageAltText: d.imageAltText,
        metaTitle: d.metaTitle,
        metaDescription: d.metaDescription,
        canonicalPath: d.canonicalPath || `/blog/${d.slug}`,
        internalLinksJson: d.internalLinksJson,
        readingMinutes: d.readingMinutes,
        published: d.published,
        featured: d.featured,
      })
      .returning();

    await db.insert(adminAuditLogs).values({
      actorUserId: req.auth!.sub,
      actorEmail: req.auth!.email,
      action: 'BLOG_ARTICLE_CREATED',
      targetType: 'blog_articles',
      targetId: created.id,
      detail: { slug: created.slug, published: created.published },
    });
    res.status(201).json({ article: created });
  });

  router.put('/admin/articles/:id', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const parsed = blogArticleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid article payload', details: parsed.error.flatten() });
      return;
    }
    const db = getDb();
    const id = String(req.params.id);
    const d = parsed.data;
    const [updated] = await db
      .update(blogArticles)
      .set({
        slug: d.slug,
        title: d.title,
        excerpt: d.excerpt,
        contentMarkdown: d.contentMarkdown,
        category: d.category,
        authorName: d.authorName,
        coverImageUrl: d.coverImageUrl,
        imageAltText: d.imageAltText,
        metaTitle: d.metaTitle,
        metaDescription: d.metaDescription,
        canonicalPath: d.canonicalPath || `/blog/${d.slug}`,
        internalLinksJson: d.internalLinksJson,
        readingMinutes: d.readingMinutes,
        published: d.published,
        featured: d.featured,
        updatedAt: new Date(),
      })
      .where(eq(blogArticles.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Article not found' });
      return;
    }
    await db.insert(adminAuditLogs).values({
      actorUserId: req.auth!.sub,
      actorEmail: req.auth!.email,
      action: 'BLOG_ARTICLE_UPDATED',
      targetType: 'blog_articles',
      targetId: id,
      detail: { slug: updated.slug, published: updated.published },
    });
    res.json({ article: updated });
  });

  router.delete('/admin/articles/:id', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    if (!requireNeon(res)) return;
    const db = getDb();
    const id = String(req.params.id);
    await db.delete(blogArticles).where(eq(blogArticles.id, id));
    await db.insert(adminAuditLogs).values({
      actorUserId: req.auth!.sub,
      actorEmail: req.auth!.email,
      action: 'BLOG_ARTICLE_DELETED',
      targetType: 'blog_articles',
      targetId: id,
      detail: {},
    });
    res.json({ ok: true });
  });

  router.patch('/admin/contact-messages/:id', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = z
      .object({
        status: z.enum(['new', 'in_progress', 'resolved', 'archived']),
        adminNotes: z.string().max(2000).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid contact message update' });
      return;
    }
    const db = getDb();
    const id = String(req.params.id);
    const [updated] = await db
      .update(contactMessages)
      .set({
        status: parsed.data.status,
        adminNotes: parsed.data.adminNotes ?? null,
        updatedAt: new Date(),
      })
      .where(eq(contactMessages.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Contact message not found' });
      return;
    }
    res.json({ contactMessage: updated });
  });

  // --- Super Admin 500 GB Data Allowances, Traffic Inspection & Add-On CRUD ---
  router.get('/admin/usage/overview', requireAuth, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const [entRows, policyCfg, addons, recentRecords, totalTrafficAgg] = await Promise.all([
      db
        .select({
          entitlement: vpnEntitlements,
          email: users.email,
          accountStatus: users.accountStatus,
          displayName: userProfiles.displayName,
        })
        .from(vpnEntitlements)
        .innerJoin(users, eq(users.id, vpnEntitlements.userId))
        .leftJoin(userProfiles, eq(userProfiles.userId, vpnEntitlements.userId))
        .orderBy(desc(vpnEntitlements.usedBytesTotal))
        .limit(200),
      db.select().from(dataPolicies).where(eq(dataPolicies.id, 'default')).limit(1),
      db.select().from(dataAddonPackages).orderBy(dataAddonPackages.displayOrder),
      db.select().from(dataUsageRecords).orderBy(desc(dataUsageRecords.recordedAt)).limit(50),
      db.execute(sql`SELECT COALESCE(SUM(bytes_rx + bytes_tx), 0)::bigint AS total_bytes FROM data_usage_records`),
    ]);

    res.json({
      userUsages: entRows.map((row) => ({
        userId: row.entitlement.userId,
        email: row.email,
        displayName: row.displayName || row.email.split('@')[0],
        accountStatus: row.accountStatus,
        entitlement: row.entitlement,
        summary: computeUsageSummary(row.entitlement),
      })),
      dataPolicy: policyCfg[0] ?? null,
      addons,
      recentRecords,
      totalMeteredBytes: Number((totalTrafficAgg.rows[0] as { total_bytes?: string } | undefined)?.total_bytes || 0),
    });
  });

  router.post(
    '/admin/usage/:userId/grant-addon',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = z
        .object({
          extraGb: z.number().int().min(1).max(10000),
          reason: z.string().min(3).max(400),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid extraGb (1..10000) and reason required' });
        return;
      }
      const db = getDb();
      const result = await grantUserExtraData(db, {
        userId: String(req.params.userId),
        extraGb: parsed.data.extraGb,
        reason: parsed.data.reason,
        actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
      });
      res.json({ ok: true, entitlement: result.entitlement, summary: computeUsageSummary(result.entitlement) });
    },
  );

  router.post(
    '/admin/usage/:userId/reset',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = z
        .object({
          applyRollover: z.boolean().default(false),
          reason: z.string().min(3).max(400).default('Manual Super Admin billing cycle reset'),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid reset payload' });
        return;
      }
      const db = getDb();
      const result = await resetUserUsagePeriod(db, {
        userId: String(req.params.userId),
        applyRollover: parsed.data.applyRollover,
        reason: parsed.data.reason,
        actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
      });
      res.json({ ok: true, entitlement: result.entitlement, summary: computeUsageSummary(result.entitlement) });
    },
  );

  router.put(
    '/admin/usage/:userId/policy',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = z
        .object({
          quotaEnforcementMode: z.enum(['hard_cap', 'throttle', 'notify_only']),
          throttleLimitMbps: z.number().int().min(0).max(10000),
          dataQuotaGb: z.number().int().min(0).max(100000).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid user quota policy payload' });
        return;
      }
      const db = getDb();
      const userId = String(req.params.userId);
      const ent = await reconcileUserEntitlement(db, userId);
      const [updated] = await db
        .update(vpnEntitlements)
        .set({
          quotaEnforcementMode: parsed.data.quotaEnforcementMode,
          throttleLimitMbps: parsed.data.throttleLimitMbps,
          dataQuotaGb: parsed.data.dataQuotaGb ?? ent.dataQuotaGb,
          updatedAt: new Date(),
        })
        .where(eq(vpnEntitlements.id, ent.id))
        .returning();

      await writeSubscriptionAudit(db, {
        actor: { userId: req.auth!.sub, email: req.auth!.email, role: req.auth!.role },
        targetUserId: userId,
        action: 'USER_QUOTA_POLICY_UPDATED',
        entityType: 'vpn_entitlements',
        entityId: ent.id,
        afterState: parsed.data,
      });

      res.json({ ok: true, entitlement: updated, summary: computeUsageSummary(updated) });
    },
  );

  router.get('/admin/addons', requireAuth, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const addons = await db.select().from(dataAddonPackages).orderBy(dataAddonPackages.displayOrder);
    res.json({ addons });
  });

  router.post('/admin/addons', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = addonPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid add-on payload', details: parsed.error.flatten() });
      return;
    }
    const db = getDb();
    const d = parsed.data;
    const id = d.id || `addon_${d.code}`;
    const [created] = await db
      .insert(dataAddonPackages)
      .values({
        id,
        code: d.code,
        name: d.name,
        description: d.description,
        extraDataGb: d.extraDataGb,
        priceXaf: d.priceXaf,
        validityDays: d.validityDays,
        active: d.active,
        displayOrder: d.displayOrder,
      })
      .returning();
    res.status(201).json({ addon: created });
  });

  router.put('/admin/addons/:id', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = addonPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid add-on payload', details: parsed.error.flatten() });
      return;
    }
    const db = getDb();
    const id = String(req.params.id);
    const d = parsed.data;
    const [updated] = await db
      .update(dataAddonPackages)
      .set({
        code: d.code,
        name: d.name,
        description: d.description,
        extraDataGb: d.extraDataGb,
        priceXaf: d.priceXaf,
        validityDays: d.validityDays,
        active: d.active,
        displayOrder: d.displayOrder,
      })
      .where(eq(dataAddonPackages.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Add-on package not found' });
      return;
    }
    res.json({ addon: updated });
  });

  router.delete('/admin/addons/:id', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const id = String(req.params.id);
    await db.delete(dataAddonPackages).where(eq(dataAddonPackages.id, id));
    res.json({ ok: true });
  });
}
