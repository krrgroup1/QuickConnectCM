import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { userDevices, users } from './auth.js';
import { vpnServers } from './vpn.js';

export const dataUsageRecords = pgTable(
  'data_usage_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    deviceId: uuid('device_id').references(() => userDevices.id, { onDelete: 'set null' }),
    serverId: text('server_id').references(() => vpnServers.id, { onDelete: 'set null' }),
    subscriptionId: uuid('subscription_id'),
    tier: text('tier').notNull().default('free'),
    bytesRx: bigint('bytes_rx', { mode: 'number' }).notNull().default(0),
    bytesTx: bigint('bytes_tx', { mode: 'number' }).notNull().default(0),
    controlPlaneBytes: bigint('control_plane_bytes', { mode: 'number' }).notNull().default(0),
    syncSource: text('sync_source').notNull().default('vps_agent'),
    idempotencyKey: text('idempotency_key').unique(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_data_usage_user_time').on(t.userId, t.recordedAt)],
);

export const dataUsageDaily = pgTable(
  'data_usage_daily',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    usageDate: date('usage_date').notNull(),
    bytesRx: bigint('bytes_rx', { mode: 'number' }).notNull().default(0),
    bytesTx: bigint('bytes_tx', { mode: 'number' }).notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uq_data_usage_daily_user_date').on(t.userId, t.usageDate)],
);

export const dataUsageMonthly = pgTable(
  'data_usage_monthly',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    yearMonth: text('year_month').notNull(),
    bytesRx: bigint('bytes_rx', { mode: 'number' }).notNull().default(0),
    bytesTx: bigint('bytes_tx', { mode: 'number' }).notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uq_data_usage_monthly_user_ym').on(t.userId, t.yearMonth)],
);

export const userNotifications = pgTable(
  'user_notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    category: text('category').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_user_notifications_user').on(t.userId, t.createdAt)],
);

export const notificationPreferences = pgTable('notification_preferences', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  trialReminders: boolean('trial_reminders').notNull().default(true),
  subscriptionReminders: boolean('subscription_reminders').notNull().default(true),
  dataBudgetAlerts: boolean('data_budget_alerts').notNull().default(true),
  serverAlerts: boolean('server_alerts').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const supportTickets = pgTable(
  'support_tickets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    serverId: text('server_id').references(() => vpnServers.id, { onDelete: 'set null' }),
    carrier: text('carrier').notNull().default('Unknown'),
    networkType: text('network_type').notNull().default('UNKNOWN'),
    dnsLeakDetected: boolean('dns_leak_detected').notNull().default(false),
    ipv6LeakDetected: boolean('ipv6_leak_detected').notNull().default(false),
    handshakeOk: boolean('handshake_ok').notNull().default(false),
    latencyMs: integer('latency_ms').notNull().default(-1),
    subject: text('subject').notNull(),
    status: text('status').notNull().default('open'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check('support_tickets_status_chk', sql`${t.status} IN ('open', 'in_progress', 'resolved')`),
    index('idx_support_tickets_user').on(t.userId),
  ],
);

export const supportMessages = pgTable(
  'support_messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ticketId: uuid('ticket_id')
      .notNull()
      .references(() => supportTickets.id, { onDelete: 'cascade' }),
    senderUserId: uuid('sender_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_support_messages_ticket').on(t.ticketId)],
);
