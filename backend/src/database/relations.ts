import { relations } from 'drizzle-orm';
import {
  refreshTokens,
  userDevices,
  userProfiles,
  users,
  userSessions,
  userVerifications,
} from './schema/auth.js';
import {
  paymentMethods,
  paymentReceipts,
  paymentSubmissions,
  paymentTransactions,
  premiumTrials,
  subscriptionApprovals,
  subscriptionNotifications,
  subscriptionPlans,
  subscriptionTiers,
  userSubscriptions,
  vpnEntitlements,
} from './schema/billing.js';
import {
  vpnServerHealth,
  vpnServerLocations,
  vpnServerRegions,
  vpnServers,
  vpnSessions,
  wireguardPeers,
} from './schema/vpn.js';

export const usersRelations = relations(users, ({ one, many }) => ({
  profile: one(userProfiles, { fields: [users.id], references: [userProfiles.userId] }),
  devices: many(userDevices),
  sessions: many(userSessions),
  refreshTokens: many(refreshTokens),
  verifications: many(userVerifications),
  peers: many(wireguardPeers),
  subscriptions: many(userSubscriptions),
  trial: one(premiumTrials, { fields: [users.id], references: [premiumTrials.userId] }),
  entitlement: one(vpnEntitlements, { fields: [users.id], references: [vpnEntitlements.userId] }),
  payments: many(paymentTransactions),
  paymentSubmissions: many(paymentSubmissions),
  notifications: many(subscriptionNotifications),
}));

export const vpnServerRegionsRelations = relations(vpnServerRegions, ({ many }) => ({
  locations: many(vpnServerLocations),
}));

export const vpnServerLocationsRelations = relations(vpnServerLocations, ({ one, many }) => ({
  region: one(vpnServerRegions, {
    fields: [vpnServerLocations.regionId],
    references: [vpnServerRegions.id],
  }),
  servers: many(vpnServers),
}));

export const vpnServersRelations = relations(vpnServers, ({ one, many }) => ({
  location: one(vpnServerLocations, {
    fields: [vpnServers.locationId],
    references: [vpnServerLocations.id],
  }),
  healthChecks: many(vpnServerHealth),
  peers: many(wireguardPeers),
  sessions: many(vpnSessions),
}));

export const subscriptionTiersRelations = relations(subscriptionTiers, ({ many }) => ({
  plans: many(subscriptionPlans),
}));

export const subscriptionPlansRelations = relations(subscriptionPlans, ({ one, many }) => ({
  tier: one(subscriptionTiers, {
    fields: [subscriptionPlans.tierId],
    references: [subscriptionTiers.id],
  }),
  subscriptions: many(userSubscriptions),
  submissions: many(paymentSubmissions),
}));

export const paymentSubmissionsRelations = relations(paymentSubmissions, ({ one, many }) => ({
  user: one(users, { fields: [paymentSubmissions.userId], references: [users.id] }),
  plan: one(subscriptionPlans, {
    fields: [paymentSubmissions.planId],
    references: [subscriptionPlans.id],
  }),
  paymentMethod: one(paymentMethods, {
    fields: [paymentSubmissions.paymentMethodId],
    references: [paymentMethods.id],
  }),
  receipts: many(paymentReceipts),
  approvals: many(subscriptionApprovals),
}));

export const paymentReceiptsRelations = relations(paymentReceipts, ({ one }) => ({
  submission: one(paymentSubmissions, {
    fields: [paymentReceipts.submissionId],
    references: [paymentSubmissions.id],
  }),
}));
