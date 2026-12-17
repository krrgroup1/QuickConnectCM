import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Ban, Code2, RefreshCw, UserCheck, UserX } from 'lucide-react';
import {
  adminRevokeDeveloperKeyApi,
  fetchAdminDeveloperOverview,
  updateUserAccountStatus,
} from '../lib/apiClient';
import { DataAllowanceAdminSection } from './billing/DataAllowanceAdminSection';
import { PlansAndTiersSection } from './billing/PlansAndTiersSection';
import { TrialAndPaymentsConfigSection } from './billing/TrialAndPaymentsConfigSection';
import { VerificationAndLifecycleSection } from './billing/VerificationAndLifecycleSection';
import type {
  ActiveSubscriptionRow,
  AdminDeveloperOverviewResponse,
  AdminUserRow,
  GlobalSettingsBundle,
  PaymentMethodRow,
  PaymentProviderRow,
  PaymentRecord,
  PaymentSubmissionRow,
  SubscriptionPlan,
  SubscriptionTier,
  TrialRow,
  VpnLocation,
} from '../types/vpn';

interface UsersAndBillingPanelProps {
  currentUserRole: string;
  users: AdminUserRow[];
  plans: SubscriptionPlan[];
  tiers: SubscriptionTier[];
  locations: VpnLocation[];
  payments: PaymentRecord[];
  paymentSubmissions: PaymentSubmissionRow[];
  paymentMethods: PaymentMethodRow[];
  providers: PaymentProviderRow[];
  activeSubscriptions: ActiveSubscriptionRow[];
  trials: TrialRow[];
  settings?: GlobalSettingsBundle;
  onRefresh: () => Promise<void>;
}

type BillingSection =
  | 'verification'
  | 'plans'
  | 'usage'
  | 'trials'
  | 'payment_methods'
  | 'subscriptions'
  | 'entitlements'
  | 'developer_api'
  | 'reports'
  | 'users';

export const UsersAndBillingPanel: React.FC<UsersAndBillingPanelProps> = ({
  currentUserRole,
  users,
  plans,
  tiers,
  locations,
  paymentSubmissions,
  paymentMethods,
  activeSubscriptions,
  trials,
  settings,
  onRefresh,
}) => {
  const pendingCount = paymentSubmissions.filter(
    (s) => s.status === 'pending' || s.status === 'under_review' || s.status === 'additional_evidence_requested',
  ).length;

  const [section, setSection] = useState<BillingSection>(
    pendingCount > 0 ? 'verification' : 'plans',
  );
  const [search, setSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [devOverview, setDevOverview] = useState<AdminDeveloperOverviewResponse | null>(null);
  const [devLoading, setDevLoading] = useState(false);

  const isSuperAdmin = currentUserRole === 'super_admin';

  const loadDevOverview = useCallback(async () => {
    setDevLoading(true);
    try {
      const res = await fetchAdminDeveloperOverview();
      setDevOverview(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Developer API overview');
    } finally {
      setDevLoading(false);
    }
  }, []);

  useEffect(() => {
    if (section === 'developer_api') {
      void loadDevOverview();
    }
  }, [section, loadDevOverview]);

  const subByUser = useMemo(() => {
    const map = new Map<string, ActiveSubscriptionRow>();
    for (const s of activeSubscriptions) {
      map.set(s.userId, s);
    }
    return map;
  }, [activeSubscriptions]);

  const trialByUser = useMemo(() => {
    const map = new Map<string, TrialRow>();
    for (const t of trials) {
      map.set(t.userId, t);
    }
    return map;
  }, [trials]);

  const planById = useMemo(() => {
    const map = new Map<string, SubscriptionPlan>();
    for (const p of plans) {
      map.set(p.id, p);
    }
    return map;
  }, [plans]);

  const filteredUsers = users.filter((u) => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      u.email.toLowerCase().includes(q) ||
      (u.displayName || '').toLowerCase().includes(q) ||
      (u.carrierHint || '').toLowerCase().includes(q)
    );
  });

  const handleToggleSuspend = async (user: AdminUserRow) => {
    setErrorMsg(null);
    const nextStatus = user.accountStatus === 'active' ? 'suspended' : 'active';
    try {
      await updateUserAccountStatus(user.id, nextStatus);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update user status');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-zinc-800/80 pb-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              Subscriptions, Manual Payments & Entitlements
            </h1>
            <p className="text-sm text-zinc-400">
              Super Admin billing control plane: configurable plans & tiers, 7-day trials, manual MTN MoMo / Orange Money / international approvals, and real VPN enforcement.
            </p>
          </div>
          {!isSuperAdmin && (
            <span className="text-xs font-mono text-amber-400">
              READ-ONLY (SUPER ADMIN REQUIRED FOR MUTATIONS)
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#12161C] border border-zinc-800 rounded-lg self-start">
          {(
            [
              ['verification', `Verification Queue${pendingCount > 0 ? ` (${pendingCount})` : ''}`],
              ['plans', 'Plans & Tiers'],
              ['usage', '500 GB & Data Usage'],
              ['trials', '7-Day Free Trial'],
              ['payment_methods', 'Payment Methods & FX'],
              ['subscriptions', 'Subscriptions'],
              ['entitlements', 'VPN Entitlements'],
              ['developer_api', 'Developer API Keys'],
              ['reports', 'Reports & Analytics'],
              ['users', 'Accounts'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSection(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                section === key ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-4 py-3 rounded-lg text-sm">
          {errorMsg}
        </div>
      )}

      {section === 'plans' && (
        <PlansAndTiersSection
          plans={plans}
          tiers={tiers}
          locations={locations}
          isSuperAdmin={isSuperAdmin}
          onRefresh={onRefresh}
        />
      )}

      {section === 'usage' && (
        <DataAllowanceAdminSection
          settings={
            settings || {
              app: null,
              vpn: null,
              dns: null,
              dataPolicies: null,
            }
          }
          isSuperAdmin={isSuperAdmin}
          onRefresh={onRefresh}
        />
      )}

      {(section === 'trials' || section === 'payment_methods') && (
        <TrialAndPaymentsConfigSection
          mode={section}
          tiers={tiers}
          trials={trials}
          users={users}
          paymentMethods={paymentMethods}
          isSuperAdmin={isSuperAdmin}
          onRefresh={onRefresh}
        />
      )}

      {(section === 'verification' ||
        section === 'subscriptions' ||
        section === 'entitlements' ||
        section === 'reports') && (
        <VerificationAndLifecycleSection
          mode={section}
          users={users}
          plans={plans}
          paymentMethods={paymentMethods}
          isSuperAdmin={isSuperAdmin}
          onRefresh={onRefresh}
        />
      )}

      {section === 'developer_api' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Code2 className="w-4 h-4 text-[#F97316]" /> Developer API Keys, Projects &amp; Gateway Activity
            </div>
            <button
              type="button"
              onClick={() => void loadDevOverview()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-800 text-xs text-zinc-300 hover:border-zinc-700"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>

          {devLoading && !devOverview ? (
            <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-8 text-xs text-zinc-400">
              Loading Developer API platform state...
            </div>
          ) : devOverview ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                <div className="bg-[#12161C] border border-zinc-800 rounded-xl p-4">
                  <div className="text-zinc-500">Developer Entitlements</div>
                  <div className="text-xl text-white mt-1">{devOverview.entitlements.length}</div>
                </div>
                <div className="bg-[#12161C] border border-zinc-800 rounded-xl p-4">
                  <div className="text-zinc-500">Client Projects</div>
                  <div className="text-xl text-white mt-1">{devOverview.projects.length}</div>
                </div>
                <div className="bg-[#12161C] border border-zinc-800 rounded-xl p-4">
                  <div className="text-zinc-500">Active API Keys</div>
                  <div className="text-xl text-emerald-400 mt-1">
                    {devOverview.keys.filter((k) => k.status === 'active').length}
                  </div>
                </div>
                <div className="bg-[#12161C] border border-zinc-800 rounded-xl p-4">
                  <div className="text-zinc-500">Paused (Expired) Keys</div>
                  <div className="text-xl text-amber-400 mt-1">
                    {devOverview.keys.filter((k) => k.status === 'paused_expired').length}
                  </div>
                </div>
              </div>

              <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-zinc-800/80 text-sm font-semibold text-white">
                  Issued Developer API Keys ({devOverview.keys.length})
                </div>
                {devOverview.keys.length === 0 ? (
                  <div className="p-8 text-center text-xs text-zinc-400">
                    No developer API keys issued yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-zinc-800 text-zinc-400 bg-zinc-900/40">
                          <th className="py-2.5 px-4">Key &amp; Prefix</th>
                          <th className="py-2.5 px-4">Developer</th>
                          <th className="py-2.5 px-4">Status</th>
                          <th className="py-2.5 px-4 text-right">Requests</th>
                          {isSuperAdmin && <th className="py-2.5 px-4 text-right">Control</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/60 font-mono">
                        {devOverview.keys.map((k) => (
                          <tr key={k.id}>
                            <td className="py-2.5 px-4">
                              <div className="font-sans font-medium text-white">{k.name}</div>
                              <div className="text-zinc-500">{k.maskedSecretKey}</div>
                            </td>
                            <td className="py-2.5 px-4 text-zinc-300">
                              {k.userEmail || k.userId}
                            </td>
                            <td className="py-2.5 px-4 uppercase">
                              <span
                                className={
                                  k.status === 'active'
                                    ? 'text-emerald-400'
                                    : k.status === 'paused_expired'
                                    ? 'text-amber-400'
                                    : 'text-red-400'
                                }
                              >
                                {k.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right text-zinc-300">
                              {k.requestCount.toLocaleString()}
                            </td>
                            {isSuperAdmin && (
                              <td className="py-2.5 px-4 text-right">
                                {k.status !== 'revoked' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void adminRevokeDeveloperKeyApi(
                                        k.id,
                                        'Revoked by Super Admin in Governance Console',
                                      )
                                        .then(loadDevOverview)
                                        .catch((e) => setErrorMsg(e.message))
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-800 text-red-400 hover:border-red-700 font-sans"
                                  >
                                    <Ban className="w-3 h-3" /> Revoke
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      )}

      {section === 'users' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row justify-between gap-3">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search email, name, or carrier..."
              className="bg-[#12161C] border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F97316] sm:w-80"
            />
          </div>

          <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
            {filteredUsers.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-400">
                No accounts found. Subscribers register via Subscriber Portal or Android app.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-zinc-800 text-xs text-zinc-400 bg-zinc-900/40">
                      <th className="py-3 px-4 font-medium">Account</th>
                      <th className="py-3 px-4 font-medium">Role / Carrier</th>
                      <th className="py-3 px-4 font-medium">Status & Entitlement</th>
                      <th className="py-3 px-4 font-medium text-right">Trial Days</th>
                      <th className="py-3 px-4 font-medium text-right">Control</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {filteredUsers.map((acc) => {
                      const sub = subByUser.get(acc.id);
                      const trial = trialByUser.get(acc.id);
                      const trialDaysLeft = trial
                        ? Math.max(
                            0,
                            Math.ceil((new Date(trial.expiresAt).getTime() - Date.now()) / 86_400_000),
                          )
                        : 0;
                      const entitlementLabel = sub
                        ? `PAID (${planById.get(sub.planId)?.name || sub.planId})`
                        : trial && trial.status === 'active' && trialDaysLeft > 0
                        ? `${trial.durationDays || 7}-DAY TRIAL`
                        : 'FREE TIER';

                      return (
                        <tr key={acc.id} className="hover:bg-zinc-900/30">
                          <td className="py-3 px-4">
                            <div className="font-medium text-white">
                              {acc.displayName || 'Unnamed User'}
                            </div>
                            <div className="text-xs text-zinc-400">{acc.email}</div>
                          </td>
                          <td className="py-3 px-4 text-xs text-zinc-300">
                            <div className="font-mono uppercase">{acc.role}</div>
                            <div className="text-zinc-500">{acc.carrierHint || 'Unassigned'}</div>
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <span
                              className={
                                acc.accountStatus === 'suspended'
                                  ? 'text-red-400 font-medium'
                                  : 'text-emerald-400 font-medium'
                              }
                            >
                              {acc.accountStatus.toUpperCase()}
                            </span>{' '}
                            <span className="text-zinc-500">·</span>{' '}
                            <span className="text-zinc-300 uppercase">{entitlementLabel}</span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-zinc-300">
                            {trial && trial.status === 'active' && trialDaysLeft > 0
                              ? `${trialDaysLeft}d`
                              : '—'}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleToggleSuspend(acc)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs ${
                                acc.accountStatus === 'active'
                                  ? 'border-zinc-800 text-red-400 hover:border-red-700'
                                  : 'border-zinc-800 text-emerald-400 hover:border-emerald-700'
                              }`}
                            >
                              {acc.accountStatus === 'active' ? (
                                <>
                                  <UserX className="w-3.5 h-3.5" /> Suspend
                                </>
                              ) : (
                                <>
                                  <UserCheck className="w-3.5 h-3.5" /> Restore
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
