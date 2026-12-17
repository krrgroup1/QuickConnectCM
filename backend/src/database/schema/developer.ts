import { sql } from 'drizzle-orm';
import {
  check,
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
import { subscriptionPlans, userSubscriptions } from './billing.js';
import { wireguardPeers } from './vpn.js';

export const developerApiEntitlements = pgTable(
  'developer_api_entitlements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    subscriptionId: uuid('subscription_id').references(() => userSubscriptions.id, {
      onDelete: 'set null',
    }),
    planId: text('plan_id').references(() => subscriptionPlans.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('inactive'),
    maxProjects: integer('max_projects').notNull().default(0),
    maxApiKeys: integer('max_api_keys').notNull().default(0),
    monthlyRequestLimit: integer('monthly_request_limit').notNull().default(0),
    monthlyRequestsUsed: integer('monthly_requests_used').notNull().default(0),
    rateLimitPerMin: integer('rate_limit_per_min').notNull().default(60),
    allowedScopesCsv: text('allowed_scopes_csv').notNull().default(''),
    usageResetAt: timestamp('usage_reset_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check(
      'dev_entitlements_status_chk',
      sql`${t.status} IN ('enabled', 'expired', 'suspended', 'inactive')`,
    ),
  ],
);

export const developerProjects = pgTable(
  'developer_projects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description').notNull().default(''),
    clientId: text('client_id').notNull().unique(),
    webhookSecretEncrypted: text('webhook_secret_encrypted').notNull().default(''),
    webhookUrl: text('webhook_url').notNull().default(''),
    allowedOriginsJson: jsonb('allowed_origins_json').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check(
      'dev_projects_status_chk',
      sql`${t.status} IN ('active', 'paused_expired', 'disabled')`,
    ),
    uniqueIndex('uq_dev_project_user_slug').on(t.userId, t.slug),
    index('idx_dev_projects_user').on(t.userId),
  ],
);

export const developerApiKeys = pgTable(
  'developer_api_keys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => developerProjects.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    environment: text('environment').notNull().default('live'),
    publicKeyId: text('public_key_id').notNull().unique(),
    keyPrefix: text('key_prefix').notNull(),
    secretHash: text('secret_hash').notNull().unique(),
    signingSecretEncrypted: text('signing_secret_encrypted').notNull().default(''),
    scopesJson: jsonb('scopes_json').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('active'),
    pausedReason: text('paused_reason'),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    requestCount: integer('request_count').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check('dev_keys_env_chk', sql`${t.environment} IN ('live', 'sandbox')`),
    check('dev_keys_status_chk', sql`${t.status} IN ('active', 'paused_expired', 'revoked')`),
    index('idx_dev_keys_user').on(t.userId, t.status),
    index('idx_dev_keys_prefix').on(t.keyPrefix),
  ],
);

export const developerApiPeers = pgTable(
  'developer_api_peers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => developerProjects.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    peerId: uuid('peer_id')
      .notNull()
      .unique()
      .references(() => wireguardPeers.id, { onDelete: 'cascade' }),
    externalUserId: text('external_user_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_dev_peers_project').on(t.projectId)],
);

export const developerApiUsageLogs = pgTable(
  'developer_api_usage_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => developerProjects.id, { onDelete: 'cascade' }),
    apiKeyId: uuid('api_key_id').references(() => developerApiKeys.id, { onDelete: 'set null' }),
    endpoint: text('endpoint').notNull(),
    method: text('method').notNull(),
    statusCode: integer('status_code').notNull(),
    latencyMs: integer('latency_ms').notNull().default(0),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_dev_usage_user_time').on(t.userId, t.createdAt)],
);
