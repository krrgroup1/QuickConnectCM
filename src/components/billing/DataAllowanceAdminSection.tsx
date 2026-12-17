import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  createDataAddonApi,
  deleteDataAddonApi,
  fetchAdminUsageOverview,
  grantUserExtraDataApi,
  resetUserUsagePeriodApi,
  saveGlobalSettings,
  updateUserQuotaPolicyApi,
} from '../../lib/apiClient';
import type {
  AdminUsageOverviewResponse,
  DataAddonPackage,
  DataPoliciesConfig,
  GlobalSettingsBundle,
} from '../../types/vpn';

interface DataAllowanceAdminSectionProps {
  settings: GlobalSettingsBundle;
  isSuperAdmin: boolean;
  onRefresh: () => Promise<void>;
}

function formatGbFromBytes(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const DataAllowanceAdminSection: React.FC<DataAllowanceAdminSectionProps> = ({
  settings,
  isSuperAdmin,
  onRefresh,
}) => {
  const [usageData, setUsageData] = useState<AdminUsageOverviewResponse | null>(null);
  const [policy, setPolicy] = useState<DataPoliciesConfig>({
    defaultPackageQuotaGb: settings.dataPolicies?.defaultPackageQuotaGb ?? 500,
    usageWarningThresholdsCsv: settings.dataPolicies?.usageWarningThresholdsCsv || '75,90,100',
    fairUseDailyCapGb: settings.dataPolicies?.fairUseDailyCapGb ?? 50,
    throttleSpeedMbps: settings.dataPolicies?.throttleSpeedMbps ?? 2,
    defaultRolloverEnabled: settings.dataPolicies?.defaultRolloverEnabled ?? false,
    usageResetPeriod: settings.dataPolicies?.usageResetPeriod || 'billing_cycle',
    extraDataEnabled: settings.dataPolicies?.extraDataEnabled ?? true,
    freeTierBandwidthMbps: settings.dataPolicies?.freeTierBandwidthMbps ?? 20,
    freeTierMonthlyQuotaGb: settings.dataPolicies?.freeTierMonthlyQuotaGb ?? 5,
    defaultWarningBudgetMb: settings.dataPolicies?.defaultWarningBudgetMb ?? 50,
    defaultSpeedtestCapKb: settings.dataPolicies?.defaultSpeedtestCapKb ?? 1024,
  });

  const [newAddon, setNewAddon] = useState<Omit<DataAddonPackage, 'id'>>({
    code: '',
    name: '',
    description: '',
    extraDataGb: 50,
    priceXaf: 1000,
    validityDays: 30,
    active: true,
    displayOrder: 4,
  });

  const [grantTargetUserId, setGrantTargetUserId] = useState<string | null>(null);
  const [grantGb, setGrantGb] = useState(50);
  const [grantReason, setGrantReason] = useState('Customer top-up verification');

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadUsage = useCallback(async () => {
    try {
      const res = await fetchAdminUsageOverview();
      setUsageData(res);
      if (res.dataPolicy) {
        setPolicy((prev) => ({ ...prev, ...res.dataPolicy }));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load usage metering telemetry');
    }
  }, []);

  useEffect(() => {
    void loadUsage();
  }, [loadUsage]);

  const handleSaveDataPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await saveGlobalSettings({
        app: settings.app,
        vpn: settings.vpn,
        dns: settings.dns,
        dataPolicies: policy,
      });
      setNotice('500 GB & Global Data Governance Policies saved to Neon PostgreSQL.');
      await loadUsage();
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save data policy');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateAddon = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      await createDataAddonApi({
        ...newAddon,
        code: newAddon.code.trim().toLowerCase(),
      });
      setNewAddon({
        code: '',
        name: '',
        description: '',
        extraDataGb: 50,
        priceXaf: 1000,
        validityDays: 30,
        active: true,
        displayOrder: (usageData?.addons.length || 3) + 1,
      });
      setNotice('Extra data add-on package created.');
      await loadUsage();
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create add-on');
    } finally {
      setSaving(false);
    }
  };

  const handleGrantExtraData = async (userId: string) => {
    setErrorMsg(null);
    try {
      await grantUserExtraDataApi(userId, Number(grantGb), grantReason);
      setGrantTargetUserId(null);
      setNotice(`Granted +${grantGb} GB extra allowance.`);
      await loadUsage();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to grant extra data');
    }
  };

  const handleResetUserUsage = async (userId: string, applyRollover: boolean) => {
    setErrorMsg(null);
    try {
      await resetUserUsagePeriodApi(
        userId,
        applyRollover,
        applyRollover ? 'Billing reset with rollover credit' : 'Super Admin usage reset',
      );
      setNotice('User data usage counters reset.');
      await loadUsage();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset user usage');
    }
  };

  return (
    <div className="space-y-8">
      {notice && (
        <div className="bg-emerald-950/40 border border-emerald-800/70 text-emerald-200 px-4 py-3 rounded-lg text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {notice}
        </div>
      )}
      {errorMsg && (
        <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-4 py-3 rounded-lg text-sm">
          {errorMsg}
        </div>
      )}

      {/* 1. Global 500 GB Allowance & Fair-Use Defaults */}
      <form
        onSubmit={handleSaveDataPolicy}
        className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 space-y-5 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Database className="w-4 h-4 text-[#F97316]" /> 500 GB Default Allowance &amp; Fair-Use Policy
            </h2>
            <p className="text-zinc-400">
              Configure default subscription data ceilings, warning thresholds, throttling speeds, rollover rules, and billing resets.
            </p>
          </div>
          {usageData && (
            <div className="font-mono text-zinc-300">
              Total Metered VPN Traffic: <span className="text-[#F97316]">{formatGbFromBytes(usageData.totalMeteredBytes)}</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="space-y-1">
            <span className="text-zinc-400">Default Package Quota (GB)</span>
            <input
              type="number"
              value={policy.defaultPackageQuotaGb ?? 500}
              onChange={(e) =>
                setPolicy({ ...policy, defaultPackageQuotaGb: Number(e.target.value) })
              }
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400">Warning Thresholds CSV (%)</span>
            <input
              value={policy.usageWarningThresholdsCsv || '75,90,100'}
              onChange={(e) =>
                setPolicy({ ...policy, usageWarningThresholdsCsv: e.target.value })
              }
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400">Fair-Use Daily Cap (GB)</span>
            <input
              type="number"
              value={policy.fairUseDailyCapGb ?? 50}
              onChange={(e) => setPolicy({ ...policy, fairUseDailyCapGb: Number(e.target.value) })}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400">Throttle Speed After Cap (Mbps)</span>
            <input
              type="number"
              value={policy.throttleSpeedMbps ?? 2}
              onChange={(e) => setPolicy({ ...policy, throttleSpeedMbps: Number(e.target.value) })}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400">Usage Reset Period</span>
            <select
              value={policy.usageResetPeriod || 'billing_cycle'}
              onChange={(e) => setPolicy({ ...policy, usageResetPeriod: e.target.value })}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
            >
              <option value="billing_cycle">Per Billing Cycle</option>
              <option value="monthly">Monthly Calendar</option>
              <option value="weekly">Weekly</option>
              <option value="daily">Daily</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400">Free Tier Quota (GB)</span>
            <input
              type="number"
              value={policy.freeTierMonthlyQuotaGb ?? 5}
              onChange={(e) =>
                setPolicy({ ...policy, freeTierMonthlyQuotaGb: Number(e.target.value) })
              }
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="inline-flex items-center gap-2 text-zinc-300 pt-5">
            <input
              type="checkbox"
              checked={policy.defaultRolloverEnabled ?? false}
              onChange={(e) =>
                setPolicy({ ...policy, defaultRolloverEnabled: e.target.checked })
              }
              className="accent-[#F97316]"
            />
            Allow Unused Data Rollover
          </label>
          <label className="inline-flex items-center gap-2 text-zinc-300 pt-5">
            <input
              type="checkbox"
              checked={policy.extraDataEnabled ?? true}
              onChange={(e) => setPolicy({ ...policy, extraDataEnabled: e.target.checked })}
              className="accent-[#F97316]"
            />
            Enable Extra Data Add-Ons
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!isSuperAdmin || saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#F97316] text-white font-medium hover:bg-[#EA580C] disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> Save Global Allowance Policy
          </button>
        </div>
      </form>

      {/* 2. Per-User 500 GB Usage Investigation & Controls */}
      <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">
            Subscriber Data Usage &amp; Quota Enforcement
          </h2>
          <button
            type="button"
            onClick={() => void loadUsage()}
            className="inline-flex items-center gap-1.5 text-xs text-zinc-300 hover:text-white"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Sync Counters
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-800 text-zinc-400 bg-zinc-900/40">
                <th className="py-3 px-4 font-medium">Subscriber</th>
                <th className="py-3 px-4 font-medium">Consumed / Allowance</th>
                <th className="py-3 px-4 font-medium">Up / Down</th>
                <th className="py-3 px-4 font-medium">Enforcement Mode</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {(usageData?.userUsages || []).map((row) => (
                <React.Fragment key={row.userId}>
                  <tr>
                    <td className="py-3 px-4">
                      <div className="font-medium text-white">{row.displayName}</div>
                      <div className="text-zinc-400">{row.email}</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      <div className="text-white">
                        {row.summary.usedGb} GB /{' '}
                        {row.summary.unlimitedData ? 'Unlimited' : `${row.summary.allowanceGb} GB`}{' '}
                        ({row.summary.percentUsed}%)
                      </div>
                      <div className="w-40 h-1.5 bg-zinc-800 rounded-full overflow-hidden mt-1">
                        <div
                          className={`h-full ${
                            row.summary.percentUsed >= 90 ? 'bg-red-500' : 'bg-[#F97316]'
                          }`}
                          style={{ width: `${Math.min(100, row.summary.percentUsed)}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-300 tabular-nums">
                      ↑ {formatGbFromBytes(row.summary.usedBytesUpload)} · ↓{' '}
                      {formatGbFromBytes(row.summary.usedBytesDownload)}
                    </td>
                    <td className="py-3 px-4">
                      <select
                        disabled={!isSuperAdmin}
                        value={row.summary.quotaEnforcementMode}
                        onChange={async (e) => {
                          await updateUserQuotaPolicyApi(row.userId, {
                            quotaEnforcementMode: e.target.value as
                              | 'hard_cap'
                              | 'throttle'
                              | 'notify_only',
                            throttleLimitMbps: row.summary.throttleLimitMbps || policy.throttleSpeedMbps || 2,
                          });
                          await loadUsage();
                        }}
                        className="bg-[#0B0D10] border border-zinc-700 rounded px-2 py-1 font-mono text-white"
                      >
                        <option value="hard_cap">hard_cap</option>
                        <option value="throttle">throttle</option>
                        <option value="notify_only">notify_only</option>
                      </select>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={!isSuperAdmin}
                        onClick={() =>
                          setGrantTargetUserId(
                            grantTargetUserId === row.userId ? null : row.userId,
                          )
                        }
                        className="px-2.5 py-1 rounded border border-zinc-700 text-[#F97316] hover:border-[#F97316] disabled:opacity-40"
                      >
                        + Extra GB
                      </button>
                      <button
                        type="button"
                        disabled={!isSuperAdmin}
                        onClick={() =>
                          void handleResetUserUsage(
                            row.userId,
                            Boolean(policy.defaultRolloverEnabled),
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-700 text-zinc-300 hover:text-white disabled:opacity-40"
                      >
                        <RotateCcw className="w-3 h-3" /> Reset
                      </button>
                    </td>
                  </tr>
                  {grantTargetUserId === row.userId && (
                    <tr className="bg-zinc-900/50">
                      <td colSpan={5} className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <input
                            type="number"
                            min={1}
                            value={grantGb}
                            onChange={(e) => setGrantGb(Number(e.target.value))}
                            className="w-24 bg-[#0B0D10] border border-zinc-700 rounded px-2.5 py-1.5 font-mono text-white"
                          />
                          <input
                            value={grantReason}
                            onChange={(e) => setGrantReason(e.target.value)}
                            placeholder="Reason for extra GB credit..."
                            className="flex-1 min-w-48 bg-[#0B0D10] border border-zinc-700 rounded px-3 py-1.5 text-white"
                          />
                          <button
                            type="button"
                            onClick={() => void handleGrantExtraData(row.userId)}
                            className="px-3 py-1.5 rounded bg-[#F97316] text-white font-medium"
                          >
                            Credit +{grantGb} GB
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Extra Data Add-On Packages CRUD */}
      <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 space-y-5 text-xs">
        <h2 className="text-base font-semibold text-white">Extra Data Add-On Packages</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(usageData?.addons || []).map((addon) => (
            <div
              key={addon.id}
              className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-4 flex flex-col justify-between space-y-3"
            >
              <div>
                <div className="font-semibold text-white text-sm">{addon.name}</div>
                <div className="font-mono text-[#F97316] mt-1">
                  +{addon.extraDataGb} GB · {addon.priceXaf.toLocaleString()} XAF
                </div>
                <p className="text-zinc-400 mt-1">{addon.description}</p>
              </div>
              <div className="flex justify-between items-center pt-2 border-t border-zinc-800/70">
                <span className="font-mono text-zinc-500">{addon.validityDays}d validity</span>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteDataAddonApi(addon.id);
                      await loadUsage();
                      await onRefresh();
                    }}
                    className="text-red-400 hover:underline inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" /> Delete
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {isSuperAdmin && (
          <form
            onSubmit={handleCreateAddon}
            className="pt-4 border-t border-zinc-800 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
          >
            <label className="space-y-1">
              <span className="text-zinc-400">Code</span>
              <input
                required
                value={newAddon.code}
                onChange={(e) => setNewAddon({ ...newAddon, code: e.target.value })}
                placeholder="addon_50gb"
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded px-2.5 py-1.5 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-400">Name</span>
              <input
                required
                value={newAddon.name}
                onChange={(e) => setNewAddon({ ...newAddon, name: e.target.value })}
                placeholder="+50 GB Boost"
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded px-2.5 py-1.5 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-400">Extra GB</span>
              <input
                type="number"
                required
                min={1}
                value={newAddon.extraDataGb}
                onChange={(e) => setNewAddon({ ...newAddon, extraDataGb: Number(e.target.value) })}
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded px-2.5 py-1.5 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-400">Price (XAF)</span>
              <input
                type="number"
                required
                min={0}
                value={newAddon.priceXaf}
                onChange={(e) => setNewAddon({ ...newAddon, priceXaf: Number(e.target.value) })}
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded px-2.5 py-1.5 font-mono text-white"
              />
            </label>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-[#F97316] text-white font-medium hover:bg-[#EA580C]"
            >
              <Plus className="w-3.5 h-3.5" /> Add Package
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
