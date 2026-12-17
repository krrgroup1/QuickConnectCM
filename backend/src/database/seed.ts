import { isNull, sql } from 'drizzle-orm';
import { getDb, isNeonConfigured } from '../config/database.js';
import {
  adminPermissions,
  adminRoles,
  appSettings,
  blogArticles,
  carrierSettings,
  dataAddonPackages,
  dataPolicies,
  dnsSettings,
  fxExchangeRates,
  notificationConfigs,
  paymentMethods,
  paymentProviders,
  siteConfigs,
  subscriptionPlans,
  subscriptionTiers,
  vpnServerLocations,
  vpnServerRegions,
  vpnSettings,
} from './schema/index.js';
import {
  DEFAULT_ANDROID_DATA_SAFETY,
  DEFAULT_BLOG_ARTICLES,
  DEFAULT_FAQS,
  DEFAULT_FEATURES,
  DEFAULT_HOW_IT_WORKS,
  DEFAULT_NAVIGATION_ITEMS,
  DEFAULT_PAGE_SEO,
  DEFAULT_POLICIES,
  DEFAULT_SECURITY_HIGHLIGHTS,
} from './cmsSeedDefaults.js';

export async function seedBaselineReferenceData(): Promise<void> {
  if (!isNeonConfigured()) {
    throw new Error('DATABASE_URL must be configured before seeding Neon.');
  }
  const db = getDb();

  // 1. Regions
  const regions = [
    { id: 'africa', name: 'Africa', displayOrder: 1, enabled: true },
    { id: 'north_america', name: 'North America', displayOrder: 2, enabled: true },
    { id: 'asia', name: 'Asia', displayOrder: 3, enabled: true },
    { id: 'middle_east', name: 'Middle East', displayOrder: 4, enabled: true },
    { id: 'europe', name: 'Europe', displayOrder: 5, enabled: true },
    { id: 'south_america', name: 'South America', displayOrder: 6, enabled: true },
    { id: 'oceania', name: 'Oceania', displayOrder: 7, enabled: true },
  ];
  await db.insert(vpnServerRegions).values(regions).onConflictDoNothing();

  // 2. Planned Target Locations (deployment targets, NOT pre-existing operational servers)
  const locations = [
    { id: 'cm-dla', regionId: 'africa', country: 'Cameroon', countryCode: 'CM', city: 'Douala', isPlannedTarget: true },
    { id: 'ke-nbo', regionId: 'africa', country: 'Kenya', countryCode: 'KE', city: 'Nairobi', isPlannedTarget: true },
    { id: 'us-lax', regionId: 'north_america', country: 'United States', countryCode: 'US', city: 'Los Angeles', isPlannedTarget: true },
    { id: 'us-mia', regionId: 'north_america', country: 'United States', countryCode: 'US', city: 'Miami', isPlannedTarget: true },
    { id: 'us-iow', regionId: 'north_america', country: 'United States', countryCode: 'US', city: 'Iowa', isPlannedTarget: true },
    { id: 'mx-mex', regionId: 'north_america', country: 'Mexico', countryCode: 'MX', city: 'Mexico City', isPlannedTarget: true },
    { id: 'sg-sin', regionId: 'asia', country: 'Singapore', countryCode: 'SG', city: 'Singapore', isPlannedTarget: true },
    { id: 'jp-tyo', regionId: 'asia', country: 'Japan', countryCode: 'JP', city: 'Tokyo', isPlannedTarget: true },
    { id: 'in-bom', regionId: 'asia', country: 'India', countryCode: 'IN', city: 'Mumbai', isPlannedTarget: true },
    { id: 'id-cgk', regionId: 'asia', country: 'Indonesia', countryCode: 'ID', city: 'Jakarta', isPlannedTarget: true },
    { id: 'il-tlv', regionId: 'middle_east', country: 'Israel', countryCode: 'IL', city: 'Tel Aviv', isPlannedTarget: true },
    { id: 'it-mil', regionId: 'europe', country: 'Italy', countryCode: 'IT', city: 'Milan', isPlannedTarget: true },
    { id: 'de-fra', regionId: 'europe', country: 'Germany', countryCode: 'DE', city: 'Frankfurt', isPlannedTarget: true },
    { id: 'cl-scl', regionId: 'south_america', country: 'Chile', countryCode: 'CL', city: 'Santiago', isPlannedTarget: true },
    { id: 'co-bog', regionId: 'south_america', country: 'Colombia', countryCode: 'CO', city: 'Bogota', isPlannedTarget: true },
    { id: 'br-gru', regionId: 'south_america', country: 'Brazil', countryCode: 'BR', city: 'Sao Paulo', isPlannedTarget: true },
    { id: 'au-syd', regionId: 'oceania', country: 'Australia', countryCode: 'AU', city: 'Sydney', isPlannedTarget: true },
  ];
  await db.insert(vpnServerLocations).values(locations).onConflictDoNothing();

  // 3. Configurable VPN Service-Quality Tiers (Low -> Extra High defaults, fully Super Admin editable)
  const tiers = [
    {
      id: 'tier_basic',
      slug: 'basic',
      name: 'Basic',
      serviceStandard: 'Low',
      tierRank: 1,
      maxBandwidthMbps: 20,
      serverPriority: 20,
      connectionCapacity: 1,
      maxDevices: 1,
      allowedServerTiersCsv: 'free',
      allowedLocationIdsJson: [],
      allowedProtocolsCsv: 'wireguard',
      networkAllocation: 'shared',
      congestionPolicy: 'throttle_on_peak',
      featuresJson: ['Standard WireGuard routing', 'Free server nodes', 'Community support'],
      active: true,
      displayOrder: 1,
    },
    {
      id: 'tier_standard',
      slug: 'standard',
      name: 'Standard',
      serviceStandard: 'Medium',
      tierRank: 2,
      maxBandwidthMbps: 75,
      serverPriority: 40,
      connectionCapacity: 2,
      maxDevices: 2,
      allowedServerTiersCsv: 'free,premium',
      allowedLocationIdsJson: [],
      allowedProtocolsCsv: 'wireguard',
      networkAllocation: 'shared',
      congestionPolicy: 'standard_fair_queue',
      featuresJson: ['All server nodes', 'DNS & IPv6 leak shield', '2 simultaneous connections'],
      active: true,
      displayOrder: 2,
    },
    {
      id: 'tier_advanced',
      slug: 'advanced',
      name: 'Advanced',
      serviceStandard: 'High',
      tierRank: 3,
      maxBandwidthMbps: 200,
      serverPriority: 65,
      connectionCapacity: 3,
      maxDevices: 3,
      allowedServerTiersCsv: 'free,premium',
      allowedLocationIdsJson: [],
      allowedProtocolsCsv: 'wireguard',
      networkAllocation: 'prioritized',
      congestionPolicy: 'priority_bypass',
      featuresJson: ['Priority routing', 'Carrier handover guard', '3 simultaneous connections'],
      active: true,
      displayOrder: 3,
    },
    {
      id: 'tier_premium',
      slug: 'premium',
      name: 'Premium',
      serviceStandard: 'Very High',
      tierRank: 4,
      maxBandwidthMbps: 500,
      serverPriority: 85,
      connectionCapacity: 5,
      maxDevices: 5,
      allowedServerTiersCsv: 'free,premium',
      allowedLocationIdsJson: [],
      allowedProtocolsCsv: 'wireguard',
      networkAllocation: 'prioritized',
      congestionPolicy: 'priority_bypass',
      featuresJson: ['High-throughput nodes', 'Priority support', '5 simultaneous connections'],
      active: true,
      displayOrder: 4,
    },
    {
      id: 'tier_ultimate',
      slug: 'ultimate',
      name: 'Ultimate',
      serviceStandard: 'Extra High',
      tierRank: 5,
      maxBandwidthMbps: 0,
      serverPriority: 100,
      connectionCapacity: 10,
      maxDevices: 10,
      allowedServerTiersCsv: 'free,premium',
      allowedLocationIdsJson: [],
      allowedProtocolsCsv: 'wireguard',
      networkAllocation: 'dedicated_pool',
      congestionPolicy: 'zero_throttle',
      featuresJson: ['Uncapped line throughput', 'Dedicated priority pool', '24/7 concierge support', '10 simultaneous connections'],
      active: true,
      displayOrder: 5,
    },
  ];
  await db.insert(subscriptionTiers).values(tiers).onConflictDoNothing();

  // 4. Subscription Plans (XAF primary currency, linked to configurable tiers)
  const plans = [
    {
      id: 'plan_free',
      code: 'free',
      name: 'Free Web Tier',
      description: 'Essential encrypted browsing on free-tier Cameroon & global endpoints.',
      billingPeriod: 'monthly',
      tierId: 'tier_basic',
      priceXaf: 0,
      currency: 'XAF',
      durationDays: 0,
      dataQuotaGb: 5,
      maxDevices: 1,
      maxSimultaneousConnections: 1,
      bandwidthLimitMbps: 20,
      unlimitedBandwidth: false,
      unlimitedData: false,
      priorityRouting: false,
      priorityLevel: 20,
      allowedLocationIdsJson: [],
      allowedProtocolsCsv: 'wireguard',
      allowedServerTiersCsv: 'free',
      featuresJson: ['Free server locations', '1 connected device', 'Encrypted DNS'],
      supportLevel: 'community',
      visibility: 'public',
      trialEligible: false,
      autoExpire: false,
      archived: false,
      displayOrder: 1,
      active: true,
    },
    {
      id: 'plan_monthly',
      code: 'monthly',
      name: 'Advanced Monthly',
      description: 'High-speed WireGuard access optimized for MTN & Orange Cameroon handovers.',
      billingPeriod: 'monthly',
      tierId: 'tier_advanced',
      priceXaf: 2500,
      currency: 'XAF',
      durationDays: 30,
      dataQuotaGb: 150,
      maxDevices: 3,
      maxSimultaneousConnections: 3,
      bandwidthLimitMbps: 250,
      unlimitedBandwidth: false,
      unlimitedData: false,
      priorityRouting: true,
      priorityLevel: 65,
      allowedLocationIdsJson: [],
      allowedProtocolsCsv: 'wireguard',
      allowedServerTiersCsv: 'free,premium',
      featuresJson: ['All global nodes', '3 devices & connections', 'Priority carrier routing'],
      supportLevel: 'standard',
      visibility: 'public',
      trialEligible: true,
      autoExpire: true,
      archived: false,
      displayOrder: 2,
      active: true,
    },
    {
      id: 'plan_500gb_monthly',
      code: 'monthly_500gb',
      name: '500 GB Monthly Service Package',
      description:
        'Flagship 500 GB WireGuard server allowance with priority Cameroon carrier routing and 5 devices.',
      billingPeriod: 'monthly',
      tierId: 'tier_premium',
      priceXaf: 5000,
      currency: 'XAF',
      durationDays: 30,
      dataQuotaGb: 500,
      dailyQuotaGb: 50,
      rolloverEnabled: false,
      throttleOnQuotaMbps: 2,
      fairUseNote:
        '500 GB QuickConnect CM server allowance per 30 days. Requires active carrier/Wi-Fi connectivity; alerts sent at 75%, 90%, and 100%.',
      maxDevices: 5,
      maxSimultaneousConnections: 5,
      bandwidthLimitMbps: 500,
      unlimitedBandwidth: false,
      unlimitedData: false,
      priorityRouting: true,
      priorityLevel: 85,
      allowedLocationIdsJson: [],
      allowedProtocolsCsv: 'wireguard',
      allowedServerTiersCsv: 'free,premium',
      featuresJson: [
        '500 GB metered VPN service allowance',
        '5 devices & simultaneous connections',
        'Priority MTN & Orange handover routing',
        'Usage alerts at 75%, 90%, 100%',
      ],
      supportLevel: 'priority',
      visibility: 'public',
      trialEligible: true,
      autoExpire: true,
      archived: false,
      displayOrder: 2,
      active: true,
    },
    {
      id: 'plan_quarterly',
      code: 'quarterly',
      name: 'Premium Quarterly',
      description: 'Very High tier routing for multi-device streaming, calls, and low-latency gaming.',
      billingPeriod: 'quarterly',
      tierId: 'tier_premium',
      priceXaf: 6500,
      currency: 'XAF',
      durationDays: 90,
      dataQuotaGb: 500,
      maxDevices: 5,
      maxSimultaneousConnections: 5,
      bandwidthLimitMbps: 500,
      unlimitedBandwidth: false,
      unlimitedData: false,
      priorityRouting: true,
      priorityLevel: 85,
      allowedLocationIdsJson: [],
      allowedProtocolsCsv: 'wireguard',
      allowedServerTiersCsv: 'free,premium',
      featuresJson: ['All global nodes', '5 simultaneous connections', 'Priority support'],
      supportLevel: 'priority',
      visibility: 'public',
      trialEligible: true,
      autoExpire: true,
      archived: false,
      displayOrder: 4,
      active: true,
    },
    {
      id: 'plan_annual',
      code: 'annual',
      name: 'Ultimate Annual',
      description: 'Extra High tier uncapped performance across up to 10 simultaneous devices.',
      billingPeriod: 'annually',
      tierId: 'tier_ultimate',
      priceXaf: 22000,
      currency: 'XAF',
      durationDays: 365,
      dataQuotaGb: 2000,
      maxDevices: 10,
      maxSimultaneousConnections: 10,
      bandwidthLimitMbps: 0,
      unlimitedBandwidth: true,
      unlimitedData: true,
      priorityRouting: true,
      priorityLevel: 100,
      allowedLocationIdsJson: [],
      allowedProtocolsCsv: 'wireguard',
      allowedServerTiersCsv: 'free,premium',
      featuresJson: ['Uncapped bandwidth', 'Unlimited data quota', '10 devices', '24/7 concierge'],
      supportLevel: 'dedicated_24_7',
      visibility: 'public',
      trialEligible: true,
      autoExpire: true,
      archived: false,
      displayOrder: 5,
      active: true,
    },
    {
      id: 'plan_dev_starter',
      code: 'dev_starter',
      name: 'Developer API Starter',
      description: 'Real API keys (qc_sk_live), client project credentials & signed webhooks for external apps and prototypes.',
      billingPeriod: 'monthly',
      tierId: 'tier_standard',
      priceXaf: 10000,
      currency: 'XAF',
      durationDays: 30,
      dataQuotaGb: 100,
      maxDevices: 3,
      maxSimultaneousConnections: 3,
      bandwidthLimitMbps: 150,
      unlimitedBandwidth: false,
      unlimitedData: false,
      priorityRouting: true,
      priorityLevel: 70,
      allowedLocationIdsJson: [],
      allowedProtocolsCsv: 'wireguard',
      allowedServerTiersCsv: 'free,premium',
      planCategory: 'developer_api',
      apiMaxProjects: 2,
      apiMaxKeys: 4,
      apiMonthlyRequestLimit: 100000,
      apiRateLimitPerMin: 60,
      apiAllowedScopesCsv: 'vpn:servers:read,vpn:peers:write,vpn:usage:read,diagnostics:read,projects:webhooks',
      featuresJson: [
        'Up to 2 external client apps & projects (qc_app_*)',
        '4 live/sandbox API keys & HMAC secrets',
        '100,000 API gateway requests / month (60 req/min)',
        '100 GB VPN gateway quota included',
      ],
      supportLevel: 'priority',
      visibility: 'public',
      trialEligible: false,
      autoExpire: true,
      archived: false,
      displayOrder: 6,
      active: true,
    },
    {
      id: 'plan_dev_agency',
      code: 'dev_agency',
      name: 'Developer API Agency',
      description: 'Production API keys, multi-client project isolation, webhook HMAC delivery & 500 GB VPN gateway allowance for SaaS teams.',
      billingPeriod: 'monthly',
      tierId: 'tier_premium',
      priceXaf: 35000,
      currency: 'XAF',
      durationDays: 30,
      dataQuotaGb: 500,
      maxDevices: 10,
      maxSimultaneousConnections: 10,
      bandwidthLimitMbps: 500,
      unlimitedBandwidth: false,
      unlimitedData: false,
      priorityRouting: true,
      priorityLevel: 90,
      allowedLocationIdsJson: [],
      allowedProtocolsCsv: 'wireguard',
      allowedServerTiersCsv: 'free,premium',
      planCategory: 'developer_api',
      apiMaxProjects: 10,
      apiMaxKeys: 25,
      apiMonthlyRequestLimit: 1000000,
      apiRateLimitPerMin: 300,
      apiAllowedScopesCsv: 'vpn:servers:read,vpn:peers:write,vpn:usage:read,diagnostics:read,projects:webhooks',
      featuresJson: [
        'Up to 10 isolated client apps & projects',
        '25 API secret keys + signed webhook delivery',
        '1,000,000 API requests / month (300 req/min)',
        '500 GB priority VPN gateway allowance included',
      ],
      supportLevel: 'priority',
      visibility: 'public',
      trialEligible: false,
      autoExpire: true,
      archived: false,
      displayOrder: 7,
      active: true,
    },
    {
      id: 'plan_dev_enterprise',
      code: 'dev_enterprise',
      name: 'Enterprise VPN + API Bundle',
      description: '90-day high-throughput bundle with unlimited VPN data, 50 client projects, 100 API keys & 10M requests/month.',
      billingPeriod: 'quarterly',
      tierId: 'tier_ultimate',
      priceXaf: 95000,
      currency: 'XAF',
      durationDays: 90,
      dataQuotaGb: 2000,
      maxDevices: 25,
      maxSimultaneousConnections: 25,
      bandwidthLimitMbps: 0,
      unlimitedBandwidth: true,
      unlimitedData: true,
      priorityRouting: true,
      priorityLevel: 100,
      allowedLocationIdsJson: [],
      allowedProtocolsCsv: 'wireguard',
      allowedServerTiersCsv: 'free,premium',
      planCategory: 'bundle',
      apiMaxProjects: 50,
      apiMaxKeys: 100,
      apiMonthlyRequestLimit: 10000000,
      apiRateLimitPerMin: 1200,
      apiAllowedScopesCsv: 'vpn:servers:read,vpn:peers:write,vpn:usage:read,diagnostics:read,projects:webhooks',
      featuresJson: [
        'Up to 50 client projects & 100 secret API keys',
        '10,000,000 API calls / month (1,200 req/min)',
        'Unlimited bandwidth & uncapped WireGuard traffic',
        '24/7 dedicated engineering support',
      ],
      supportLevel: 'dedicated_24_7',
      visibility: 'public',
      trialEligible: false,
      autoExpire: true,
      archived: false,
      displayOrder: 8,
      active: true,
    },
  ];
  await db.insert(subscriptionPlans).values(plans).onConflictDoNothing();

  // Extra Data Add-on Packages
  await db
    .insert(dataAddonPackages)
    .values([
      {
        id: 'addon_25gb',
        code: 'addon_25gb',
        name: '+25 GB Top-Up Allowance',
        description: 'Adds 25 GB to your active QuickConnect CM service quota.',
        extraDataGb: 25,
        priceXaf: 500,
        validityDays: 30,
        active: true,
        displayOrder: 1,
      },
      {
        id: 'addon_100gb',
        code: 'addon_100gb',
        name: '+100 GB Top-Up Allowance',
        description: 'Adds 100 GB to your active QuickConnect CM service quota.',
        extraDataGb: 100,
        priceXaf: 1500,
        validityDays: 30,
        active: true,
        displayOrder: 2,
      },
      {
        id: 'addon_250gb',
        code: 'addon_250gb',
        name: '+250 GB Top-Up Allowance',
        description: 'Adds 250 GB to your active QuickConnect CM service quota.',
        extraDataGb: 250,
        priceXaf: 3000,
        validityDays: 30,
        active: true,
        displayOrder: 3,
      },
    ])
    .onConflictDoNothing();

  // Backfill tierId on pre-existing seeded plans if null
  await db.execute(sql`
    UPDATE subscription_plans SET tier_id = CASE id
      WHEN 'plan_free' THEN 'tier_basic'
      WHEN 'plan_monthly' THEN 'tier_advanced'
      WHEN 'plan_quarterly' THEN 'tier_premium'
      WHEN 'plan_annual' THEN 'tier_ultimate'
      ELSE tier_id
    END
    WHERE tier_id IS NULL
  `);

  // 5. Payment Providers (legacy compatibility)
  await db
    .insert(paymentProviders)
    .values([
      { id: 'mtn_momo', name: 'MTN Mobile Money Cameroon', supportedCurrencies: 'XAF', enabled: true },
      { id: 'orange_money', name: 'Orange Money Cameroon', supportedCurrencies: 'XAF', enabled: true },
      { id: 'visa', name: 'Visa Card', supportedCurrencies: 'XAF,USD,EUR', enabled: true },
      { id: 'mastercard', name: 'Mastercard', supportedCurrencies: 'XAF,USD,EUR', enabled: true },
      { id: 'international', name: 'International Payment Gateway', supportedCurrencies: 'USD,EUR', enabled: false },
    ])
    .onConflictDoNothing();

  // 6. Configurable Manual Payment Method Shells (NEVER hardcoded phone numbers or names; Super Admin fills and enables)
  await db
    .insert(paymentMethods)
    .values([
      {
        id: 'pm_mtn_momo_cm',
        name: 'MTN Mobile Money (Cameroon)',
        providerCode: 'mtn_momo',
        accountHolderName: '',
        registeredNumber: '',
        countryAvailability: 'CM',
        supportedCurrenciesCsv: 'XAF',
        instructions: '',
        internationalInstructions: '',
        referenceRequirements: 'MTN MoMo Transaction ID (from SMS confirmation)',
        receiptRequired: true,
        minAmount: 500,
        maxAmount: 5000000,
        enabled: false,
        displayOrder: 1,
        notes: 'Configure recipient account holder name, registered MoMo number, and instructions in Admin Dashboard before enabling.',
      },
      {
        id: 'pm_orange_money_cm',
        name: 'Orange Money (Cameroon)',
        providerCode: 'orange_money',
        accountHolderName: '',
        registeredNumber: '',
        countryAvailability: 'CM',
        supportedCurrenciesCsv: 'XAF',
        instructions: '',
        internationalInstructions: '',
        referenceRequirements: 'Orange Money Reference ID (from SMS confirmation)',
        receiptRequired: true,
        minAmount: 500,
        maxAmount: 5000000,
        enabled: false,
        displayOrder: 2,
        notes: 'Configure recipient account holder name, registered Orange Money number, and instructions in Admin Dashboard before enabling.',
      },
      {
        id: 'pm_international_manual',
        name: 'International Transfer / Remittance',
        providerCode: 'international_manual',
        accountHolderName: '',
        registeredNumber: '',
        countryAvailability: 'GLOBAL',
        supportedCurrenciesCsv: 'USD,EUR,XAF',
        instructions: '',
        internationalInstructions: '',
        referenceRequirements: 'Transfer / Remittance Reference Code & Receipt',
        receiptRequired: true,
        minAmount: 1,
        maxAmount: 10000000,
        enabled: false,
        displayOrder: 3,
        notes: 'Configure international settlement channel details in Admin Dashboard before enabling.',
      },
    ])
    .onConflictDoNothing();

  // 7. Auditable FX Exchange Rates (Super Admin editable)
  await db
    .insert(fxExchangeRates)
    .values([
      { id: 'XAF_XAF', baseCurrency: 'XAF', quoteCurrency: 'XAF', rate: '1.000000' },
      { id: 'USD_XAF', baseCurrency: 'USD', quoteCurrency: 'XAF', rate: '615.000000' },
      { id: 'EUR_XAF', baseCurrency: 'EUR', quoteCurrency: 'XAF', rate: '655.957000' },
    ])
    .onConflictDoNothing();

  // 8. Notification Config Defaults
  await db
    .insert(notificationConfigs)
    .values({
      id: 'default',
      emailEnabled: true,
      smsEnabled: false,
      inAppEnabled: true,
      senderName: 'QuickConnect CM Billing',
      senderEmail: 'no-reply@quickconnectcm.online',
      smsWebhookUrl: '',
      trialExpiringDaysBefore: 2,
      subscriptionExpiringDaysBefore: 3,
      templatesJson: {
        trial_activated: 'Your {{days}}-day QuickConnect CM Free Trial is now active until {{expiresAt}}.',
        trial_expiring: 'Your QuickConnect CM Free Trial expires in {{remaining}}. Upgrade now to keep uninterrupted VPN protection.',
        trial_expired: 'Your QuickConnect CM Free Trial has ended and premium VPN access is disabled. Choose a subscription plan to continue.',
        payment_submitted: 'Payment submission ({{reference}}) for {{planName}} has been received and is awaiting Super Admin review.',
        evidence_requested: 'Additional payment evidence was requested for {{reference}}: {{note}}',
        payment_approved: 'Your payment ({{reference}}) was approved! {{planName}} is active until {{expiresAt}}.',
        payment_rejected: 'Your payment ({{reference}}) was rejected: {{reason}}',
        subscription_expiring: 'Your {{planName}} subscription expires on {{expiresAt}}. Submit a renewal payment to avoid interruption.',
        subscription_expired: 'Your {{planName}} subscription has expired and VPN access has been paused.',
        subscription_suspended: 'Your subscription was suspended: {{reason}}',
      },
    })
    .onConflictDoNothing();

  // 9. Cameroon Carrier Settings
  await db
    .insert(carrierSettings)
    .values([
      { id: 'mtn_cm', carrierName: 'MTN Cameroon', mcc: '624', mnc: '01', recommendedMtu: 1280, recommendedKeepaliveSec: 25, apnHintsCsv: 'internet,mtncm', enabled: true },
      { id: 'orange_cm', carrierName: 'Orange Cameroon', mcc: '624', mnc: '02', recommendedMtu: 1280, recommendedKeepaliveSec: 25, apnHintsCsv: 'internet,orangecm', enabled: true },
    ])
    .onConflictDoNothing();

  // 10. Global Settings Defaults (7-day free trial)
  await db
    .insert(appSettings)
    .values({
      id: 'default',
      apiDomain: 'https://quickconnectcm.online/api',
      trialDurationDays: 7,
      minTrialEligibilityMb: 0,
      trialsEnabled: true,
      trialTierId: 'tier_advanced',
      trialMaxDevices: 2,
      trialDataQuotaGb: 25,
      trialBandwidthMbps: 150,
    })
    .onConflictDoNothing();
  await db.insert(vpnSettings).values({ id: 'default' }).onConflictDoNothing();
  await db.insert(dnsSettings).values({ id: 'default' }).onConflictDoNothing();
  await db.insert(dataPolicies).values({ id: 'default' }).onConflictDoNothing();

  // Ensure existing default rows created under old 14-day/50MB defaults transition if untouched
  await db.execute(sql`
    UPDATE app_settings
    SET trial_duration_days = 7, min_trial_eligibility_mb = 0
    WHERE id = 'default'
      AND trial_duration_days = 14
      AND min_trial_eligibility_mb = 50
      AND NOT EXISTS (SELECT 1 FROM admin_audit_logs WHERE action = 'GLOBAL_SETTINGS_UPDATED')
  `);

  // 11. Admin Roles & Permissions
  await db
    .insert(adminRoles)
    .values([
      { id: 'super_admin', name: 'Super Administrator', description: 'Full control over Neon settings, servers, peers, billing, approvals, and RBAC' },
      { id: 'ops_admin', name: 'Operations Administrator', description: 'Manage VPN servers, peer revocations, and support diagnostics' },
    ])
    .onConflictDoNothing();

  await db
    .insert(adminPermissions)
    .values([
      { roleId: 'super_admin', permissionKey: 'servers:write' },
      { roleId: 'super_admin', permissionKey: 'users:write' },
      { roleId: 'super_admin', permissionKey: 'billing:write' },
      { roleId: 'super_admin', permissionKey: 'settings:write' },
      { roleId: 'super_admin', permissionKey: 'approvals:write' },
      { roleId: 'ops_admin', permissionKey: 'servers:write' },
    ])
    .onConflictDoNothing();

  // 12. Dynamic Website CMS, Legal Policies & SEO Defaults
  await db
    .insert(siteConfigs)
    .values({
      id: 'default',
      featuresJson: DEFAULT_FEATURES,
      howItWorksJson: DEFAULT_HOW_IT_WORKS,
      securityHighlightsJson: DEFAULT_SECURITY_HIGHLIGHTS,
      faqsJson: DEFAULT_FAQS,
      navigationItemsJson: DEFAULT_NAVIGATION_ITEMS,
      androidDataSafetyJson: DEFAULT_ANDROID_DATA_SAFETY,
      pageSeoJson: DEFAULT_PAGE_SEO,
      privacyPolicyBody: DEFAULT_POLICIES.privacyPolicyBody,
      termsBody: DEFAULT_POLICIES.termsBody,
      refundPolicyBody: DEFAULT_POLICIES.refundPolicyBody,
      subscriptionPolicyBody: DEFAULT_POLICIES.subscriptionPolicyBody,
      acceptableUsePolicyBody: DEFAULT_POLICIES.acceptableUsePolicyBody,
      cookiePolicyBody: DEFAULT_POLICIES.cookiePolicyBody,
    })
    .onConflictDoNothing();

  // 13. Educational Blog & Knowledge Centre (10 original articles)
  await db
    .insert(blogArticles)
    .values(
      DEFAULT_BLOG_ARTICLES.map((art) => ({
        ...art,
        authorName: 'QuickConnect CM Engineering Team',
        published: true,
      })),
    )
    .onConflictDoNothing();

  // Keep unused import guard clean
  void isNull;
  await db.execute(sql`SELECT 1`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  seedBaselineReferenceData()
    .then(() => {
      console.log('Neon baseline reference data seeded successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
