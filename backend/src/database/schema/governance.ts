import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth.js';

export const adminRoles = pgTable('admin_roles', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const adminPermissions = pgTable(
  'admin_permissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    roleId: text('role_id')
      .notNull()
      .references(() => adminRoles.id, { onDelete: 'cascade' }),
    permissionKey: text('permission_key').notNull(),
  },
  (t) => [uniqueIndex('uq_admin_role_perm').on(t.roleId, t.permissionKey)],
);

export const adminUsers = pgTable('admin_users', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  roleId: text('role_id')
    .notNull()
    .references(() => adminRoles.id, { onDelete: 'restrict' }),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const adminAuditLogs = pgTable(
  'admin_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    detail: jsonb('detail').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_admin_audit_created').on(t.createdAt)],
);

export const appSettings = pgTable('app_settings', {
  id: text('id').primaryKey().default('default'),
  apiDomain: text('api_domain').notNull().default('https://quickconnectcm.online/api'),
  supportedCurrencies: text('supported_currencies').notNull().default('XAF,USD,EUR'),
  trialDurationDays: integer('trial_duration_days').notNull().default(7),
  minTrialEligibilityMb: integer('min_trial_eligibility_mb').notNull().default(0),
  trialsEnabled: boolean('trials_enabled').notNull().default(true),
  trialTierId: text('trial_tier_id').notNull().default('tier_advanced'),
  trialMaxDevices: integer('trial_max_devices').notNull().default(2),
  trialDataQuotaGb: integer('trial_data_quota_gb').notNull().default(25),
  trialBandwidthMbps: integer('trial_bandwidth_mbps').notNull().default(150),
  trialFeaturesCsv: text('trial_features_csv')
    .notNull()
    .default('full_locations,priority_routing,leak_protection'),
  trialEnforceDeviceFingerprint: boolean('trial_enforce_device_fingerprint').notNull().default(true),
  trialExpiringNoticeHours: integer('trial_expiring_notice_hours').notNull().default(48),
  maintenanceMode: boolean('maintenance_mode').notNull().default(false),
  maintenanceMessage: text('maintenance_message').default(''),
  minAndroidVersion: text('min_android_version').notNull().default('1.0.0'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const vpnSettings = pgTable('vpn_settings', {
  id: text('id').primaryKey().default('default'),
  defaultMtu: integer('default_mtu').notNull().default(1280),
  keepaliveSeconds: integer('keepalive_seconds').notNull().default(25),
  handshakeTimeoutMs: integer('handshake_timeout_ms').notNull().default(5000),
  healthCheckTimeoutMs: integer('health_check_timeout_ms').notNull().default(3000),
  retryBackoffCsv: text('retry_backoff_csv').notNull().default('1000,2000,4000,8000'),
  allowAltUdp443: boolean('allow_alt_udp_443').notNull().default(true),
  endpointSelectionPolicy: text('endpoint_selection_policy').notNull().default('lowest_latency'),
  autoFailoverEnabled: boolean('auto_failover_enabled').notNull().default(true),
  connectionTimeoutMs: integer('connection_timeout_ms').notNull().default(8000),
  maxReconnectAttempts: integer('max_reconnect_attempts').notNull().default(5),
  networkChangeDetection: boolean('network_change_detection').notNull().default(true),
  udpConnectivityCheck: boolean('udp_connectivity_check').notNull().default(true),
  dataSaverDefaultEnabled: boolean('data_saver_default_enabled').notNull().default(true),
  saverKeepaliveSeconds: integer('saver_keepalive_seconds').notNull().default(60),
  saverMtu: integer('saver_mtu').notNull().default(1280),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const carrierSettings = pgTable('carrier_settings', {
  id: text('id').primaryKey(),
  carrierName: text('carrier_name').notNull(),
  mcc: text('mcc').notNull(),
  mnc: text('mnc').notNull(),
  recommendedMtu: integer('recommended_mtu').notNull().default(1280),
  recommendedKeepaliveSec: integer('recommended_keepalive_sec').notNull().default(25),
  apnHintsCsv: text('apn_hints_csv').notNull().default('internet'),
  enabled: boolean('enabled').notNull().default(true),
});

export const dnsSettings = pgTable('dns_settings', {
  id: text('id').primaryKey().default('default'),
  primaryDns: text('primary_dns').notNull().default('1.1.1.1'),
  secondaryDns: text('secondary_dns').notNull().default('9.9.9.9'),
  dohEnabled: boolean('doh_enabled').notNull().default(true),
  dohEndpoint: text('doh_endpoint').notNull().default('https://cloudflare-dns.com/dns-query'),
  ipv6DnsEnabled: boolean('ipv6_dns_enabled').notNull().default(true),
  blockAdsTrackersEnabled: boolean('block_ads_trackers_enabled').notNull().default(true),
  adblockDnsPrimary: text('adblock_dns_primary').notNull().default('94.140.14.14'),
  adblockDnsSecondary: text('adblock_dns_secondary').notNull().default('94.140.15.15'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const dataPolicies = pgTable('data_policies', {
  id: text('id').primaryKey().default('default'),
  freeTierBandwidthMbps: integer('free_tier_bandwidth_mbps').notNull().default(20),
  freeTierMonthlyQuotaGb: integer('free_tier_monthly_quota_gb').notNull().default(5),
  defaultPackageQuotaGb: integer('default_package_quota_gb').notNull().default(500),
  usageWarningThresholdsCsv: text('usage_warning_thresholds_csv').notNull().default('75,90,100'),
  fairUseDailyCapGb: integer('fair_use_daily_cap_gb').notNull().default(50),
  throttleSpeedMbps: integer('throttle_speed_mbps').notNull().default(2),
  defaultRolloverEnabled: boolean('default_rollover_enabled').notNull().default(false),
  usageResetPeriod: text('usage_reset_period').notNull().default('billing_cycle'),
  extraDataEnabled: boolean('extra_data_enabled').notNull().default(true),
  defaultWarningBudgetMb: integer('default_warning_budget_mb').notNull().default(50),
  defaultSpeedtestCapKb: integer('default_speedtest_cap_kb').notNull().default(1024),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const systemEvents = pgTable(
  'system_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    severity: text('severity').notNull().default('info'),
    component: text('component').notNull(),
    message: text('message').notNull(),
    metadata: jsonb('metadata').default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_system_events_created').on(t.createdAt)],
);

export const securityEvents = pgTable(
  'security_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    eventType: text('event_type').notNull(),
    ipAddress: text('ip_address'),
    detail: text('detail').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_security_events_created').on(t.createdAt)],
);

export const apiRateLimits = pgTable(
  'api_rate_limits',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    rateKey: text('rate_key').notNull().unique(),
    hitCount: integer('hit_count').notNull().default(1),
    windowResetAt: timestamp('window_reset_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_api_rate_limits_reset').on(t.windowResetAt)],
);

export const runtimePlatformConfigs = pgTable('runtime_platform_configs', {
  id: text('id').primaryKey().default('default'),
  appUrl: text('app_url').notNull().default('https://quickconnectcm.online'),
  apiDomain: text('api_domain').notNull().default('https://quickconnectcm.online/api'),
  secondaryAppUrl: text('secondary_app_url')
    .notNull()
    .default('https://quick-connect-cm-bmqv.vercel.app'),
  secondaryApiDomain: text('secondary_api_domain')
    .notNull()
    .default('https://quick-connect-cm-bmqv.vercel.app/api'),
  androidPackageName: text('android_package_name').notNull().default('com.quickconnect.cm'),
  androidSha256CertFingerprint: text('android_sha256_cert_fingerprint').notNull().default(''),
  databaseUrlEncrypted: text('database_url_encrypted').notNull().default(''),
  databaseUrlUnpooledEncrypted: text('database_url_unpooled_encrypted').notNull().default(''),
  jwtAccessSecretEncrypted: text('jwt_access_secret_encrypted').notNull().default(''),
  jwtRefreshSecretEncrypted: text('jwt_refresh_secret_encrypted').notNull().default(''),
  passwordResetSecretEncrypted: text('password_reset_secret_encrypted').notNull().default(''),
  wgAgentSharedSecretEncrypted: text('wg_agent_shared_secret_encrypted').notNull().default(''),
  smtpHost: text('smtp_host').notNull().default(''),
  smtpPort: integer('smtp_port').notNull().default(587),
  smtpUser: text('smtp_user').notNull().default(''),
  smtpFrom: text('smtp_from')
    .notNull()
    .default('QC VPN <no-reply@quickconnectcm.online>'),
  smtpPasswordEncrypted: text('smtp_password_encrypted').notNull().default(''),
  resendApiKeyEncrypted: text('resend_api_key_encrypted').notNull().default(''),
  updatedByUserId: uuid('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

