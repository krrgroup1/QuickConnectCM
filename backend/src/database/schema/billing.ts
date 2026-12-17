import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth.js';

export const subscriptionTiers = pgTable(
  'subscription_tiers',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    serviceStandard: text('service_standard').notNull().default('Medium'),
    tierRank: integer('tier_rank').notNull().default(1),
    maxBandwidthMbps: integer('max_bandwidth_mbps').notNull().default(50),
    serverPriority: integer('server_priority').notNull().default(50),
    connectionCapacity: integer('connection_capacity').notNull().default(2),
    maxDevices: integer('max_devices').notNull().default(2),
    allowedServerTiersCsv: text('allowed_server_tiers_csv').notNull().default('free,premium'),
    allowedLocationIdsJson: jsonb('allowed_location_ids_json').$type<string[]>().notNull().default([]),
    allowedProtocolsCsv: text('allowed_protocols_csv').notNull().default('wireguard'),
    networkAllocation: text('network_allocation').notNull().default('shared'),
    congestionPolicy: text('congestion_policy').notNull().default('standard_fair_queue'),
    featuresJson: jsonb('features_json').$type<string[]>().notNull().default([]),
    active: boolean('active').notNull().default(true),
    displayOrder: integer('display_order').notNull().default(10),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check(
      'sub_tiers_standard_chk',
      sql`${t.serviceStandard} IN ('Low', 'Medium', 'High', 'Very High', 'Extra High')`,
    ),
    check('sub_tiers_rank_chk', sql`${t.tierRank} >= 1`),
  ],
);

export const subscriptionPlans = pgTable(
  'subscription_plans',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    billingPeriod: text('billing_period').notNull().default('monthly'),
    tierId: text('tier_id').references(() => subscriptionTiers.id, { onDelete: 'set null' }),
    priceXaf: integer('price_xaf').notNull().default(0),
    priceUsdCents: integer('price_usd_cents'),
    priceEurCents: integer('price_eur_cents'),
    promotionalPriceXaf: integer('promotional_price_xaf'),
    promotionalLabel: text('promotional_label'),
    promotionalEndsAt: timestamp('promotional_ends_at', { withTimezone: true }),
    currency: text('currency').notNull().default('XAF'),
    durationDays: integer('duration_days').notNull().default(30),
    dataQuotaGb: integer('data_quota_gb').notNull().default(100),
    uploadQuotaGb: integer('upload_quota_gb').notNull().default(0),
    downloadQuotaGb: integer('download_quota_gb').notNull().default(0),
    dailyQuotaGb: integer('daily_quota_gb').notNull().default(0),
    weeklyQuotaGb: integer('weekly_quota_gb').notNull().default(0),
    rolloverEnabled: boolean('rollover_enabled').notNull().default(false),
    throttleOnQuotaMbps: integer('throttle_on_quota_mbps').notNull().default(0),
    fairUseNote: text('fair_use_note').notNull().default(''),
    isAddon: boolean('is_addon').notNull().default(false),
    maxDevices: integer('max_devices').notNull().default(3),
    maxSimultaneousConnections: integer('max_simultaneous_connections').notNull().default(2),
    bandwidthLimitMbps: integer('bandwidth_limit_mbps').notNull().default(100),
    unlimitedBandwidth: boolean('unlimited_bandwidth').notNull().default(false),
    unlimitedData: boolean('unlimited_data').notNull().default(false),
    priorityRouting: boolean('priority_routing').notNull().default(false),
    priorityLevel: integer('priority_level').notNull().default(50),
    allowedLocationIdsJson: jsonb('allowed_location_ids_json').$type<string[]>().notNull().default([]),
    allowedProtocolsCsv: text('allowed_protocols_csv').notNull().default('wireguard'),
    allowedServerTiersCsv: text('allowed_server_tiers_csv').notNull().default('free,premium'),
    featuresJson: jsonb('features_json').$type<string[]>().notNull().default([]),
    supportLevel: text('support_level').notNull().default('standard'),
    visibility: text('visibility').notNull().default('public'),
    planCategory: text('plan_category').notNull().default('vpn_consumer'),
    apiMaxProjects: integer('api_max_projects').notNull().default(0),
    apiMaxKeys: integer('api_max_keys').notNull().default(0),
    apiMonthlyRequestLimit: integer('api_monthly_request_limit').notNull().default(0),
    apiRateLimitPerMin: integer('api_rate_limit_per_min').notNull().default(60),
    apiAllowedScopesCsv: text('api_allowed_scopes_csv').notNull().default(''),
    trialEligible: boolean('trial_eligible').notNull().default(true),
    autoExpire: boolean('auto_expire').notNull().default(true),
    archived: boolean('archived').notNull().default(false),
    displayOrder: integer('display_order').notNull().default(10),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check('sub_plans_price_chk', sql`${t.priceXaf} >= 0`),
    check(
      'sub_plans_period_chk',
      sql`${t.billingPeriod} IN ('daily', 'weekly', 'monthly', 'quarterly', 'annually', 'custom')`,
    ),
    check('sub_plans_visibility_chk', sql`${t.visibility} IN ('public', 'hidden', 'internal')`),
    check(
      'sub_plans_category_chk',
      sql`${t.planCategory} IN ('vpn_consumer', 'developer_api', 'bundle')`,
    ),
  ],
);

export const userSubscriptions = pgTable(
  'user_subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    planId: text('plan_id')
      .notNull()
      .references(() => subscriptionPlans.id, { onDelete: 'restrict' }),
    tierId: text('tier_id').references(() => subscriptionTiers.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('active'),
    currency: text('currency').notNull().default('XAF'),
    amountPaid: integer('amount_paid').notNull().default(0),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    suspendedReason: text('suspended_reason'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    autoExpire: boolean('auto_expire').notNull().default(true),
    renewedFromSubscriptionId: uuid('renewed_from_subscription_id'),
    reminderSentAt: timestamp('reminder_sent_at', { withTimezone: true }),
    expiredNoticeSentAt: timestamp('expired_notice_sent_at', { withTimezone: true }),
    startsAt: timestamp('starts_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check(
      'user_subs_status_chk',
      sql`${t.status} IN ('pending_payment', 'payment_submitted', 'under_review', 'payment_rejected', 'approved', 'active', 'expired', 'suspended', 'cancelled')`,
    ),
    index('idx_user_subs_user').on(t.userId, t.status),
    index('idx_user_subs_expires').on(t.status, t.expiresAt),
  ],
);

export const subscriptionTransactions = pgTable(
  'subscription_transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subscriptionId: uuid('subscription_id').references(() => userSubscriptions.id, {
      onDelete: 'set null',
    }),
    action: text('action').notNull(),
    detail: text('detail'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_sub_tx_user').on(t.userId)],
);

export const premiumTrials = pgTable(
  'premium_trials',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    deviceFingerprint: text('device_fingerprint').notNull().unique(),
    status: text('status').notNull().default('active'),
    durationDays: integer('duration_days').notNull().default(7),
    tierId: text('tier_id').references(() => subscriptionTiers.id, { onDelete: 'set null' }),
    extendedCount: integer('extended_count').notNull().default(0),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedByUserId: uuid('revoked_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    revokeReason: text('revoke_reason'),
    reminderSentAt: timestamp('reminder_sent_at', { withTimezone: true }),
    activatedAt: timestamp('activated_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check(
      'premium_trials_status_chk',
      sql`${t.status} IN ('active', 'expired', 'converted', 'revoked')`,
    ),
  ],
);

export const trialEligibility = pgTable('trial_eligibility', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  deviceFingerprint: text('device_fingerprint').notNull(),
  eligible: boolean('eligible').notNull().default(true),
  verifiedVpnDataMb: integer('verified_vpn_data_mb').notNull().default(0),
  reason: text('reason'),
  checkedAt: timestamp('checked_at', { withTimezone: true }).defaultNow().notNull(),
});

export const trialActivations = pgTable(
  'trial_activations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    trialId: uuid('trial_id')
      .notNull()
      .references(() => premiumTrials.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    deviceFingerprint: text('device_fingerprint').notNull(),
    activatedAt: timestamp('activated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_trial_activations_user').on(t.userId)],
);

export const paymentProviders = pgTable('payment_providers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  supportedCurrencies: text('supported_currencies').notNull().default('XAF'),
  enabled: boolean('enabled').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const paymentMethods = pgTable('payment_methods', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  providerCode: text('provider_code').notNull(),
  accountHolderName: text('account_holder_name').notNull().default(''),
  registeredNumber: text('registered_number').notNull().default(''),
  countryAvailability: text('country_availability').notNull().default('CM'),
  supportedCurrenciesCsv: text('supported_currencies_csv').notNull().default('XAF'),
  instructions: text('instructions').notNull().default(''),
  internationalInstructions: text('international_instructions').notNull().default(''),
  referenceRequirements: text('reference_requirements').notNull().default(''),
  receiptRequired: boolean('receipt_required').notNull().default(true),
  minAmount: integer('min_amount').notNull().default(0),
  maxAmount: integer('max_amount').notNull().default(10000000),
  enabled: boolean('enabled').notNull().default(false),
  displayOrder: integer('display_order').notNull().default(10),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const paymentSubmissions = pgTable(
  'payment_submissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    planId: text('plan_id')
      .notNull()
      .references(() => subscriptionPlans.id, { onDelete: 'restrict' }),
    subscriptionId: uuid('subscription_id').references(() => userSubscriptions.id, {
      onDelete: 'set null',
    }),
    paymentMethodId: text('payment_method_id')
      .notNull()
      .references(() => paymentMethods.id, { onDelete: 'restrict' }),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('XAF'),
    expectedAmountXaf: integer('expected_amount_xaf').notNull().default(0),
    fxRateUsed: numeric('fx_rate_used', { precision: 14, scale: 6 }).notNull().default('1.000000'),
    transactionReference: text('transaction_reference').notNull(),
    senderNumber: text('sender_number').notNull(),
    paymentDate: timestamp('payment_date', { withTimezone: true }).notNull(),
    userNotes: text('user_notes').notNull().default(''),
    status: text('status').notNull().default('pending'),
    verificationNotes: text('verification_notes'),
    rejectionReason: text('rejection_reason'),
    additionalEvidencePrompt: text('additional_evidence_prompt'),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check(
      'pay_submissions_status_chk',
      sql`${t.status} IN ('pending', 'under_review', 'additional_evidence_requested', 'approved', 'rejected')`,
    ),
    check('pay_submissions_amount_chk', sql`${t.amount} > 0`),
    uniqueIndex('uq_active_pay_sub_ref')
      .on(sql`lower(${t.transactionReference})`)
      .where(sql`${t.status} <> 'rejected'`),
    index('idx_pay_submissions_user').on(t.userId, t.createdAt),
    index('idx_pay_submissions_status').on(t.status, t.createdAt),
  ],
);

export const paymentReceipts = pgTable(
  'payment_receipts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => paymentSubmissions.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256Hash: text('sha256_hash').notNull(),
    contentBase64: text('content_base64').notNull(),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_pay_receipts_submission').on(t.submissionId)],
);

export const subscriptionApprovals = pgTable(
  'subscription_approvals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => userSubscriptions.id, { onDelete: 'cascade' }),
    submissionId: uuid('submission_id').references(() => paymentSubmissions.id, {
      onDelete: 'set null',
    }),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    decision: text('decision').notNull(),
    verificationNotes: text('verification_notes'),
    provisioningStatus: text('provisioning_status').notNull().default('pending'),
    provisioningDetail: text('provisioning_detail'),
    decidedAt: timestamp('decided_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check(
      'sub_approvals_decision_chk',
      sql`${t.decision} IN ('approved', 'rejected', 'evidence_requested')`,
    ),
    check(
      'sub_approvals_prov_chk',
      sql`${t.provisioningStatus} IN ('pending', 'provisioned', 'failed')`,
    ),
    index('idx_sub_approvals_sub').on(t.subscriptionId),
  ],
);

export const vpnEntitlements = pgTable(
  'vpn_entitlements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    sourceType: text('source_type').notNull().default('free_tier'),
    sourceId: text('source_id'),
    planId: text('plan_id').references(() => subscriptionPlans.id, { onDelete: 'set null' }),
    tierId: text('tier_id').references(() => subscriptionTiers.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('enabled'),
    maxDevices: integer('max_devices').notNull().default(1),
    maxConnections: integer('max_connections').notNull().default(1),
    bandwidthLimitMbps: integer('bandwidth_limit_mbps').notNull().default(20),
    dataQuotaGb: integer('data_quota_gb').notNull().default(5),
    usedBytesTotal: bigint('used_bytes_total', { mode: 'number' }).notNull().default(0),
    usedBytesUpload: bigint('used_bytes_upload', { mode: 'number' }).notNull().default(0),
    usedBytesDownload: bigint('used_bytes_download', { mode: 'number' }).notNull().default(0),
    bonusDataGb: integer('bonus_data_gb').notNull().default(0),
    rolloverBytes: bigint('rollover_bytes', { mode: 'number' }).notNull().default(0),
    quotaEnforcementMode: text('quota_enforcement_mode').notNull().default('hard_cap'),
    throttled: boolean('throttled').notNull().default(false),
    throttleLimitMbps: integer('throttle_limit_mbps').notNull().default(0),
    lastThresholdNotifiedPct: integer('last_threshold_notified_pct').notNull().default(0),
    usageResetAt: timestamp('usage_reset_at', { withTimezone: true }),
    unlimitedBandwidth: boolean('unlimited_bandwidth').notNull().default(false),
    unlimitedData: boolean('unlimited_data').notNull().default(false),
    priorityLevel: integer('priority_level').notNull().default(10),
    allowedServerTiersCsv: text('allowed_server_tiers_csv').notNull().default('free'),
    allowedLocationIdsJson: jsonb('allowed_location_ids_json').$type<string[]>().notNull().default([]),
    allowedProtocolsCsv: text('allowed_protocols_csv').notNull().default('wireguard'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    lastProvisionedAt: timestamp('last_provisioned_at', { withTimezone: true }),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    provisioningError: text('provisioning_error'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check(
      'vpn_entitlements_source_chk',
      sql`${t.sourceType} IN ('paid_subscription', 'free_trial', 'free_tier', 'admin_grant', 'none')`,
    ),
    check(
      'vpn_entitlements_status_chk',
      sql`${t.status} IN ('enabled', 'pending_provisioning', 'provisioning_failed', 'expired', 'suspended', 'cancelled', 'disabled')`,
    ),
  ],
);

export const dataAddonPackages = pgTable('data_addon_packages', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  extraDataGb: integer('extra_data_gb').notNull(),
  priceXaf: integer('price_xaf').notNull().default(0),
  validityDays: integer('validity_days').notNull().default(30),
  active: boolean('active').notNull().default(true),
  displayOrder: integer('display_order').notNull().default(10),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const usageSyncCheckpoints = pgTable(
  'usage_sync_checkpoints',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    peerId: uuid('peer_id').notNull().unique(),
    serverId: text('server_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subscriptionId: uuid('subscription_id'),
    lastRawRxBytes: bigint('last_raw_rx_bytes', { mode: 'number' }).notNull().default(0),
    lastRawTxBytes: bigint('last_raw_tx_bytes', { mode: 'number' }).notNull().default(0),
    cumulativeDeltaRxBytes: bigint('cumulative_delta_rx_bytes', { mode: 'number' }).notNull().default(0),
    cumulativeDeltaTxBytes: bigint('cumulative_delta_tx_bytes', { mode: 'number' }).notNull().default(0),
    lastIdempotencyKey: text('last_idempotency_key'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_usage_sync_user').on(t.userId, t.lastSyncedAt)],
);

export const subscriptionNotifications = pgTable(
  'subscription_notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    channel: text('channel').notNull().default('in_app'),
    deliveryStatus: text('delivery_status').notNull().default('delivered'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check('sub_notif_channel_chk', sql`${t.channel} IN ('in_app', 'email', 'sms')`),
    index('idx_sub_notif_user').on(t.userId, t.createdAt),
  ],
);

export const notificationConfigs = pgTable('notification_configs', {
  id: text('id').primaryKey().default('default'),
  emailEnabled: boolean('email_enabled').notNull().default(true),
  smsEnabled: boolean('sms_enabled').notNull().default(false),
  inAppEnabled: boolean('in_app_enabled').notNull().default(true),
  senderName: text('sender_name').notNull().default('QuickConnect CM Billing'),
  senderEmail: text('sender_email').notNull().default('no-reply@quickconnectcm.online'),
  smsWebhookUrl: text('sms_webhook_url').notNull().default(''),
  trialExpiringDaysBefore: integer('trial_expiring_days_before').notNull().default(2),
  subscriptionExpiringDaysBefore: integer('subscription_expiring_days_before').notNull().default(3),
  templatesJson: jsonb('templates_json').$type<Record<string, string>>().notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const fxExchangeRates = pgTable('fx_exchange_rates', {
  id: text('id').primaryKey(),
  baseCurrency: text('base_currency').notNull(),
  quoteCurrency: text('quote_currency').notNull(),
  rate: numeric('rate', { precision: 14, scale: 6 }).notNull(),
  updatedByUserId: uuid('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const subscriptionAuditLogs = pgTable(
  'subscription_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull(),
    actorRole: text('actor_role').notNull(),
    targetUserId: uuid('target_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    beforeState: jsonb('before_state'),
    afterState: jsonb('after_state'),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_sub_audit_created').on(t.createdAt),
    index('idx_sub_audit_target').on(t.targetUserId),
  ],
);

export const paymentTransactions = pgTable(
  'payment_transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    planId: text('plan_id')
      .notNull()
      .references(() => subscriptionPlans.id, { onDelete: 'restrict' }),
    providerId: text('provider_id')
      .notNull()
      .references(() => paymentProviders.id, { onDelete: 'restrict' }),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('XAF'),
    status: text('status').notNull().default('pending'),
    providerReference: text('provider_reference').notNull().unique(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check(
      'pay_tx_status_chk',
      sql`${t.status} IN ('pending', 'verified', 'failed', 'refunded')`,
    ),
    index('idx_pay_tx_user').on(t.userId, t.createdAt),
  ],
);

export const paymentWebhooks = pgTable(
  'payment_webhooks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    providerId: text('provider_id')
      .notNull()
      .references(() => paymentProviders.id, { onDelete: 'restrict' }),
    externalEventId: text('external_event_id').notNull().unique(),
    signatureValid: boolean('signature_valid').notNull().default(false),
    payload: jsonb('payload').notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_pay_webhooks_provider').on(t.providerId)],
);

export const paymentRefunds = pgTable(
  'payment_refunds',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paymentTransactionId: uuid('payment_transaction_id')
      .notNull()
      .references(() => paymentTransactions.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [check('pay_refunds_status_chk', sql`${t.status} IN ('pending', 'completed', 'rejected')`)],
);

export const promotionalCodes = pgTable('promotional_codes', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  discountPct: integer('discount_pct').notNull().default(10),
  maxRedemptions: integer('max_redemptions').notNull().default(100),
  redemptionCount: integer('redemption_count').notNull().default(0),
  active: boolean('active').notNull().default(true),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const referrals = pgTable(
  'referrals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    referrerUserId: uuid('referrer_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    referredUserId: uuid('referred_user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    rewardStatus: text('reward_status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [check('referrals_reward_chk', sql`${t.rewardStatus} IN ('pending', 'granted')`)],
);
