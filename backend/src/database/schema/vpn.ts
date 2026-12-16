import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  inet,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { userDevices, users } from './auth.js';

export const vpnServerRegions = pgTable('vpn_server_regions', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  displayOrder: integer('display_order').notNull().default(100),
  enabled: boolean('enabled').notNull().default(true),
});

export const vpnServerLocations = pgTable(
  'vpn_server_locations',
  {
    id: text('id').primaryKey(),
    regionId: text('region_id')
      .notNull()
      .references(() => vpnServerRegions.id, { onDelete: 'restrict' }),
    country: text('country').notNull(),
    countryCode: text('country_code').notNull(),
    city: text('city').notNull(),
    isPlannedTarget: boolean('is_planned_target').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_vpn_locations_region').on(t.regionId)],
);

export const vpnServers = pgTable(
  'vpn_servers',
  {
    id: text('id').primaryKey(),
    locationId: text('location_id')
      .notNull()
      .references(() => vpnServerLocations.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    tier: text('tier').notNull().default('free'),
    endpointHost: text('endpoint_host').notNull(),
    udpPort: integer('udp_port').notNull().default(51820),
    altUdpPort: integer('alt_udp_port').default(443),
    managementUrl: text('management_url'),
    serverPublicKey: text('server_public_key').notNull(),
    subnetCidr: text('subnet_cidr').notNull().default('10.8.0.0/24'),
    capacity: integer('capacity').notNull().default(250),
    bandwidthPolicyMbps: integer('bandwidth_policy_mbps').notNull().default(100),
    priority: integer('priority').notNull().default(100),
    mtu: integer('mtu').notNull().default(1280),
    persistentKeepalive: integer('persistent_keepalive').notNull().default(25),
    status: text('status').notNull().default('unverified'),
    isRecommended: boolean('is_recommended').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check('vpn_servers_tier_chk', sql`${t.tier} IN ('free', 'premium')`),
    check(
      'vpn_servers_status_chk',
      sql`${t.status} IN ('online', 'offline', 'maintenance', 'unverified')`,
    ),
    index('idx_vpn_servers_status_tier').on(t.status, t.tier),
  ],
);

export const vpnServerHealth = pgTable(
  'vpn_server_health',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    serverId: text('server_id')
      .notNull()
      .references(() => vpnServers.id, { onDelete: 'cascade' }),
    reachable: boolean('reachable').notNull().default(false),
    latencyMs: integer('latency_ms').notNull().default(-1),
    packetLossPct: numeric('packet_loss_pct', { precision: 5, scale: 2 }).default('0'),
    cpuUsagePct: numeric('cpu_usage_pct', { precision: 5, scale: 2 }),
    memoryUsagePct: numeric('memory_usage_pct', { precision: 5, scale: 2 }),
    activePeersCount: integer('active_peers_count').notNull().default(0),
    bandwidthUtilizationMbps: numeric('bandwidth_utilization_mbps', { precision: 8, scale: 2 }),
    probeMessage: text('probe_message'),
    checkedAt: timestamp('checked_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_vpn_server_health_srv_time').on(t.serverId, t.checkedAt)],
);

export const vpnServerMaintenance = pgTable(
  'vpn_server_maintenance',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    serverId: text('server_id')
      .notNull()
      .references(() => vpnServers.id, { onDelete: 'cascade' }),
    reason: text('reason').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_vpn_server_maint_srv').on(t.serverId)],
);

export const wireguardPeers = pgTable(
  'wireguard_peers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => userDevices.id, { onDelete: 'cascade' }),
    serverId: text('server_id')
      .notNull()
      .references(() => vpnServers.id, { onDelete: 'cascade' }),
    // Client Curve25519 public key ONLY (private keys are never transmitted or stored in Neon)
    clientPublicKey: text('client_public_key').notNull(),
    assignedIp: inet('assigned_ip').notNull(),
    status: text('status').notNull().default('active'),
    lastHandshakeAt: timestamp('last_handshake_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check('wg_peers_status_chk', sql`${t.status} IN ('active', 'revoked')`),
    uniqueIndex('uq_wg_peer_server_ip').on(t.serverId, t.assignedIp),
    uniqueIndex('uq_wg_peer_server_pubkey').on(t.serverId, t.clientPublicKey),
    index('idx_wg_peers_user').on(t.userId),
  ],
);

export const wireguardPeerAllocations = pgTable(
  'wireguard_peer_allocations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    peerId: uuid('peer_id')
      .notNull()
      .references(() => wireguardPeers.id, { onDelete: 'cascade' }),
    serverId: text('server_id')
      .notNull()
      .references(() => vpnServers.id, { onDelete: 'cascade' }),
    assignedIp: inet('assigned_ip').notNull(),
    allocatedAt: timestamp('allocated_at', { withTimezone: true }).defaultNow().notNull(),
    releasedAt: timestamp('released_at', { withTimezone: true }),
  },
  (t) => [index('idx_wg_alloc_peer').on(t.peerId)],
);

export const wireguardPeerEvents = pgTable(
  'wireguard_peer_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    peerId: uuid('peer_id')
      .notNull()
      .references(() => wireguardPeers.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    detail: text('detail'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_wg_peer_events_peer').on(t.peerId)],
);

export const vpnSessions = pgTable(
  'vpn_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    peerId: uuid('peer_id')
      .notNull()
      .references(() => wireguardPeers.id, { onDelete: 'cascade' }),
    serverId: text('server_id')
      .notNull()
      .references(() => vpnServers.id, { onDelete: 'cascade' }),
    carrierName: text('carrier_name'),
    networkType: text('network_type'),
    status: text('status').notNull().default('connected'),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (t) => [
    check(
      'vpn_sessions_status_chk',
      sql`${t.status} IN ('connected', 'reconnecting', 'disconnected', 'failed')`,
    ),
    index('idx_vpn_sessions_user').on(t.userId),
  ],
);

export const vpnConnectionEvents = pgTable(
  'vpn_connection_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => vpnSessions.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    carrierName: text('carrier_name'),
    networkType: text('network_type'),
    latencyMs: integer('latency_ms'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_vpn_conn_events_session').on(t.sessionId)],
);

export const vpnSessionStatistics = pgTable(
  'vpn_session_statistics',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .unique()
      .references(() => vpnSessions.id, { onDelete: 'cascade' }),
    bytesRx: bigint('bytes_rx', { mode: 'number' }).notNull().default(0),
    bytesTx: bigint('bytes_tx', { mode: 'number' }).notNull().default(0),
    handoverCount: integer('handover_count').notNull().default(0),
    avgLatencyMs: integer('avg_latency_ms'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
);
