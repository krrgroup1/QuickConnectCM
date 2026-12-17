import React, { useState } from 'react';
import { Archive, Edit3, Layers, Plus, Trash2 } from 'lucide-react';
import {
  createAdminPlan,
  createAdminTier,
  deleteAdminPlan,
  deleteAdminTier,
  updateAdminTier,
  updatePlanStatus,
  updateSubscriptionPlan,
} from '../../lib/apiClient';
import type {
  BillingPeriod,
  PlanCategory,
  PlanVisibility,
  ServiceStandard,
  SubscriptionPlan,
  SubscriptionTier,
  VpnLocation,
} from '../../types/vpn';

interface PlansAndTiersSectionProps {
  plans: SubscriptionPlan[];
  tiers: SubscriptionTier[];
  locations: VpnLocation[];
  isSuperAdmin: boolean;
  onRefresh: () => Promise<void>;
}

export const PlansAndTiersSection: React.FC<PlansAndTiersSectionProps> = ({
  plans,
  tiers,
  locations,
  isSuperAdmin,
  onRefresh,
}) => {
  const [subTab, setSubTab] = useState<'plans' | 'tiers'>('plans');
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlan | null>(null);
  const [creatingPlan, setCreatingPlan] = useState(false);
  const [editingTier, setEditingTier] = useState<SubscriptionTier | null>(null);
  const [creatingTier, setCreatingTier] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const tierMap = new Map(tiers.map((t) => [t.id, t]));

  const blankPlan = (): SubscriptionPlan => ({
    id: '',
    code: '',
    name: '',
    description: '',
    billingPeriod: 'monthly',
    tierId: tiers[2]?.id || tiers[0]?.id || 'tier_advanced',
    priceXaf: 2500,
    priceUsdCents: null,
    priceEurCents: null,
    promotionalPriceXaf: null,
    promotionalLabel: null,
    promotionalEndsAt: null,
    currency: 'XAF',
    durationDays: 30,
    dataQuotaGb: 150,
    dailyQuotaGb: 0,
    throttleOnQuotaMbps: 0,
    rolloverEnabled: false,
    maxDevices: 3,
    maxSimultaneousConnections: 3,
    bandwidthLimitMbps: 200,
    unlimitedBandwidth: false,
    unlimitedData: false,
    priorityRouting: true,
    priorityLevel: 65,
    allowedLocationIdsJson: [],
    allowedProtocolsCsv: 'wireguard',
    allowedServerTiersCsv: 'free,premium',
    featuresJson: ['Priority WireGuard routing', 'Cameroon carrier failover'],
    supportLevel: 'standard',
    visibility: 'public',
    planCategory: 'vpn_consumer',
    apiMaxProjects: 0,
    apiMaxKeys: 0,
    apiMonthlyRequestLimit: 0,
    apiRateLimitPerMin: 0,
    apiAllowedScopesCsv: '',
    trialEligible: true,
    autoExpire: true,
    archived: false,
    displayOrder: plans.length + 1,
    active: true,
  });

  const blankTier = (): SubscriptionTier => ({
    id: '',
    slug: '',
    name: '',
    serviceStandard: 'High',
    tierRank: tiers.length + 1,
    maxBandwidthMbps: 200,
    serverPriority: 70,
    connectionCapacity: 3,
    maxDevices: 3,
    allowedServerTiersCsv: 'free,premium',
    allowedLocationIdsJson: [],
    allowedProtocolsCsv: 'wireguard',
    networkAllocation: 'prioritized',
    congestionPolicy: 'priority_bypass',
    featuresJson: [],
    active: true,
    displayOrder: tiers.length + 1,
    updatedAt: new Date().toISOString(),
  });

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan) return;
    setErrorMsg(null);
    setSaving(true);
    try {
      const payload = {
        ...editingPlan,
        code: editingPlan.code.trim().toLowerCase(),
        priceXaf: Number(editingPlan.priceXaf),
        priceUsdCents:
          editingPlan.priceUsdCents !== null && editingPlan.priceUsdCents !== undefined
            ? Number(editingPlan.priceUsdCents)
            : null,
        priceEurCents:
          editingPlan.priceEurCents !== null && editingPlan.priceEurCents !== undefined
            ? Number(editingPlan.priceEurCents)
            : null,
        promotionalPriceXaf:
          editingPlan.promotionalPriceXaf !== null && editingPlan.promotionalPriceXaf !== undefined
            ? Number(editingPlan.promotionalPriceXaf)
            : null,
        durationDays: Number(editingPlan.durationDays),
        dataQuotaGb: Number(editingPlan.dataQuotaGb),
        dailyQuotaGb: Number(editingPlan.dailyQuotaGb ?? 0),
        throttleOnQuotaMbps: Number(editingPlan.throttleOnQuotaMbps ?? 0),
        rolloverEnabled: Boolean(editingPlan.rolloverEnabled),
        maxDevices: Number(editingPlan.maxDevices),
        maxSimultaneousConnections: Number(editingPlan.maxSimultaneousConnections),
        bandwidthLimitMbps: Number(editingPlan.bandwidthLimitMbps),
        priorityLevel: Number(editingPlan.priorityLevel),
        displayOrder: Number(editingPlan.displayOrder),
        planCategory: editingPlan.planCategory || 'vpn_consumer',
        apiMaxProjects: Number(editingPlan.apiMaxProjects ?? 0),
        apiMaxKeys: Number(editingPlan.apiMaxKeys ?? 0),
        apiMonthlyRequestLimit: Number(editingPlan.apiMonthlyRequestLimit ?? 0),
        apiRateLimitPerMin: Number(editingPlan.apiRateLimitPerMin ?? 0),
        apiAllowedScopesCsv: String(editingPlan.apiAllowedScopesCsv || ''),
      };
      if (creatingPlan) {
        await createAdminPlan(payload);
      } else {
        await updateSubscriptionPlan(payload);
      }
      setEditingPlan(null);
      setCreatingPlan(false);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save plan');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTier) return;
    setErrorMsg(null);
    setSaving(true);
    try {
      const payload = {
        slug: editingTier.slug.trim().toLowerCase(),
        name: editingTier.name.trim(),
        serviceStandard: editingTier.serviceStandard,
        tierRank: Number(editingTier.tierRank),
        maxBandwidthMbps: Number(editingTier.maxBandwidthMbps),
        serverPriority: Number(editingTier.serverPriority),
        connectionCapacity: Number(editingTier.connectionCapacity),
        maxDevices: Number(editingTier.maxDevices),
        allowedServerTiersCsv: editingTier.allowedServerTiersCsv,
        allowedLocationIdsJson: editingTier.allowedLocationIdsJson,
        allowedProtocolsCsv: editingTier.allowedProtocolsCsv,
        networkAllocation: editingTier.networkAllocation,
        congestionPolicy: editingTier.congestionPolicy,
        featuresJson: editingTier.featuresJson,
        active: editingTier.active,
        displayOrder: Number(editingTier.displayOrder),
      };
      if (creatingTier) {
        await createAdminTier(payload);
      } else {
        await updateAdminTier(editingTier.id, payload);
      }
      setEditingTier(null);
      setCreatingTier(false);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save tier');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-[#12161C] border border-zinc-800 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('plans')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              subTab === 'plans' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Subscription Plans ({plans.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('tiers')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              subTab === 'tiers' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Service-Quality Tiers ({tiers.length})
          </button>
        </div>

        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => {
              if (subTab === 'plans') {
                setCreatingPlan(true);
                setEditingPlan(blankPlan());
              } else {
                setCreatingTier(true);
                setEditingTier(blankTier());
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F97316] text-white text-xs font-medium hover:bg-[#EA580C]"
          >
            <Plus className="w-3.5 h-3.5" />
            {subTab === 'plans' ? 'Create Subscription Plan' : 'Create Service Tier'}
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-4 py-3 rounded-lg text-sm">
          {errorMsg}
        </div>
      )}

      {subTab === 'plans' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {plans.map((plan) => {
              const tier = plan.tierId ? tierMap.get(plan.tierId) : undefined;
              return (
                <div
                  key={plan.id}
                  className={`bg-[#12161C] border rounded-xl p-5 flex flex-col justify-between space-y-4 ${
                    plan.archived
                      ? 'border-zinc-800/50 opacity-60'
                      : plan.active
                      ? 'border-zinc-800/80'
                      : 'border-amber-900/60'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold text-white">{plan.name}</h3>
                        <div className="text-[11px] font-mono text-zinc-500">
                          {plan.code} · {plan.billingPeriod.toUpperCase()} · {plan.visibility.toUpperCase()}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-mono uppercase ${
                          plan.archived
                            ? 'text-zinc-500'
                            : plan.active
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {plan.archived ? 'ARCHIVED' : plan.active ? 'ACTIVE' : 'PAUSED'}
                      </span>
                    </div>

                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-semibold font-mono tabular-nums text-white">
                        {plan.priceXaf.toLocaleString()} {plan.currency}
                      </span>
                      {plan.promotionalPriceXaf !== null && plan.promotionalPriceXaf !== undefined && (
                        <span className="text-xs font-mono text-[#F97316]">
                          Promo: {plan.promotionalPriceXaf.toLocaleString()} {plan.currency}
                        </span>
                      )}
                    </div>

                    {plan.description && (
                      <p className="text-xs text-zinc-400 leading-relaxed">{plan.description}</p>
                    )}

                    <div className="text-xs text-zinc-400 space-y-1 font-mono tabular-nums pt-1 border-t border-zinc-800/60">
                      <div>
                        Tier: {tier ? `${tier.name} (${tier.serviceStandard})` : 'Unlinked'}
                      </div>
                      <div>
                        Duration: {plan.durationDays === 0 ? 'Ongoing Free' : `${plan.durationDays} days`}
                      </div>
                      <div>
                        Limits: {plan.maxDevices} dev · {plan.maxSimultaneousConnections} conn
                      </div>
                      <div>
                        Speed: {plan.unlimitedBandwidth || plan.bandwidthLimitMbps === 0 ? 'Uncapped' : `${plan.bandwidthLimitMbps} Mbps`} · Quota: {plan.unlimitedData ? 'Unlimited' : `${plan.dataQuotaGb} GB`}
                      </div>
                      <div>
                        Locations:{' '}
                        {plan.allowedLocationIdsJson.length === 0
                          ? 'All Locations'
                          : `${plan.allowedLocationIdsJson.length} selected`}
                      </div>
                      {(plan.apiMaxKeys || 0) > 0 && (
                        <div className="text-[#F97316]">
                          API ({plan.planCategory}): {plan.apiMaxProjects} proj · {plan.apiMaxKeys}{' '}
                          keys · {(plan.apiMonthlyRequestLimit || 0).toLocaleString()} req/mo
                        </div>
                      )}
                    </div>
                  </div>

                  {isSuperAdmin && (
                    <div className="flex flex-wrap gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCreatingPlan(false);
                          setEditingPlan(plan);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg border border-zinc-700 text-xs text-zinc-200 hover:border-[#F97316]"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void updatePlanStatus(plan.id, { active: !plan.active }).then(onRefresh).catch((e) => setErrorMsg(e.message))
                        }
                        className="py-1.5 px-2.5 rounded-lg border border-zinc-800 text-xs text-zinc-300 hover:border-zinc-600"
                      >
                        {plan.active ? 'Disable' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        title="Archive plan"
                        onClick={() =>
                          void updatePlanStatus(plan.id, { archived: !plan.archived }).then(onRefresh).catch((e) => setErrorMsg(e.message))
                        }
                        className="p-1.5 rounded-lg border border-zinc-800 text-zinc-400 hover:text-white"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Delete eligible plan"
                        onClick={() =>
                          void deleteAdminPlan(plan.id).then(onRefresh).catch((e) => setErrorMsg(e.message))
                        }
                        className="p-1.5 rounded-lg border border-zinc-800 text-red-400 hover:border-red-700"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {editingPlan && (
            <form
              onSubmit={handleSavePlan}
              className="bg-[#12161C] border border-zinc-700 rounded-xl p-6 space-y-5 text-sm"
            >
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                <h3 className="font-semibold text-white">
                  {creatingPlan ? 'Create New Subscription Plan' : `Edit Plan: ${editingPlan.name}`}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlan(null);
                    setCreatingPlan(false);
                  }}
                  className="text-xs text-zinc-400 hover:text-white"
                >
                  Close
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Plan Code (slug)</span>
                  <input
                    required
                    disabled={!creatingPlan}
                    value={editingPlan.code}
                    onChange={(e) => setEditingPlan({ ...editingPlan, code: e.target.value })}
                    placeholder="e.g. weekly_momo"
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white disabled:opacity-60"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Plan Name</span>
                  <input
                    required
                    value={editingPlan.name}
                    onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Billing Period</span>
                  <select
                    value={editingPlan.billingPeriod}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, billingPeriod: e.target.value as BillingPeriod })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="annually">Annually</option>
                    <option value="custom">Custom Duration</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Service Tier</span>
                  <select
                    value={editingPlan.tierId || ''}
                    onChange={(e) => setEditingPlan({ ...editingPlan, tierId: e.target.value || null })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  >
                    <option value="">None (Plan-only limits)</option>
                    {tiers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.serviceStandard})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Price (XAF)</span>
                  <input
                    type="number"
                    required
                    value={editingPlan.priceXaf}
                    onChange={(e) => setEditingPlan({ ...editingPlan, priceXaf: Number(e.target.value) })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Promo Price XAF (optional)</span>
                  <input
                    type="number"
                    value={editingPlan.promotionalPriceXaf ?? ''}
                    onChange={(e) =>
                      setEditingPlan({
                        ...editingPlan,
                        promotionalPriceXaf: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Duration (days)</span>
                  <input
                    type="number"
                    required
                    value={editingPlan.durationDays}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, durationDays: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Data Quota (GB)</span>
                  <input
                    type="number"
                    required
                    value={editingPlan.dataQuotaGb}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, dataQuotaGb: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Daily Cap (GB, 0=None)</span>
                  <input
                    type="number"
                    value={editingPlan.dailyQuotaGb ?? 0}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, dailyQuotaGb: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Throttle at 100% (Mbps, 0=Cap)</span>
                  <input
                    type="number"
                    value={editingPlan.throttleOnQuotaMbps ?? 0}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, throttleOnQuotaMbps: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Max Devices</span>
                  <input
                    type="number"
                    required
                    value={editingPlan.maxDevices}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, maxDevices: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Simultaneous Connections</span>
                  <input
                    type="number"
                    required
                    value={editingPlan.maxSimultaneousConnections}
                    onChange={(e) =>
                      setEditingPlan({
                        ...editingPlan,
                        maxSimultaneousConnections: Number(e.target.value),
                      })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Bandwidth Limit (Mbps, 0=Uncapped)</span>
                  <input
                    type="number"
                    required
                    value={editingPlan.bandwidthLimitMbps}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, bandwidthLimitMbps: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Visibility</span>
                  <select
                    value={editingPlan.visibility}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, visibility: e.target.value as PlanVisibility })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  >
                    <option value="public">Public</option>
                    <option value="hidden">Hidden</option>
                    <option value="internal">Internal Only</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Server Tiers Allowed</span>
                  <input
                    value={editingPlan.allowedServerTiersCsv}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, allowedServerTiersCsv: e.target.value })
                    }
                    placeholder="free,premium"
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Support Level</span>
                  <select
                    value={editingPlan.supportLevel}
                    onChange={(e) => setEditingPlan({ ...editingPlan, supportLevel: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  >
                    <option value="community">Community</option>
                    <option value="standard">Standard</option>
                    <option value="priority">Priority</option>
                    <option value="dedicated_24_7">Dedicated 24/7</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Priority Level (1-100)</span>
                  <input
                    type="number"
                    value={editingPlan.priorityLevel}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, priorityLevel: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Protocols</span>
                  <input
                    value={editingPlan.allowedProtocolsCsv}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, allowedProtocolsCsv: e.target.value })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Plan Category</span>
                  <select
                    value={editingPlan.planCategory || 'vpn_consumer'}
                    onChange={(e) =>
                      setEditingPlan({
                        ...editingPlan,
                        planCategory: e.target.value as PlanCategory,
                      })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  >
                    <option value="vpn_consumer">Consumer VPN</option>
                    <option value="developer_api">Developer API</option>
                    <option value="bundle">VPN + Developer API Bundle</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">API Max Projects</span>
                  <input
                    type="number"
                    min={0}
                    value={editingPlan.apiMaxProjects ?? 0}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, apiMaxProjects: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">API Max Keys</span>
                  <input
                    type="number"
                    min={0}
                    value={editingPlan.apiMaxKeys ?? 0}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, apiMaxKeys: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">API Monthly Requests</span>
                  <input
                    type="number"
                    min={0}
                    value={editingPlan.apiMonthlyRequestLimit ?? 0}
                    onChange={(e) =>
                      setEditingPlan({
                        ...editingPlan,
                        apiMonthlyRequestLimit: Number(e.target.value),
                      })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">API Rate Limit (req/min)</span>
                  <input
                    type="number"
                    min={0}
                    value={editingPlan.apiRateLimitPerMin ?? 0}
                    onChange={(e) =>
                      setEditingPlan({
                        ...editingPlan,
                        apiRateLimitPerMin: Number(e.target.value),
                      })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-xs text-zinc-400">API Allowed Scopes (comma-separated)</span>
                  <input
                    value={editingPlan.apiAllowedScopesCsv || ''}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, apiAllowedScopesCsv: e.target.value })
                    }
                    placeholder="servers:read,peers:write,usage:read,webhooks:write"
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">Description</span>
                <input
                  value={editingPlan.description}
                  onChange={(e) => setEditingPlan({ ...editingPlan, description: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                />
              </label>

              <div className="space-y-2">
                <span className="text-xs text-zinc-400 block">
                  Allowed Server Locations (leave all unchecked for All Locations)
                </span>
                <div className="flex flex-wrap gap-2">
                  {locations.map((loc) => {
                    const selected = editingPlan.allowedLocationIdsJson.includes(loc.id);
                    return (
                      <label
                        key={loc.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs cursor-pointer ${
                          selected
                            ? 'border-[#F97316] bg-[#F97316]/10 text-white'
                            : 'border-zinc-800 text-zinc-400'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...editingPlan.allowedLocationIdsJson, loc.id]
                              : editingPlan.allowedLocationIdsJson.filter((id) => id !== loc.id);
                            setEditingPlan({ ...editingPlan, allowedLocationIdsJson: next });
                          }}
                          className="accent-[#F97316]"
                        />
                        {loc.countryCode} · {loc.city}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap gap-5 text-xs text-zinc-300">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingPlan.unlimitedBandwidth}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, unlimitedBandwidth: e.target.checked })
                    }
                    className="accent-[#F97316]"
                  />
                  Unlimited Bandwidth
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingPlan.unlimitedData}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, unlimitedData: e.target.checked })
                    }
                    className="accent-[#F97316]"
                  />
                  Unlimited Data Quota
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingPlan.rolloverEnabled)}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, rolloverEnabled: e.target.checked })
                    }
                    className="accent-[#F97316]"
                  />
                  Enable Data Rollover
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingPlan.trialEligible}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, trialEligible: e.target.checked })
                    }
                    className="accent-[#F97316]"
                  />
                  Trial Eligible
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingPlan.autoExpire}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, autoExpire: e.target.checked })
                    }
                    className="accent-[#F97316]"
                  />
                  Auto-Expire on End Date
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingPlan.active}
                    onChange={(e) => setEditingPlan({ ...editingPlan, active: e.target.checked })}
                    className="accent-[#F97316]"
                  />
                  Active
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlan(null);
                    setCreatingPlan(false);
                  }}
                  className="px-4 py-2 rounded-lg border border-zinc-700 text-zinc-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#F97316] text-white font-medium hover:bg-[#EA580C] disabled:opacity-50"
                >
                  {saving ? 'Saving...' : creatingPlan ? 'Create Plan' : 'Save Plan Changes'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {subTab === 'tiers' && (
        <div className="space-y-6">
          <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-zinc-800 text-xs text-zinc-400 bg-zinc-900/40">
                    <th className="py-3 px-4 font-medium">Tier & Standard</th>
                    <th className="py-3 px-4 font-medium">Throughput / Allocation</th>
                    <th className="py-3 px-4 font-medium">Capacity & Priority</th>
                    <th className="py-3 px-4 font-medium">Server Tiers & Policy</th>
                    {isSuperAdmin && <th className="py-3 px-4 font-medium text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {tiers.map((tier) => (
                    <tr key={tier.id} className="hover:bg-zinc-900/30">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2 font-medium text-white">
                          <Layers className="w-3.5 h-3.5 text-[#F97316]" />
                          {tier.name}
                        </div>
                        <div className="text-xs font-mono text-zinc-400">
                          Rank {tier.tierRank} · Standard: {tier.serviceStandard}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-zinc-300">
                        <div>
                          {tier.maxBandwidthMbps === 0 ? 'Uncapped Mbps' : `${tier.maxBandwidthMbps} Mbps`}
                        </div>
                        <div className="text-zinc-500">{tier.networkAllocation}</div>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-zinc-300">
                        <div>
                          {tier.maxDevices} devices · {tier.connectionCapacity} conn
                        </div>
                        <div className="text-zinc-500">Priority {tier.serverPriority}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-zinc-300">
                        <div className="font-mono">{tier.allowedServerTiersCsv}</div>
                        <div className="text-zinc-500">{tier.congestionPolicy}</div>
                      </td>
                      {isSuperAdmin && (
                        <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setCreatingTier(false);
                              setEditingTier(tier);
                            }}
                            className="px-2.5 py-1 rounded border border-zinc-700 text-xs text-zinc-200 hover:border-[#F97316]"
                          >
                            Configure
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void deleteAdminTier(tier.id).then(onRefresh).catch((e) => setErrorMsg(e.message))
                            }
                            className="px-2 py-1 rounded border border-zinc-800 text-xs text-red-400 hover:border-red-700"
                          >
                            Delete
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {editingTier && (
            <form
              onSubmit={handleSaveTier}
              className="bg-[#12161C] border border-zinc-700 rounded-xl p-6 space-y-4 text-sm"
            >
              <h3 className="font-semibold text-white">
                {creatingTier ? 'Create Service-Quality Tier' : `Configure Tier: ${editingTier.name}`}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Tier Slug</span>
                  <input
                    required
                    disabled={!creatingTier}
                    value={editingTier.slug}
                    onChange={(e) => setEditingTier({ ...editingTier, slug: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white disabled:opacity-60"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Tier Name</span>
                  <input
                    required
                    value={editingTier.name}
                    onChange={(e) => setEditingTier({ ...editingTier, name: e.target.value })}
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Service Standard</span>
                  <select
                    value={editingTier.serviceStandard}
                    onChange={(e) =>
                      setEditingTier({
                        ...editingTier,
                        serviceStandard: e.target.value as ServiceStandard,
                      })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                    <option value="Very High">Very High</option>
                    <option value="Extra High">Extra High</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Max Bandwidth (Mbps, 0=Uncapped)</span>
                  <input
                    type="number"
                    value={editingTier.maxBandwidthMbps}
                    onChange={(e) =>
                      setEditingTier({ ...editingTier, maxBandwidthMbps: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Server Priority (1-100)</span>
                  <input
                    type="number"
                    value={editingTier.serverPriority}
                    onChange={(e) =>
                      setEditingTier({ ...editingTier, serverPriority: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Connection Capacity</span>
                  <input
                    type="number"
                    value={editingTier.connectionCapacity}
                    onChange={(e) =>
                      setEditingTier({ ...editingTier, connectionCapacity: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Device Limit</span>
                  <input
                    type="number"
                    value={editingTier.maxDevices}
                    onChange={(e) =>
                      setEditingTier({ ...editingTier, maxDevices: Number(e.target.value) })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Network Allocation</span>
                  <select
                    value={editingTier.networkAllocation}
                    onChange={(e) =>
                      setEditingTier({
                        ...editingTier,
                        networkAllocation: e.target.value as SubscriptionTier['networkAllocation'],
                      })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                  >
                    <option value="shared">Shared Pool</option>
                    <option value="prioritized">Prioritized Routing</option>
                    <option value="dedicated_pool">Dedicated Priority Pool</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Congestion Policy</span>
                  <input
                    value={editingTier.congestionPolicy}
                    onChange={(e) =>
                      setEditingTier({ ...editingTier, congestionPolicy: e.target.value })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-zinc-400">Allowed Server Tiers</span>
                  <input
                    value={editingTier.allowedServerTiersCsv}
                    onChange={(e) =>
                      setEditingTier({ ...editingTier, allowedServerTiersCsv: e.target.value })
                    }
                    className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingTier(null);
                    setCreatingTier(false);
                  }}
                  className="px-4 py-2 rounded-lg border border-zinc-700 text-zinc-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#F97316] text-white font-medium hover:bg-[#EA580C] disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Tier'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
};
