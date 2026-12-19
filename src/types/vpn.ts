export type ServerTier = 'free' | 'premium';
export type ServerStatus = 'online' | 'offline' | 'maintenance' | 'unverified';
export type ServiceStandard = 'Low' | 'Medium' | 'High' | 'Very High' | 'Extra High';
export type BillingPeriod = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'annually' | 'custom';
export type PlanVisibility = 'public' | 'hidden' | 'internal';
export type PlanCategory = 'vpn_consumer' | 'developer_api' | 'bundle';

export type SubscriptionLifecycleStatus =
  | 'pending_payment'
  | 'payment_submitted'
  | 'under_review'
  | 'payment_rejected'
  | 'approved'
  | 'active'
  | 'expired'
  | 'suspended'
  | 'cancelled';

export type PaymentSubmissionStatus =
  | 'pending'
  | 'under_review'
  | 'additional_evidence_requested'
  | 'approved'
  | 'rejected';

export interface RemainingClock {
  remainingMs: number;
  daysRemaining: number;
  hoursRemaining: number;
  isExpired: boolean;
  isExpiringSoon: boolean;
}

export interface VpnLocation {
  id: string;
  regionId: string;
  country: string;
  countryCode: string;
  city: string;
  isPlannedTarget: boolean;
}

export interface VpnServer {
  id: string;
  locationId: string;
  name: string;
  tier: ServerTier;
  endpointHost: string;
  udpPort: number;
  altUdpPort: number;
  managementUrl: string | null;
  serverPublicKey: string;
  subnetCidr: string;
  capacity: number;
  bandwidthPolicyMbps: number;
  priority: number;
  mtu: number;
  persistentKeepalive: number;
  status: ServerStatus;
  country: string;
  countryCode: string;
  city: string;
  allowedForUser?: boolean;
}

export interface ServerHealthCheck {
  id: string;
  serverId: string;
  reachable: boolean;
  latencyMs: number;
  probeMessage: string | null;
  checkedAt: string;
}

export interface VpnPeer {
  id: string;
  userId: string;
  deviceId: string;
  serverId: string;
  clientPublicKey: string;
  assignedIp: string;
  status: 'active' | 'revoked';
  createdAt: string;
  updatedAt: string;
}

export interface AdminUserRow {
  id: string;
  email: string;
  role: string;
  accountStatus: 'active' | 'suspended';
  createdAt: string;
  displayName: string | null;
  carrierHint: string | null;
}

export interface SubscriptionTier {
  id: string;
  slug: string;
  name: string;
  serviceStandard: ServiceStandard;
  tierRank: number;
  maxBandwidthMbps: number;
  serverPriority: number;
  connectionCapacity: number;
  maxDevices: number;
  allowedServerTiersCsv: string;
  allowedLocationIdsJson: string[];
  allowedProtocolsCsv: string;
  networkAllocation: 'shared' | 'prioritized' | 'dedicated_pool';
  congestionPolicy: string;
  featuresJson: string[];
  active: boolean;
  displayOrder: number;
  updatedAt: string;
}

export interface SubscriptionPlan {
  id: string;
  code: string;
  name: string;
  description: string;
  billingPeriod: BillingPeriod;
  tierId: string | null;
  priceXaf: number;
  priceUsdCents?: number | null;
  priceEurCents?: number | null;
  promotionalPriceXaf?: number | null;
  promotionalLabel?: string | null;
  promotionalEndsAt?: string | null;
  currency: string;
  durationDays: number;
  dataQuotaGb: number;
  uploadQuotaGb?: number;
  downloadQuotaGb?: number;
  dailyQuotaGb?: number;
  weeklyQuotaGb?: number;
  rolloverEnabled?: boolean;
  throttleOnQuotaMbps?: number;
  fairUseNote?: string;
  isAddon?: boolean;
  maxDevices: number;
  maxSimultaneousConnections: number;
  bandwidthLimitMbps: number;
  unlimitedBandwidth: boolean;
  unlimitedData: boolean;
  priorityRouting: boolean;
  priorityLevel: number;
  allowedLocationIdsJson: string[];
  allowedProtocolsCsv: string;
  allowedServerTiersCsv: string;
  featuresJson: string[];
  supportLevel: string;
  visibility: PlanVisibility;
  planCategory?: PlanCategory;
  apiMaxProjects?: number;
  apiMaxKeys?: number;
  apiMonthlyRequestLimit?: number;
  apiRateLimitPerMin?: number;
  apiAllowedScopesCsv?: string;
  trialEligible: boolean;
  autoExpire: boolean;
  archived: boolean;
  displayOrder: number;
  active: boolean;
  effectivePriceXaf?: number;
  convertedPrices?: Record<string, number>;
}

export interface ActiveSubscriptionRow {
  id: string;
  userId: string;
  planId: string;
  tierId?: string | null;
  status: SubscriptionLifecycleStatus | string;
  currency?: string;
  amountPaid?: number;
  startsAt?: string;
  expiresAt: string;
  userEmail?: string;
  planName?: string;
  tierName?: string | null;
  suspendedReason?: string | null;
  autoExpire?: boolean;
  clock?: RemainingClock;
  plan?: SubscriptionPlan | null;
  tier?: SubscriptionTier | null;
}

export interface TrialRow {
  id: string;
  userId: string;
  deviceFingerprint: string;
  status: 'active' | 'expired' | 'converted' | 'revoked' | string;
  durationDays?: number;
  tierId?: string | null;
  extendedCount?: number;
  revokeReason?: string | null;
  activatedAt: string;
  expiresAt: string;
  clock?: RemainingClock;
}

export interface TrialPolicySettings {
  trialsEnabled: boolean;
  trialDurationDays: number;
  minTrialEligibilityMb: number;
  trialTierId: string;
  trialMaxDevices: number;
  trialDataQuotaGb: number;
  trialBandwidthMbps: number;
  trialFeaturesCsv: string;
  trialEnforceDeviceFingerprint: boolean;
  trialExpiringNoticeHours: number;
}

export interface PaymentMethodRow {
  id: string;
  name: string;
  providerCode: string;
  accountHolderName: string;
  registeredNumber: string;
  countryAvailability: string;
  supportedCurrenciesCsv: string;
  instructions: string;
  internationalInstructions: string;
  referenceRequirements: string;
  receiptRequired: boolean;
  minAmount: number;
  maxAmount: number;
  enabled: boolean;
  displayOrder: number;
  notes: string;
}

export interface PaymentReceiptMeta {
  id: string;
  submissionId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256Hash?: string;
  uploadedAt: string;
}

export interface PaymentSubmissionRow {
  id: string;
  userId: string;
  planId: string;
  subscriptionId: string | null;
  paymentMethodId: string;
  amount: number;
  currency: string;
  expectedAmountXaf: number;
  fxRateUsed: string;
  transactionReference: string;
  senderNumber: string;
  paymentDate: string;
  userNotes: string;
  status: PaymentSubmissionStatus;
  verificationNotes: string | null;
  rejectionReason: string | null;
  additionalEvidencePrompt: string | null;
  reviewedByUserId: string | null;
  reviewedAt: string | null;
  createdAt: string;
  userEmail?: string;
  userDisplayName?: string | null;
  planName?: string;
  paymentMethodName?: string;
  receipts?: PaymentReceiptMeta[];
}

export interface FxRateRow {
  id: string;
  baseCurrency: string;
  quoteCurrency: string;
  rate: string;
  updatedAt: string;
}

export interface NotificationConfigRow {
  id: string;
  emailEnabled: boolean;
  smsEnabled: boolean;
  inAppEnabled: boolean;
  senderName: string;
  senderEmail: string;
  smsWebhookUrl: string;
  trialExpiringDaysBefore: number;
  subscriptionExpiringDaysBefore: number;
  templatesJson: Record<string, string>;
}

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

export interface VpnEntitlementRow {
  id: string;
  userId: string;
  sourceType: 'paid_subscription' | 'free_trial' | 'free_tier' | 'admin_grant' | 'none';
  sourceId: string | null;
  planId: string | null;
  tierId: string | null;
  status:
    | 'enabled'
    | 'pending_provisioning'
    | 'provisioning_failed'
    | 'expired'
    | 'suspended'
    | 'cancelled'
    | 'disabled';
  maxDevices: number;
  maxConnections: number;
  bandwidthLimitMbps: number;
  dataQuotaGb: number;
  usedBytesTotal?: number;
  usedBytesUpload?: number;
  usedBytesDownload?: number;
  bonusDataGb?: number;
  rolloverBytes?: number;
  quotaEnforcementMode?: string;
  throttled?: boolean;
  throttleLimitMbps?: number;
  unlimitedBandwidth: boolean;
  unlimitedData: boolean;
  priorityLevel: number;
  allowedServerTiersCsv: string;
  allowedLocationIdsJson: string[];
  allowedProtocolsCsv: string;
  expiresAt: string | null;
  provisioningError: string | null;
  updatedAt: string;
  userEmail?: string;
  accountStatus?: string;
  planName?: string | null;
  tierName?: string | null;
  tier?: SubscriptionTier | null;
  plan?: SubscriptionPlan | null;
  clock?: RemainingClock;
  usageSummary?: EntitlementUsageSummary;
}

export interface SubscriptionNotificationRow {
  id: string;
  userId: string;
  eventType: string;
  title: string;
  body: string;
  channel: string;
  deliveryStatus: string;
  readAt: string | null;
  createdAt: string;
}

export interface SubscriptionAuditLogRow {
  id: string;
  actorEmail: string;
  actorRole: string;
  targetUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
  createdAt: string;
}

export interface BillingReportsBundle {
  summary: {
    activePaidSubscriptions: number;
    expiredSubscriptions: number;
    suspendedSubscriptions: number;
    cancelledSubscriptions: number;
    expiringWithin7Days: number;
    activeTrials: number;
    expiredTrials: number;
    convertedTrials: number;
    revokedTrials: number;
    pendingPayments: number;
    approvedPayments: number;
    rejectedPayments: number;
    totalRevenueXaf: number;
    trialConversionRatePct: number;
    renewalRatePct: number;
    enabledEntitlements: number;
    failedProvisioningCount: number;
    totalTiers: number;
  };
  revenueByCurrency: Record<string, number>;
  revenueByPlan: Array<{ planId: string; planName: string; count: number; totalXaf: number }>;
  revenueByMethod: Array<{ methodId: string; methodName: string; count: number; totalXaf: number }>;
  expiringSubscriptions: ActiveSubscriptionRow[];
  recentAuditLogs: SubscriptionAuditLogRow[];
}

export interface PaymentRecord {
  id: string;
  userId: string;
  planId: string;
  providerId: string;
  amount: number;
  currency: string;
  status: string;
  providerReference: string;
  createdAt: string;
}

export interface PaymentProviderRow {
  id: string;
  name: string;
  supportedCurrencies: string;
  enabled: boolean;
}

export interface DiagnosticTicket {
  id: string;
  userId: string;
  serverId: string | null;
  carrier: string;
  networkType: string;
  dnsLeakDetected: boolean;
  ipv6LeakDetected: boolean;
  handshakeOk: boolean;
  latencyMs: number;
  subject: string;
  status: 'open' | 'resolved';
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorUserId: string | null;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface DataPoliciesConfig {
  id?: string;
  noBrowsingLogs?: boolean;
  diagnosticRetentionDays?: number;
  revokedPeerRetentionDays?: number;
  freeTierBandwidthMbps?: number;
  freeTierMonthlyQuotaGb?: number;
  defaultPackageQuotaGb?: number;
  usageWarningThresholdsCsv?: string;
  fairUseDailyCapGb?: number;
  throttleSpeedMbps?: number;
  defaultRolloverEnabled?: boolean;
  usageResetPeriod?: string;
  extraDataEnabled?: boolean;
  defaultWarningBudgetMb?: number;
  defaultSpeedtestCapKb?: number;
}

export interface GlobalSettingsBundle {
  app: {
    apiBaseUrl: string;
    trialDurationDays: number;
    minTrialEligibilityMb: number;
    dataWarningThresholdMb: number;
    maintenanceMode: boolean;
    minAndroidVersion: string;
  } | null;
  vpn: {
    defaultMtu: number;
    keepaliveSeconds: number;
    handshakeTimeoutMs: number;
    healthCheckTimeoutMs: number;
    maxRetries: number;
    allowAltUdp443?: boolean;
    endpointSelectionPolicy?: string;
    autoFailoverEnabled?: boolean;
    connectionTimeoutMs?: number;
    maxReconnectAttempts?: number;
    networkChangeDetection?: boolean;
    udpConnectivityCheck?: boolean;
    dataSaverDefaultEnabled?: boolean;
    saverKeepaliveSeconds?: number;
    saverMtu?: number;
  } | null;
  dns: {
    primaryDns: string;
    secondaryDns: string;
    dohEnabled: boolean;
    dohEndpoint?: string;
    ipv6DnsEnabled?: boolean;
    blockAdsTrackersEnabled?: boolean;
    adblockDnsPrimary?: string;
    adblockDnsSecondary?: string;
  } | null;
  dataPolicies: DataPoliciesConfig | null;
}

export interface SiteNavLink {
  label: string;
  target: string;
  location: 'header' | 'footer' | 'both';
}

export interface SiteFeatureItem {
  title: string;
  description: string;
  category: string;
}

export interface SiteFaqItem {
  question: string;
  answer: string;
  category: string;
}

export interface SiteHowItWorksStep {
  stepNumber: number;
  title: string;
  description: string;
}

export interface PageSeoConfig {
  title: string;
  description: string;
  canonicalPath: string;
  ogImage?: string;
}

export interface SiteConfig {
  id: string;
  siteName: string;
  tagline: string;
  logoUrl: string;
  announcementEnabled: boolean;
  announcementText: string;
  announcementLink: string;
  heroHeadline: string;
  heroSubheadline: string;
  heroPrimaryCta: string;
  heroSecondaryCta: string;
  heroTertiaryCta: string;
  heroImageUrl: string;
  heroVideoUrl: string;
  package500Title: string;
  package500Subtitle: string;
  package500Description: string;
  package500FairUseSummary: string;
  package500CarrierDisclaimer: string;
  aboutTitle: string;
  aboutBody: string;
  featuresJson: SiteFeatureItem[];
  howItWorksJson: SiteHowItWorksStep[];
  securityHighlightsJson: SiteFeatureItem[];
  faqsJson: SiteFaqItem[];
  navigationItemsJson: SiteNavLink[];
  contactEmail: string;
  supportPhone?: string;
  supportWhatsapp?: string;
  supportHours: string;
  contactLocation: string;
  momoMtnNumber?: string;
  momoMtnAccountName?: string;
  momoOrangeNumber?: string;
  momoOrangeAccountName?: string;
  momoContactInstructions?: string;
  socialLinksJson: Array<{ label: string; url: string }>;
  footerSummary: string;
  androidAppVersion: string;
  androidApkDownloadUrl: string;
  androidPlayStoreUrl: string;
  androidUpdateNotes: string;
  androidMinSdk: number;
  androidPrivacyDisclosures: string;
  androidDataSafetyJson: string[];
  privacyPolicyBody: string;
  termsBody: string;
  refundPolicyBody: string;
  subscriptionPolicyBody: string;
  acceptableUsePolicyBody: string;
  cookiePolicyBody: string;
  cookieConsentEnabled: boolean;
  cookieBannerText: string;
  adsenseDisclosureText: string;
  freeUnlimitedVpnEnabled?: boolean;
  adsenseEnabled?: boolean;
  adsenseClientId?: string;
  adsenseSlotHeader?: string;
  adsenseSlotArticle?: string;
  adsenseSlotFooter?: string;
  dataRetentionDays: number;
  seoDefaultTitle: string;
  seoDefaultDescription: string;
  seoCanonicalBaseUrl: string;
  seoOgImageUrl: string;
  robotsTxtContent: string;
  sitemapEnabled: boolean;
  structuredDataOrgName: string;
  pageSeoJson: Record<string, PageSeoConfig>;
  updatedAt: string;
}

export interface BlogArticle {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  contentMarkdown: string;
  category: string;
  authorName: string;
  coverImageUrl: string;
  imageAltText: string;
  metaTitle: string;
  metaDescription: string;
  canonicalPath: string;
  internalLinksJson: Array<{ label: string; slug: string }>;
  readingMinutes: number;
  published: boolean;
  featured: boolean;
  publishedAt: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  carrier: string;
  subject: string;
  message: string;
  status: 'new' | 'in_progress' | 'resolved' | 'archived';
  adminNotes: string | null;
  createdAt: string;
}

export interface DataAddonPackage {
  id: string;
  code: string;
  name: string;
  description: string;
  extraDataGb: number;
  priceXaf: number;
  validityDays: number;
  active: boolean;
  displayOrder: number;
}

export interface AdminUserUsageRow {
  userId: string;
  email: string;
  displayName: string;
  accountStatus: string;
  entitlement: VpnEntitlementRow;
  summary: EntitlementUsageSummary;
}

export interface AdminUsageOverviewResponse {
  userUsages: AdminUserUsageRow[];
  dataPolicy: DataPoliciesConfig | null;
  addons: DataAddonPackage[];
  totalMeteredBytes: number;
}

export interface PublicSitePayload {
  siteConfig: SiteConfig | null;
  plans: SubscriptionPlan[];
  tiers: SubscriptionTier[];
  addons: DataAddonPackage[];
  fxRates: FxRateRow[];
  dataPolicy: DataPoliciesConfig | null;
  trialPolicy: {
    trialsEnabled: boolean;
    trialDurationDays: number;
    trialDataQuotaGb: number;
    trialMaxDevices: number;
  };
  vpnDefaults: {
    defaultMtu: number;
    keepaliveSeconds: number;
    allowAltUdp443: boolean;
    endpointSelectionPolicy: string;
    autoFailoverEnabled: boolean;
    dataSaverDefaultEnabled?: boolean;
    saverKeepaliveSeconds?: number;
    saverMtu?: number;
  } | null;
  onlineServers: Array<{
    id: string;
    name: string;
    tier: ServerTier;
    endpointHost: string;
    udpPort: number;
    bandwidthPolicyMbps: number;
    status: ServerStatus;
    country: string;
    countryCode: string;
    city: string;
  }>;
  plannedLocations: VpnLocation[];
  carriers: Array<{
    id: string;
    carrierName: string;
    mcc: string;
    mnc: string;
    recommendedMtu: number;
    recommendedKeepaliveSec: number;
  }>;
  articles: Array<
    Pick<
      BlogArticle,
      | 'id'
      | 'slug'
      | 'title'
      | 'excerpt'
      | 'category'
      | 'authorName'
      | 'coverImageUrl'
      | 'imageAltText'
      | 'readingMinutes'
      | 'featured'
      | 'publishedAt'
    >
  >;
}

export interface AdminOverviewBundle {
  users: AdminUserRow[];
  servers: VpnServer[];
  locations: VpnLocation[];
  healthChecks: ServerHealthCheck[];
  peers: VpnPeer[];
  plans: SubscriptionPlan[];
  tiers?: SubscriptionTier[];
  payments: PaymentRecord[];
  paymentSubmissions?: PaymentSubmissionRow[];
  paymentMethods?: PaymentMethodRow[];
  fxRates?: FxRateRow[];
  providers: PaymentProviderRow[];
  tickets: DiagnosticTicket[];
  auditLogs: AuditLog[];
  activeSubscriptions: ActiveSubscriptionRow[];
  subscriptions?: ActiveSubscriptionRow[];
  trials: TrialRow[];
  entitlements?: VpnEntitlementRow[];
  siteConfig?: SiteConfig | null;
  articles?: BlogArticle[];
  contactMessages?: ContactMessage[];
  addons?: DataAddonPackage[];
  totalTransferredBytes: number;
  settings: GlobalSettingsBundle;
}

export interface BillingCatalogResponse {
  plans: SubscriptionPlan[];
  tiers: SubscriptionTier[];
  paymentMethods: PaymentMethodRow[];
  fxRates: FxRateRow[];
  trialPolicy: Omit<TrialPolicySettings, 'trialEnforceDeviceFingerprint' | 'trialExpiringNoticeHours'>;
}

export interface UserBillingMeResponse {
  entitlement: VpnEntitlementRow;
  activeSubscription: ActiveSubscriptionRow | null;
  subscriptions: ActiveSubscriptionRow[];
  trial: TrialRow | null;
  submissions: PaymentSubmissionRow[];
  notifications: SubscriptionNotificationRow[];
  unreadNotifications: number;
  devices: Array<{ id: string; deviceModel: string; deviceFingerprint: string; appVersion: string }>;
  peers: VpnPeer[];
  usageSummary?: EntitlementUsageSummary;
  addons?: DataAddonPackage[];
}

export interface HealthResponse {
  status: 'ok' | 'degraded' | 'setup_required';
  service: string;
  runtime?: 'vercel' | 'netlify' | 'node';
  database: string;
  neonDriver?: string;
  neonConfigured: boolean;
  neonConnected: boolean;
  neonLatencyMs: number;
  neonError: string | null;
  jwtConfigured?: boolean;
  uptimeSeconds: number;
  memoryRssMb: number;
  timestamp: string;
}

export interface LiveTelemetryEvent {
  neonLatencyMs: number;
  onlineServers: number;
  totalServers: number;
  activePeers: number;
  openTickets: number;
  totalTransferredBytes: number;
  latestHealth: ServerHealthCheck[];
  serverTimestamp: string;
}

export interface LiveVpsTelemetryResponse {
  reachable: boolean;
  interfaceName?: string;
  listenPort?: number | null;
  peers: Array<{
    clientPublicKey: string;
    endpoint: string | null;
    allowedIps: string;
    latestHandshakeEpoch: number;
    rxBytes: number;
    txBytes: number;
    persistentKeepalive: number;
  }>;
  detail: string;
}

export interface BootstrapStatusResponse {
  neonConfigured: boolean;
  adminExists: boolean;
  migrationsRequired?: boolean;
  error?: string;
}

export interface AuthSessionUser {
  id: string;
  email: string;
  role: string;
}

export type SecretConfigKey =
  | 'DATABASE_URL'
  | 'DATABASE_URL_UNPOOLED'
  | 'JWT_ACCESS_SECRET'
  | 'JWT_REFRESH_SECRET'
  | 'PASSWORD_RESET_SECRET'
  | 'WG_AGENT_SHARED_SECRET'
  | 'SMTP_PASSWORD'
  | 'RESEND_API_KEY';

export type RotatableSecretKey =
  | 'JWT_ACCESS_SECRET'
  | 'JWT_REFRESH_SECRET'
  | 'PASSWORD_RESET_SECRET'
  | 'WG_AGENT_SHARED_SECRET';

export interface SecretStatusMetadata {
  configuredInEnv: boolean;
  configuredInDb: boolean;
  effectiveSource: 'db' | 'env' | 'unset';
  maskedPreview: string;
}

export interface RuntimePlatformConfigView {
  appUrl: string;
  apiDomain: string;
  secondaryAppUrl: string;
  secondaryApiDomain: string;
  supportedDomains: string[];
  androidPackageName: string;
  androidSha256CertFingerprint: string;
  assetLinksPreviewUrl: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpFrom: string;
  updatedAt: string | null;
  secrets: Record<SecretConfigKey, SecretStatusMetadata>;
}

export interface NeonDbConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  host?: string;
  database?: string;
  error?: string;
}

export interface TestEmailResult {
  sent: boolean;
  provider: 'smtp' | 'resend' | 'unconfigured';
  messageId?: string;
  error?: string;
}

export interface DeveloperApiEntitlement {
  id: string;
  userId: string;
  userEmail?: string;
  subscriptionId: string | null;
  planId: string | null;
  status: 'enabled' | 'expired' | 'suspended' | 'inactive';
  maxProjects: number;
  maxApiKeys: number;
  monthlyRequestLimit: number;
  monthlyRequestsUsed: number;
  rateLimitPerMin: number;
  allowedScopesCsv: string;
  usageResetAt: string | null;
  expiresAt: string | null;
  updatedAt: string;
}

export interface DeveloperProjectView {
  id: string;
  userId: string;
  userEmail?: string;
  name: string;
  slug: string;
  description: string;
  clientId: string;
  webhookUrl: string;
  webhookSecretPreview?: string;
  allowedOriginsJson?: string[];
  status: 'active' | 'paused_expired' | 'disabled';
  createdAt: string;
  updatedAt?: string;
}

export interface DeveloperApiKeyView {
  id: string;
  projectId: string;
  userId?: string;
  userEmail?: string;
  name: string;
  environment: 'live' | 'sandbox';
  publicKeyId: string;
  keyPrefix: string;
  maskedSecretKey: string;
  signingSecretPreview?: string;
  scopesJson: string[];
  status: 'active' | 'paused_expired' | 'revoked';
  pausedReason: string | null;
  lastUsedAt: string | null;
  requestCount: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface DeveloperApiUsageLog {
  id: string;
  userId: string;
  projectId: string;
  apiKeyId: string | null;
  endpoint: string;
  method: string;
  statusCode: number;
  latencyMs: number;
  ipAddress: string | null;
  createdAt: string;
}

export interface DeveloperApiPeerView {
  id: string;
  projectId: string;
  peerId: string;
  externalUserId: string;
  createdAt: string;
  serverId: string;
  assignedIp: string;
  status: string;
}

export interface DeveloperWorkspaceResponse {
  entitlement: DeveloperApiEntitlement;
  projects: DeveloperProjectView[];
  keys: DeveloperApiKeyView[];
  usageLogs: DeveloperApiUsageLog[];
  developerPeers: DeveloperApiPeerView[];
  availableScopes: string[];
}

export interface AdminDeveloperOverviewResponse {
  entitlements: DeveloperApiEntitlement[];
  projects: DeveloperProjectView[];
  keys: DeveloperApiKeyView[];
  usageLogs: DeveloperApiUsageLog[];
}

