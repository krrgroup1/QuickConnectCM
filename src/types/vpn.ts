export type ServerTier = 'free' | 'premium';
export type ServerStatus = 'online' | 'offline' | 'maintenance' | 'unverified';
export type ServiceStandard = 'Low' | 'Medium' | 'High' | 'Very High' | 'Extra High';
export type BillingPeriod = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'annually' | 'custom';
export type PlanVisibility = 'public' | 'hidden' | 'internal';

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
  } | null;
  dns: {
    primaryDns: string;
    secondaryDns: string;
    dohEnabled: boolean;
  } | null;
  dataPolicies: {
    noBrowsingLogs?: boolean;
    diagnosticRetentionDays?: number;
    revokedPeerRetentionDays?: number;
    freeTierBandwidthMbps?: number;
    freeTierMonthlyQuotaGb?: number;
    defaultWarningBudgetMb?: number;
    defaultSpeedtestCapKb?: number;
  } | null;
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
