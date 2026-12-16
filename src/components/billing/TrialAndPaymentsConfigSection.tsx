import React, { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Coins, Plus, Save, Timer, Trash2, Wallet } from 'lucide-react';
import {
  createPaymentMethod,
  deletePaymentMethod,
  extendUserTrial,
  fetchFxRates,
  fetchNotificationConfig,
  fetchTrialSettings,
  revokeUserTrial,
  saveNotificationConfig,
  saveTrialSettings,
  updateFxRates,
  updatePaymentMethod,
} from '../../lib/apiClient';
import type {
  AdminUserRow,
  FxRateRow,
  NotificationConfigRow,
  PaymentMethodRow,
  SubscriptionTier,
  TrialPolicySettings,
  TrialRow,
} from '../../types/vpn';

interface TrialAndPaymentsConfigSectionProps {
  mode: 'trials' | 'payment_methods';
  tiers: SubscriptionTier[];
  trials: TrialRow[];
  users: AdminUserRow[];
  paymentMethods: PaymentMethodRow[];
  isSuperAdmin: boolean;
  onRefresh: () => Promise<void>;
}

export const TrialAndPaymentsConfigSection: React.FC<TrialAndPaymentsConfigSectionProps> = ({
  mode,
  tiers,
  trials,
  users,
  paymentMethods,
  isSuperAdmin,
  onRefresh,
}) => {
  const [trialCfg, setTrialCfg] = useState<TrialPolicySettings>({
    trialsEnabled: true,
    trialDurationDays: 7,
    minTrialEligibilityMb: 0,
    trialTierId: 'tier_advanced',
    trialMaxDevices: 2,
    trialDataQuotaGb: 25,
    trialBandwidthMbps: 150,
    trialFeaturesCsv: 'full_locations,priority_routing,leak_protection',
    trialEnforceDeviceFingerprint: true,
    trialExpiringNoticeHours: 48,
  });
  const [editingMethod, setEditingMethod] = useState<PaymentMethodRow | null>(null);
  const [creatingMethod, setCreatingMethod] = useState(false);
  const [fxRates, setFxRates] = useState<FxRateRow[]>([]);
  const [usdRate, setUsdRate] = useState('615');
  const [eurRate, setEurRate] = useState('655.957');
  const [notifCfg, setNotifCfg] = useState<NotificationConfigRow | null>(null);

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const userEmailMap = new Map(users.map((u) => [u.id, u.email]));

  useEffect(() => {
    if (mode === 'trials') {
      fetchTrialSettings()
        .then((res) => {
          if (res.settings) setTrialCfg(res.settings);
        })
        .catch(() => {});
    } else {
      fetchFxRates()
        .then((res) => {
          setFxRates(res.fxRates);
          const usd = res.fxRates.find((r) => r.baseCurrency === 'USD');
          const eur = res.fxRates.find((r) => r.baseCurrency === 'EUR');
          if (usd) setUsdRate(String(Number(usd.rate)));
          if (eur) setEurRate(String(Number(eur.rate)));
        })
        .catch(() => {});
      fetchNotificationConfig()
        .then((res) => {
          if (res.config) setNotifCfg(res.config);
        })
        .catch(() => {});
    }
  }, [mode]);

  const handleSaveTrialPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await saveTrialSettings(trialCfg);
      setNotice('Free trial policy saved to Neon PostgreSQL.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save trial settings');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMethod) return;
    setSaving(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const payload = {
        name: editingMethod.name,
        providerCode: editingMethod.providerCode,
        accountHolderName: editingMethod.accountHolderName,
        registeredNumber: editingMethod.registeredNumber,
        countryAvailability: editingMethod.countryAvailability,
        supportedCurrenciesCsv: editingMethod.supportedCurrenciesCsv.toUpperCase(),
        instructions: editingMethod.instructions,
        internationalInstructions: editingMethod.internationalInstructions,
        referenceRequirements: editingMethod.referenceRequirements,
        receiptRequired: editingMethod.receiptRequired,
        minAmount: Number(editingMethod.minAmount),
        maxAmount: Number(editingMethod.maxAmount),
        enabled: editingMethod.enabled,
        displayOrder: Number(editingMethod.displayOrder),
        notes: editingMethod.notes,
      };
      if (creatingMethod) {
        await createPaymentMethod(payload);
      } else {
        await updatePaymentMethod(editingMethod.id, payload);
      }
      setEditingMethod(null);
      setCreatingMethod(false);
      setNotice('Manual payment channel saved to Neon PostgreSQL.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save payment method');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveFx = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await updateFxRates([
        { baseCurrency: 'USD', quoteCurrency: 'XAF', rate: Number(usdRate) },
        { baseCurrency: 'EUR', quoteCurrency: 'XAF', rate: Number(eurRate) },
      ]);
      setFxRates(res.fxRates);
      setNotice('FX exchange rates updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update FX rates');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveNotif = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifCfg) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await saveNotificationConfig({
        emailEnabled: notifCfg.emailEnabled,
        smsEnabled: notifCfg.smsEnabled,
        inAppEnabled: notifCfg.inAppEnabled,
        senderName: notifCfg.senderName,
        senderEmail: notifCfg.senderEmail,
        smsWebhookUrl: notifCfg.smsWebhookUrl,
        trialExpiringDaysBefore: Number(notifCfg.trialExpiringDaysBefore),
        subscriptionExpiringDaysBefore: Number(notifCfg.subscriptionExpiringDaysBefore),
        templatesJson: notifCfg.templatesJson,
      });
      setNotifCfg(res.config);
      setNotice('Notification settings saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save notification settings');
    } finally {
      setSaving(false);
    }
  };

  if (mode === 'trials') {
    return (
      <div className="space-y-6">
        {notice && (
          <div className="bg-emerald-950/40 border border-emerald-800/70 text-emerald-200 px-4 py-2.5 rounded-lg text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" /> {notice}
          </div>
        )}
        {errorMsg && (
          <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-4 py-3 rounded-lg text-sm">
            {errorMsg}
          </div>
        )}

        <form
          onSubmit={handleSaveTrialPolicy}
          className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 space-y-5 text-sm"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Timer className="w-4 h-4 text-[#F97316]" />
              <h2 className="text-base font-semibold text-white">
                7-Day Free Trial Policy Configuration
              </h2>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isSuperAdmin}
                checked={trialCfg.trialsEnabled}
                onChange={(e) => setTrialCfg({ ...trialCfg, trialsEnabled: e.target.checked })}
                className="accent-[#F97316]"
              />
              Free Trials Enabled
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Trial Duration (Days)</span>
              <input
                type="number"
                min={1}
                max={90}
                value={trialCfg.trialDurationDays}
                onChange={(e) =>
                  setTrialCfg({ ...trialCfg, trialDurationDays: Number(e.target.value) })
                }
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Trial Service Tier</span>
              <select
                value={trialCfg.trialTierId}
                onChange={(e) => setTrialCfg({ ...trialCfg, trialTierId: e.target.value })}
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
              >
                {tiers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.serviceStandard})
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Max Connected Devices</span>
              <input
                type="number"
                min={1}
                value={trialCfg.trialMaxDevices}
                onChange={(e) =>
                  setTrialCfg({ ...trialCfg, trialMaxDevices: Number(e.target.value) })
                }
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Trial Bandwidth Cap (Mbps)</span>
              <input
                type="number"
                min={0}
                value={trialCfg.trialBandwidthMbps}
                onChange={(e) =>
                  setTrialCfg({ ...trialCfg, trialBandwidthMbps: Number(e.target.value) })
                }
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Trial Data Quota (GB)</span>
              <input
                type="number"
                min={1}
                value={trialCfg.trialDataQuotaGb}
                onChange={(e) =>
                  setTrialCfg({ ...trialCfg, trialDataQuotaGb: Number(e.target.value) })
                }
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Eligibility Min Usage (MB)</span>
              <input
                type="number"
                min={0}
                value={trialCfg.minTrialEligibilityMb}
                onChange={(e) =>
                  setTrialCfg({ ...trialCfg, minTrialEligibilityMb: Number(e.target.value) })
                }
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Expiring Reminder (Hours Before)</span>
              <input
                type="number"
                min={1}
                value={trialCfg.trialExpiringNoticeHours}
                onChange={(e) =>
                  setTrialCfg({ ...trialCfg, trialExpiringNoticeHours: Number(e.target.value) })
                }
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Trial Features (CSV)</span>
              <input
                value={trialCfg.trialFeaturesCsv}
                onChange={(e) => setTrialCfg({ ...trialCfg, trialFeaturesCsv: e.target.value })}
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-zinc-800/80">
            <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={trialCfg.trialEnforceDeviceFingerprint}
                onChange={(e) =>
                  setTrialCfg({ ...trialCfg, trialEnforceDeviceFingerprint: e.target.checked })
                }
                className="accent-[#F97316]"
              />
              Enforce Device Fingerprint Uniqueness (Prevent Repeated Trial Abuse)
            </label>
            {isSuperAdmin && (
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#F97316] text-white text-xs font-medium hover:bg-[#EA580C] disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save Trial Policy'}
              </button>
            )}
          </div>
        </form>

        {/* Active & Historical Trials Control */}
        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-800/80 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">User Trial Activations ({trials.length})</h3>
          </div>
          {trials.length === 0 ? (
            <div className="p-8 text-center text-sm text-zinc-400">
              No users have activated a free trial yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-400 bg-zinc-900/40">
                    <th className="py-3 px-4 font-medium">User</th>
                    <th className="py-3 px-4 font-medium">Device Fingerprint</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Expires</th>
                    {isSuperAdmin && <th className="py-3 px-4 font-medium text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {trials.map((t) => {
                    const daysLeft = Math.max(
                      0,
                      Math.ceil((new Date(t.expiresAt).getTime() - Date.now()) / 86_400_000),
                    );
                    return (
                      <tr key={t.id} className="hover:bg-zinc-900/30">
                        <td className="py-3 px-4 text-white">
                          {userEmailMap.get(t.userId) || t.userId}
                        </td>
                        <td className="py-3 px-4 font-mono text-zinc-400">{t.deviceFingerprint}</td>
                        <td className="py-3 px-4 font-mono uppercase">
                          <span
                            className={
                              t.status === 'active'
                                ? 'text-emerald-400'
                                : t.status === 'converted'
                                ? 'text-sky-400'
                                : 'text-red-400'
                            }
                          >
                            {t.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-zinc-300">
                          {new Date(t.expiresAt).toLocaleDateString()} ({daysLeft}d left)
                        </td>
                        {isSuperAdmin && (
                          <td className="py-3 px-4 text-right space-x-2">
                            <button
                              type="button"
                              onClick={() =>
                                void extendUserTrial(t.userId, 7, 'Extended 7 days by Super Admin')
                                  .then(onRefresh)
                                  .catch((e) => setErrorMsg(e.message))
                              }
                              className="px-2.5 py-1 rounded border border-zinc-700 text-zinc-200 hover:border-[#F97316]"
                            >
                              +7d Extend
                            </button>
                            {t.status === 'active' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void revokeUserTrial(t.userId, 'Revoked manually by Super Admin')
                                    .then(onRefresh)
                                    .catch((e) => setErrorMsg(e.message))
                                }
                                className="px-2.5 py-1 rounded border border-zinc-800 text-red-400 hover:border-red-700"
                              >
                                Revoke
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // mode === 'payment_methods'
  return (
    <div className="space-y-6">
      {notice && (
        <div className="bg-emerald-950/40 border border-emerald-800/70 text-emerald-200 px-4 py-2.5 rounded-lg text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" /> {notice}
        </div>
      )}
      {errorMsg && (
        <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-4 py-3 rounded-lg text-sm">
          {errorMsg}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-zinc-300">
          <Wallet className="w-4 h-4 text-[#F97316]" />
          <span>
            Configure real MTN Mobile Money Cameroon, Orange Money Cameroon, and International manual settlement channels in Neon (zero hardcoded details).
          </span>
        </div>
        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => {
              setCreatingMethod(true);
              setEditingMethod({
                id: '',
                name: '',
                providerCode: 'custom_manual',
                accountHolderName: '',
                registeredNumber: '',
                countryAvailability: 'CM',
                supportedCurrenciesCsv: 'XAF',
                instructions: '',
                internationalInstructions: '',
                referenceRequirements: 'Transaction ID / SMS Reference',
                receiptRequired: true,
                minAmount: 500,
                maxAmount: 5000000,
                enabled: false,
                displayOrder: paymentMethods.length + 1,
                notes: '',
              });
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F97316] text-white text-xs font-medium hover:bg-[#EA580C]"
          >
            <Plus className="w-3.5 h-3.5" /> Add Payment Method
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {paymentMethods.map((m) => (
          <div
            key={m.id}
            className={`bg-[#12161C] border rounded-xl p-5 flex flex-col justify-between space-y-4 ${
              m.enabled ? 'border-zinc-800/80' : 'border-amber-900/50'
            }`}
          >
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-white">{m.name}</h3>
                  <div className="text-[11px] font-mono text-zinc-500">
                    {m.providerCode} · {m.countryAvailability} · {m.supportedCurrenciesCsv}
                  </div>
                </div>
                <span
                  className={`text-[11px] font-mono uppercase ${
                    m.enabled ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {m.enabled ? 'ENABLED' : 'SETUP REQUIRED'}
                </span>
              </div>
              <div className="bg-[#0B0D10] border border-zinc-800/80 rounded-lg p-3 text-xs space-y-1 font-mono">
                <div>
                  <span className="text-zinc-500">Holder:</span>{' '}
                  <span className="text-zinc-200">{m.accountHolderName || 'Not configured'}</span>
                </div>
                <div>
                  <span className="text-zinc-500">Number/Acct:</span>{' '}
                  <span className="text-zinc-200">{m.registeredNumber || 'Not configured'}</span>
                </div>
                <div>
                  <span className="text-zinc-500">Receipt Required:</span>{' '}
                  <span className="text-zinc-200">{m.receiptRequired ? 'Yes' : 'Optional'}</span>
                </div>
              </div>
              {m.instructions && (
                <p className="text-xs text-zinc-400 line-clamp-3">{m.instructions}</p>
              )}
            </div>
            {isSuperAdmin && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCreatingMethod(false);
                    setEditingMethod(m);
                  }}
                  className="flex-1 py-1.5 px-3 rounded-lg border border-zinc-700 text-xs text-zinc-200 hover:border-[#F97316]"
                >
                  Configure & Enable
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void deletePaymentMethod(m.id).then(onRefresh).catch((e) => setErrorMsg(e.message))
                  }
                  className="p-1.5 rounded-lg border border-zinc-800 text-red-400 hover:border-red-700"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {editingMethod && (
        <form
          onSubmit={handleSaveMethod}
          className="bg-[#12161C] border border-zinc-700 rounded-xl p-6 space-y-4 text-sm"
        >
          <h3 className="font-semibold text-white">
            {creatingMethod ? 'Add Manual Payment Channel' : `Configure: ${editingMethod.name}`}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Display Name</span>
              <input
                required
                value={editingMethod.name}
                onChange={(e) => setEditingMethod({ ...editingMethod, name: e.target.value })}
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Provider Code</span>
              <input
                required
                value={editingMethod.providerCode}
                onChange={(e) => setEditingMethod({ ...editingMethod, providerCode: e.target.value })}
                placeholder="mtn_momo | orange_money | bank"
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Account Holder Name</span>
              <input
                value={editingMethod.accountHolderName}
                onChange={(e) =>
                  setEditingMethod({ ...editingMethod, accountHolderName: e.target.value })
                }
                placeholder="Configured legal entity or recipient name"
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Registered Number / Account / IBAN</span>
              <input
                value={editingMethod.registeredNumber}
                onChange={(e) =>
                  setEditingMethod({ ...editingMethod, registeredNumber: e.target.value })
                }
                placeholder="+237 6XX XXX XXX or merchant code"
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Countries (CSV or GLOBAL)</span>
              <input
                value={editingMethod.countryAvailability}
                onChange={(e) =>
                  setEditingMethod({ ...editingMethod, countryAvailability: e.target.value })
                }
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Supported Currencies (CSV)</span>
              <input
                value={editingMethod.supportedCurrenciesCsv}
                onChange={(e) =>
                  setEditingMethod({ ...editingMethod, supportedCurrenciesCsv: e.target.value })
                }
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Min Amount</span>
              <input
                type="number"
                value={editingMethod.minAmount}
                onChange={(e) =>
                  setEditingMethod({ ...editingMethod, minAmount: Number(e.target.value) })
                }
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Max Amount</span>
              <input
                type="number"
                value={editingMethod.maxAmount}
                onChange={(e) =>
                  setEditingMethod({ ...editingMethod, maxAmount: Number(e.target.value) })
                }
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Reference Requirements</span>
              <input
                value={editingMethod.referenceRequirements}
                onChange={(e) =>
                  setEditingMethod({ ...editingMethod, referenceRequirements: e.target.value })
                }
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
              />
            </label>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Local Payment Instructions</span>
              <textarea
                rows={3}
                value={editingMethod.instructions}
                onChange={(e) => setEditingMethod({ ...editingMethod, instructions: e.target.value })}
                placeholder="Exact USSD / MoMo / transfer instructions displayed to subscribers..."
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">International Payment Instructions</span>
              <textarea
                rows={3}
                value={editingMethod.internationalInstructions}
                onChange={(e) =>
                  setEditingMethod({ ...editingMethod, internationalInstructions: e.target.value })
                }
                placeholder="Cross-border remittance / diaspora instructions..."
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-zinc-800">
            <div className="flex gap-5 text-xs text-zinc-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingMethod.receiptRequired}
                  onChange={(e) =>
                    setEditingMethod({ ...editingMethod, receiptRequired: e.target.checked })
                  }
                  className="accent-[#F97316]"
                />
                Require Receipt Upload
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingMethod.enabled}
                  onChange={(e) => setEditingMethod({ ...editingMethod, enabled: e.target.checked })}
                  className="accent-[#F97316]"
                />
                Enable Channel for Subscribers
              </label>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingMethod(null);
                  setCreatingMethod(false);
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
                {saving ? 'Saving...' : 'Save Payment Method'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Auditable FX Rates & Notification Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSaveFx}
          className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-4 text-sm"
        >
          <div className="flex items-center gap-2 font-semibold text-white">
            <Coins className="w-4 h-4 text-[#F97316]" /> Explicit FX Conversion Rates (Quote: XAF)
          </div>
          <div className="grid grid-cols-2 gap-4">
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">1 USD = XAF</span>
              <input
                type="number"
                step="0.01"
                value={usdRate}
                onChange={(e) => setUsdRate(e.target.value)}
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">1 EUR = XAF</span>
              <input
                type="number"
                step="0.001"
                value={eurRate}
                onChange={(e) => setEurRate(e.target.value)}
                className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
              />
            </label>
          </div>
          {fxRates.length > 0 && isSuperAdmin && (
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg border border-zinc-700 text-xs font-medium text-white hover:border-[#F97316]"
            >
              Update FX Rates
            </button>
          )}
        </form>

        {notifCfg && (
          <form
            onSubmit={handleSaveNotif}
            className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-4 text-sm"
          >
            <div className="flex items-center gap-2 font-semibold text-white">
              <Bell className="w-4 h-4 text-[#F97316]" /> Notification Channels & Reminders
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-zinc-400">Sender Email</span>
                <input
                  value={notifCfg.senderEmail}
                  onChange={(e) => setNotifCfg({ ...notifCfg, senderEmail: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-1.5 font-mono text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-400">Sub Expiring Notice (Days)</span>
                <input
                  type="number"
                  value={notifCfg.subscriptionExpiringDaysBefore}
                  onChange={(e) =>
                    setNotifCfg({
                      ...notifCfg,
                      subscriptionExpiringDaysBefore: Number(e.target.value),
                    })
                  }
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-1.5 font-mono text-white"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-4 text-xs text-zinc-300">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={notifCfg.inAppEnabled}
                  onChange={(e) => setNotifCfg({ ...notifCfg, inAppEnabled: e.target.checked })}
                  className="accent-[#F97316]"
                />
                In-App
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={notifCfg.emailEnabled}
                  onChange={(e) => setNotifCfg({ ...notifCfg, emailEnabled: e.target.checked })}
                  className="accent-[#F97316]"
                />
                Email (SMTP)
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={notifCfg.smsEnabled}
                  onChange={(e) => setNotifCfg({ ...notifCfg, smsEnabled: e.target.checked })}
                  className="accent-[#F97316]"
                />
                SMS Webhook
              </label>
            </div>
            {isSuperAdmin && (
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg border border-zinc-700 text-xs font-medium text-white hover:border-[#F97316]"
              >
                Save Notification Settings
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
};
