import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Code2,
  CreditCard,
  Database,
  FileUp,
  LogOut,
  MailWarning,
  RefreshCw,
  Server,
  Shield,
  Smartphone,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  activateMyTrial,
  fetchAvailableServersForUser,
  fetchBillingCatalog,
  fetchMyBilling,
  fetchReceiptPreview,
  markNotificationRead,
  requestAddonTopUp,
  resubmitPaymentEvidence,
  submitManualPaymentApi,
} from '../lib/apiClient';
import { DeveloperApiPortal } from './DeveloperApiPortal';
import { QcVpnDeviceApp } from './QcVpnDeviceApp';
import { PWAInstallButton } from './PWAInstallButton';
import type {
  AuthSessionUser,
  BillingCatalogResponse,
  PaymentMethodRow,
  PaymentSubmissionRow,
  SubscriptionPlan,
  UserBillingMeResponse,
  VpnServer,
} from '../types/vpn';

interface SubscriberPortalProps {
  user: AuthSessionUser;
  onLogout: () => Promise<void>;
}

function readFileAsBase64(file: File): Promise<{
  fileName: string;
  mimeType: string;
  base64Content: string;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64Content = result.includes(',') ? result.split(',')[1] || '' : result;
      resolve({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Content,
      });
    };
    reader.onerror = () => reject(new Error('Failed to read receipt file'));
    reader.readAsDataURL(file);
  });
}

export const SubscriberPortal: React.FC<SubscriberPortalProps> = ({ user, onLogout }) => {
  const [catalog, setCatalog] = useState<BillingCatalogResponse | null>(null);
  const [me, setMe] = useState<UserBillingMeResponse | null>(null);
  const [servers, setServers] = useState<VpnServer[]>([]);
  const [loading, setLoading] = useState(true);
  const [currency, setCurrency] = useState<'XAF' | 'USD' | 'EUR'>('XAF');

  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan | null>(null);
  const [selectedMethodId, setSelectedMethodId] = useState<string>('');
  const [payAmount, setPayAmount] = useState('');
  const [txReference, setTxReference] = useState('');
  const [senderNumber, setSenderNumber] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 16));
  const [userNotes, setUserNotes] = useState('');
  const [receiptFile, setReceiptFile] = useState<{
    fileName: string;
    mimeType: string;
    base64Content: string;
  } | null>(null);

  const [resubmitTarget, setResubmitTarget] = useState<PaymentSubmissionRow | null>(null);
  const [resubmitNotes, setResubmitNotes] = useState('');
  const [resubmitFile, setResubmitFile] = useState<{
    fileName: string;
    mimeType: string;
    base64Content: string;
  } | null>(null);

  const [receiptModal, setReceiptModal] = useState<{
    fileName: string;
    mimeType: string;
    dataUrl: string;
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [addonTxRef, setAddonTxRef] = useState('');
  const [selectedAddonId, setSelectedAddonId] = useState<string | null>(null);
  const [portalSection, setPortalSection] = useState<'vpn' | 'device' | 'developer'>('vpn');
  const [planCategoryFilter, setPlanCategoryFilter] = useState<
    'all' | 'vpn_consumer' | 'developer_api'
  >('all');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [cat, billing, srv] = await Promise.all([
        fetchBillingCatalog(),
        fetchMyBilling(),
        fetchAvailableServersForUser(),
      ]);
      setCatalog(cat);
      setMe(billing);
      setServers(srv.servers);
      if (cat.paymentMethods.length > 0 && !selectedMethodId) {
        setSelectedMethodId(cat.paymentMethods[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load subscription workspace');
    } finally {
      setLoading(false);
    }
  }, [selectedMethodId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectPlanForPayment = (plan: SubscriptionPlan) => {
    setSelectedPlan(plan);
    const price = plan.convertedPrices?.[currency] ?? plan.effectivePriceXaf ?? plan.priceXaf;
    setPayAmount(String(price));
    setNotice(null);
    setErrorMsg(null);
  };

  const handleCurrencyChange = (nextCurrency: 'XAF' | 'USD' | 'EUR') => {
    setCurrency(nextCurrency);
    if (selectedPlan) {
      const price =
        selectedPlan.convertedPrices?.[nextCurrency] ??
        selectedPlan.effectivePriceXaf ??
        selectedPlan.priceXaf;
      setPayAmount(String(price));
    }
  };

  const handleActivateTrial = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const fp = me?.devices[0]?.deviceFingerprint;
      await activateMyTrial(fp);
      setNotice('Your Free Trial is now active!');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not activate free trial');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan || !selectedMethodId) return;
    setSubmitting(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      await submitManualPaymentApi({
        planId: selectedPlan.id,
        paymentMethodId: selectedMethodId,
        amount: Number(payAmount),
        currency,
        transactionReference: txReference.trim(),
        senderNumber: senderNumber.trim(),
        paymentDate: new Date(paymentDate).toISOString(),
        userNotes: userNotes.trim(),
        receipt: receiptFile,
      });
      setNotice(
        'Manual payment submitted! Status is PENDING until a Super Admin verifies your transaction reference and receipt.',
      );
      setSelectedPlan(null);
      setTxReference('');
      setUserNotes('');
      setReceiptFile(null);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to submit manual payment');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resubmitTarget) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await resubmitPaymentEvidence(resubmitTarget.id, {
        userNotes: resubmitNotes.trim() || undefined,
        receipt: resubmitFile,
      });
      setResubmitTarget(null);
      setResubmitNotes('');
      setResubmitFile(null);
      setNotice('Additional evidence uploaded for review.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to upload additional evidence');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedMethod: PaymentMethodRow | undefined = catalog?.paymentMethods.find(
    (m) => m.id === selectedMethodId,
  );

  const tierMap = new Map((catalog?.tiers || []).map((t) => [t.id, t]));

  if (loading && !me) {
    return (
      <div className="min-h-screen bg-[#0B0D10] text-zinc-400 flex items-center justify-center text-sm">
        Loading your QC VPN Subscription Portal...
      </div>
    );
  }

  const ent = me?.entitlement;
  const trial = me?.trial;
  const activeSub = me?.activeSubscription;

  return (
    <div className="min-h-screen bg-[#0B0D10] text-zinc-100 flex flex-col">
      <header className="h-16 px-6 border-b border-zinc-800/80 bg-[#0E1116] flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="QC VPN" className="w-7 h-7 rounded-full shrink-0" />
          <span className="font-semibold text-white">QC VPN</span>
          <span className="text-xs text-zinc-500 hidden sm:inline">· Subscriber Portal</span>
        </div>
        <div className="flex items-center gap-3">
          <PWAInstallButton />
          <span className="text-xs font-mono text-zinc-400 hidden md:inline">{user.email}</span>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="p-2 rounded-lg border border-zinc-800 text-zinc-300 hover:text-white"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => void onLogout()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-800 text-xs text-zinc-300 hover:text-white"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto p-6 lg:p-8 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div className="inline-flex items-center gap-1 p-1 bg-[#12161C] border border-zinc-800 rounded-lg">
            <button
              type="button"
              onClick={() => setPortalSection('vpn')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                portalSection === 'vpn'
                  ? 'bg-zinc-800 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Shield className="w-3.5 h-3.5 text-[#F97316]" /> VPN Access &amp; 500 GB
            </button>
            <button
              type="button"
              onClick={() => setPortalSection('device')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                portalSection === 'device'
                  ? 'bg-zinc-800 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 text-emerald-400" /> QC VPN App
            </button>
            <button
              type="button"
              onClick={() => setPortalSection('developer')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                portalSection === 'developer'
                  ? 'bg-zinc-800 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Code2 className="w-3.5 h-3.5 text-[#F97316]" /> Developer API Keys &amp; Secrets
            </button>
          </div>
          <div className="text-xs font-mono text-zinc-500">
            Domains: quickconnectcm.online · quick-connect-cm-bmqv.vercel.app
          </div>
        </div>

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

        {ent?.status === 'expired' && (
          <div className="bg-red-950/40 border border-red-700/80 text-red-200 px-5 py-4 rounded-xl text-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold text-sm text-white">
                  Subscription Expired — All VPN &amp; Developer API Activity Stopped
                </div>
                <p className="text-red-200/80">
                  Your plan reached its automatic expiration timestamp. Active WireGuard peers have been revoked and any Developer API keys are paused until you renew or upgrade below.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPortalSection('vpn')}
              className="px-3.5 py-2 rounded-lg bg-[#F97316] text-white font-medium hover:bg-[#EA580C]"
            >
              Renew or Upgrade Plan
            </button>
          </div>
        )}

        {ent?.clock?.isExpiringSoon && !ent.clock.isExpired && (
          <div className="bg-amber-950/40 border border-amber-700/70 text-amber-200 px-5 py-3.5 rounded-xl text-xs flex items-center gap-2.5">
            <MailWarning className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>Plan Expiring Soon:</strong> Only{' '}
              <span className="font-mono">{ent.clock.daysRemaining}d ({ent.clock.hoursRemaining}h)</span>{' '}
              remaining before automatic service stop. A renewal reminder alert is sent to{' '}
              <span className="font-mono">{user.email}</span>.
            </span>
          </div>
        )}

        {portalSection === 'developer' ? (
          <DeveloperApiPortal
            onJumpToPlans={() => {
              setPortalSection('vpn');
              setPlanCategoryFilter('developer_api');
            }}
          />
        ) : portalSection === 'device' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5">
              <QcVpnDeviceApp
                servers={servers}
                userEmail={user.email}
                deviceIdLabel={me?.devices?.[0]?.deviceFingerprint ?? null}
                usedBytesDownload={me?.usageSummary?.usedBytesDownload ?? 0}
                usedBytesUpload={me?.usageSummary?.usedBytesUpload ?? 0}
                entitlementStatus={ent?.status ?? null}
                expiresAt={ent?.expiresAt ?? null}
                onSignOut={() => void onLogout()}
                onOpenPlans={() => setPortalSection('vpn')}
                framed={true}
              />
            </div>
            <div className="lg:col-span-7 bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 space-y-4">
              <h2 className="text-lg font-semibold text-white">QC VPN Device Interface</h2>
              <p className="text-sm text-zinc-300 leading-relaxed">
                This matches the exact layout of the installed <strong>QC VPN</strong> Android app
                using live data from Neon PostgreSQL — real observed IP, real metered upload/download
                counters, real carrier MTU profiles, and real online WireGuard VPS nodes only.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3.5 space-y-1">
                  <div className="font-semibold text-white">Zero Simulated Data</div>
                  <div className="text-zinc-400">
                    If zero WireGuard VPS nodes are registered in Server Fleet, the selector shows
                    &ldquo;No Online VPS Yet&rdquo; rather than fake servers.
                  </div>
                </div>
                <div className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3.5 space-y-1">
                  <div className="font-semibold text-white">Full OS Tunneling on Android</div>
                  <div className="text-zinc-400">
                    Install the signed Android APK / Google Play package (<code className="text-zinc-200">com.quickconnect.cm</code>)
                    for real <code className="text-zinc-200">VpnService</code> WireGuard encryption.
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setPortalSection('vpn')}
                  className="px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-medium"
                >
                  Manage Plan &amp; 500 GB Quota
                </button>
                <PWAInstallButton />
              </div>
            </div>
          </div>
        ) : (
          <>

        {/* Current Entitlement & 7-Day Trial Overview */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-xs font-mono uppercase text-zinc-400">
                  Server-Enforced VPN Entitlement
                </div>
                <h1 className="text-xl font-semibold text-white mt-1">
                  {activeSub
                    ? activeSub.plan?.name || 'Active Subscription'
                    : ent?.sourceType === 'free_trial'
                    ? `${trial?.durationDays || 7}-Day Free Trial`
                    : ent?.plan?.name || 'Free Web Tier'}
                </h1>
              </div>
              <span
                className={`px-2.5 py-1 rounded text-xs font-mono uppercase border ${
                  ent?.status === 'enabled'
                    ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300'
                    : 'border-red-700/60 bg-red-950/40 text-red-300'
                }`}
              >
                {ent?.status.replace(/_/g, ' ') || 'UNKNOWN'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs font-mono">
              <div className="bg-[#0B0D10] border border-zinc-800/80 rounded-lg p-3">
                <div className="text-zinc-500">Speed Limit</div>
                <div className="text-white text-sm mt-0.5">
                  {ent?.unlimitedBandwidth || ent?.bandwidthLimitMbps === 0
                    ? 'Uncapped'
                    : `${ent?.bandwidthLimitMbps || 0} Mbps`}
                </div>
              </div>
              <div className="bg-[#0B0D10] border border-zinc-800/80 rounded-lg p-3">
                <div className="text-zinc-500">Data Quota</div>
                <div className="text-white text-sm mt-0.5">
                  {ent?.unlimitedData ? 'Unlimited' : `${ent?.dataQuotaGb || 0} GB`}
                </div>
              </div>
              <div className="bg-[#0B0D10] border border-zinc-800/80 rounded-lg p-3">
                <div className="text-zinc-500">Devices / Conn</div>
                <div className="text-white text-sm mt-0.5">
                  {ent?.maxDevices || 0} dev · {ent?.maxConnections || 0} conn
                </div>
              </div>
              <div className="bg-[#0B0D10] border border-zinc-800/80 rounded-lg p-3">
                <div className="text-zinc-500">Remaining Time</div>
                <div className="text-white text-sm mt-0.5">
                  {ent?.expiresAt && ent.clock
                    ? ent.clock.isExpired
                      ? 'Expired'
                      : `${ent.clock.daysRemaining}d (${ent.clock.hoursRemaining}h)`
                    : 'Ongoing'}
                </div>
              </div>
            </div>

            {ent?.expiresAt && (
              <div className="text-xs text-zinc-400 flex items-center gap-2 pt-1">
                <Clock className="w-3.5 h-3.5 text-[#F97316]" />
                <span>
                  {activeSub ? 'Subscription' : 'Trial'} expires on{' '}
                  <strong className="text-zinc-200">{new Date(ent.expiresAt).toLocaleString()}</strong>
                </span>
              </div>
            )}
          </div>

          {/* 7-Day Free Trial Box */}
          <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 flex flex-col justify-between space-y-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Sparkles className="w-4 h-4 text-[#F97316]" />
                {catalog?.trialPolicy.trialDurationDays || 7}-Day Free Trial
              </div>
              {!trial ? (
                <p className="text-xs text-zinc-400 leading-relaxed">
                  {catalog?.trialPolicy.trialsEnabled
                    ? `Try premium WireGuard nodes for ${catalog.trialPolicy.trialDurationDays} days (${catalog.trialPolicy.trialDataQuotaGb} GB, up to ${catalog.trialPolicy.trialMaxDevices} devices). Automatically expires when elapsed.`
                    : 'Free trials are currently disabled.'}
                </p>
              ) : (
                <div className="space-y-1 text-xs font-mono">
                  <div className="text-zinc-300">
                    Status:{' '}
                    <span
                      className={
                        trial.status === 'active' ? 'text-emerald-400' : 'text-amber-400'
                      }
                    >
                      {trial.status.toUpperCase()}
                    </span>
                  </div>
                  <div className="text-zinc-400">
                    {trial.status === 'active' && trial.clock
                      ? `${trial.clock.daysRemaining}d (${trial.clock.hoursRemaining}h) remaining`
                      : `Ended ${new Date(trial.expiresAt).toLocaleDateString()}`}
                  </div>
                  {trial.revokeReason && (
                    <div className="text-red-400 font-sans">Note: {trial.revokeReason}</div>
                  )}
                </div>
              )}
            </div>

            {!trial && catalog?.trialPolicy.trialsEnabled && !activeSub && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleActivateTrial()}
                className="w-full py-2.5 px-4 rounded-lg bg-[#F97316] text-white text-xs font-medium hover:bg-[#EA580C] disabled:opacity-50"
              >
                {submitting
                  ? 'Activating...'
                  : `Activate ${catalog.trialPolicy.trialDurationDays}-Day Free Trial`}
              </button>
            )}
          </div>
        </div>

        {/* Measured VPN Service Data Allowance & Extra Data Add-Ons */}
        {me?.usageSummary && (
          <section className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-mono uppercase text-zinc-400">
                  <Database className="w-4 h-4 text-[#F97316]" />
                  VPN Service Data Allowance (Metered on WireGuard Gateway)
                </div>
                <div className="mt-1.5 flex items-baseline gap-3">
                  <span className="text-2xl font-semibold font-mono tabular-nums text-white">
                    {me.usageSummary.unlimitedData
                      ? `${me.usageSummary.usedGb.toFixed(2)} GB used`
                      : `${me.usageSummary.remainingGb.toFixed(2)} GB remaining`}
                  </span>
                  {!me.usageSummary.unlimitedData && (
                    <span className="text-xs font-mono text-zinc-400">
                      of {me.usageSummary.allowanceGb.toFixed(1)} GB total allowance (
                      {me.usageSummary.percentUsed.toFixed(1)}% consumed)
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px] font-mono">
                <span className="px-2.5 py-1 rounded border border-zinc-800 bg-[#0B0D10] text-zinc-300">
                  UP {(me.usageSummary.usedBytesUpload / (1024 * 1024)).toFixed(1)} MB
                </span>
                <span className="px-2.5 py-1 rounded border border-zinc-800 bg-[#0B0D10] text-zinc-300">
                  DOWN {(me.usageSummary.usedBytesDownload / (1024 * 1024)).toFixed(1)} MB
                </span>
                {me.usageSummary.bonusDataGb > 0 && (
                  <span className="px-2.5 py-1 rounded border border-emerald-800/60 bg-emerald-950/30 text-emerald-300">
                    +{me.usageSummary.bonusDataGb} GB Add-On
                  </span>
                )}
                {me.usageSummary.throttled && (
                  <span className="px-2.5 py-1 rounded border border-amber-700/60 bg-amber-950/40 text-amber-300">
                    THROTTLED ({me.usageSummary.throttleLimitMbps} Mbps)
                  </span>
                )}
                {me.usageSummary.quotaExceeded && !me.usageSummary.throttled && (
                  <span className="px-2.5 py-1 rounded border border-red-700/60 bg-red-950/40 text-red-300">
                    QUOTA REACHED
                  </span>
                )}
              </div>
            </div>

            {!me.usageSummary.unlimitedData && (
              <div className="space-y-2">
                <div className="h-2.5 w-full rounded-full bg-zinc-900 overflow-hidden border border-zinc-800">
                  <div
                    className={`h-full transition-all ${
                      me.usageSummary.percentUsed >= 95
                        ? 'bg-red-500'
                        : me.usageSummary.percentUsed >= 75
                        ? 'bg-amber-500'
                        : 'bg-[#F97316]'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(2, me.usageSummary.percentUsed))}%` }}
                  />
                </div>
                <p className="text-xs text-zinc-400">
                  Note: QC VPN&apos;s VPN service allowance meters encrypted tunnel traffic across
                  our WireGuard servers. Standard MTN or Orange Cameroon mobile data connectivity is still
                  required unless you are using an active carrier-sponsored access arrangement.
                </p>
              </div>
            )}

            {(me.addons || []).length > 0 && !me.usageSummary.unlimitedData && (
              <div className="pt-4 border-t border-zinc-800/80 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Need More Allowance? Request an Extra Data Add-On
                  </h3>
                  <span className="text-[11px] text-zinc-500 font-mono">
                    Reviewed by Super Admin
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {me.addons!.map((addon) => {
                    const isPicked = selectedAddonId === addon.id;
                    return (
                      <div
                        key={addon.id}
                        className={`p-3.5 rounded-lg border bg-[#0B0D10] flex flex-col justify-between gap-2.5 ${
                          isPicked ? 'border-[#F97316]' : 'border-zinc-800'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-semibold text-white">
                              +{addon.extraDataGb} GB
                            </span>
                            <span className="text-xs font-mono text-[#F97316]">
                              {addon.priceXaf.toLocaleString()} XAF
                            </span>
                          </div>
                          <div className="text-xs font-medium text-zinc-300 mt-0.5">{addon.name}</div>
                          <p className="text-[11px] text-zinc-500 mt-1">{addon.description}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAddonId(isPicked ? null : addon.id);
                            setAddonTxRef('');
                          }}
                          className={`w-full py-1.5 rounded text-xs font-medium border ${
                            isPicked
                              ? 'border-[#F97316] bg-[#F97316] text-white'
                              : 'border-zinc-700 text-zinc-200 hover:border-[#F97316]'
                          }`}
                        >
                          {isPicked ? 'Cancel Top-Up' : `Select +${addon.extraDataGb} GB`}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {selectedAddonId && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!addonTxRef.trim()) {
                        setErrorMsg('Please enter your MoMo/Orange Money transaction reference.');
                        return;
                      }
                      setSubmitting(true);
                      setErrorMsg(null);
                      setNotice(null);
                      try {
                        const res = await requestAddonTopUp(selectedAddonId, {
                          transactionReference: addonTxRef.trim(),
                        });
                        setNotice(res.message);
                        setSelectedAddonId(null);
                        setAddonTxRef('');
                        await loadAll();
                      } catch (err) {
                        setErrorMsg(
                          err instanceof Error ? err.message : 'Failed to request extra data add-on',
                        );
                      } finally {
                        setSubmitting(false);
                      }
                    }}
                    className="flex flex-col sm:flex-row gap-2 pt-2"
                  >
                    <input
                      required
                      value={addonTxRef}
                      onChange={(e) => setAddonTxRef(e.target.value)}
                      placeholder="Enter MoMo / Orange Money Transaction Reference..."
                      className="flex-1 bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-white"
                    />
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-xs font-medium hover:bg-[#EA580C] disabled:opacity-50"
                    >
                      {submitting ? 'Submitting...' : 'Submit Top-Up Request'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </section>
        )}

        {/* Subscription Plans Catalog */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white">Available Subscription Plans</h2>
              <p className="text-xs text-zinc-400">
                Select a VPN or Developer API plan to view dynamic payment instructions and submit your receipt for Super Admin verification.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 p-1 bg-[#12161C] border border-zinc-800 rounded-lg">
                {(
                  [
                    ['all', 'All Plans'],
                    ['vpn_consumer', 'Consumer VPN'],
                    ['developer_api', 'Developer API & Bundles'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPlanCategoryFilter(key)}
                    className={`px-2.5 py-1 rounded text-xs font-medium ${
                      planCategoryFilter === key
                        ? 'bg-zinc-800 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="inline-flex items-center gap-1 p-1 bg-[#12161C] border border-zinc-800 rounded-lg">
                {(['XAF', 'USD', 'EUR'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => handleCurrencyChange(c)}
                    className={`px-3 py-1 rounded text-xs font-mono ${
                      currency === c ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {(catalog?.plans || [])
              .filter((plan) => {
                if (planCategoryFilter === 'all') return true;
                if (planCategoryFilter === 'developer_api') {
                  return plan.planCategory === 'developer_api' || plan.planCategory === 'bundle';
                }
                return plan.planCategory !== 'developer_api';
              })
              .map((plan) => {
                const tier = plan.tierId ? tierMap.get(plan.tierId) : undefined;
                const price =
                  plan.convertedPrices?.[currency] ?? plan.effectivePriceXaf ?? plan.priceXaf;
                const isSelected = selectedPlan?.id === plan.id;

                return (
                  <div
                    key={plan.id}
                    className={`bg-[#12161C] border rounded-xl p-5 flex flex-col justify-between space-y-4 ${
                      isSelected ? 'border-[#F97316]' : 'border-zinc-800/80'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-semibold text-white">{plan.name}</h3>
                          <div className="text-[11px] font-mono text-zinc-500 uppercase">
                            {plan.planCategory === 'developer_api'
                              ? 'DEVELOPER API'
                              : plan.planCategory === 'bundle'
                              ? 'VPN + API BUNDLE'
                              : tier
                              ? `${tier.name} · ${tier.serviceStandard}`
                              : plan.billingPeriod}
                          </div>
                        </div>
                        <span className="text-[11px] font-mono text-zinc-400 uppercase">
                          {plan.durationDays === 0 ? 'FREE' : `${plan.durationDays}d`}
                        </span>
                      </div>

                      <div className="text-2xl font-semibold font-mono tabular-nums text-white">
                        {price === 0 ? 'FREE' : `${price.toLocaleString()} ${currency}`}
                      </div>

                      {plan.description && (
                        <p className="text-xs text-zinc-400">{plan.description}</p>
                      )}

                      <ul className="text-xs text-zinc-300 space-y-1 font-mono pt-2 border-t border-zinc-800/60">
                        <li>
                          Speed:{' '}
                          {plan.unlimitedBandwidth || plan.bandwidthLimitMbps === 0
                            ? 'Uncapped'
                            : `${plan.bandwidthLimitMbps} Mbps`}
                        </li>
                        <li>
                          Quota: {plan.unlimitedData ? 'Unlimited' : `${plan.dataQuotaGb} GB`}
                        </li>
                        <li>
                          {plan.maxDevices} devices · {plan.maxSimultaneousConnections} conn
                        </li>
                        {(plan.apiMaxKeys || 0) > 0 && (
                          <li className="text-[#F97316]">
                            API: {plan.apiMaxProjects} proj · {plan.apiMaxKeys} keys ·{' '}
                            {(plan.apiMonthlyRequestLimit || 0).toLocaleString()} req/mo
                          </li>
                        )}
                        {plan.featuresJson.slice(0, 3).map((f) => (
                          <li key={f} className="font-sans text-zinc-400">
                            · {f}
                          </li>
                        ))}
                      </ul>
                    </div>

                    {plan.priceXaf > 0 && (
                      <button
                        type="button"
                        onClick={() => selectPlanForPayment(plan)}
                        className="w-full py-2 px-3 rounded-lg bg-[#F97316] text-white text-xs font-medium hover:bg-[#EA580C]"
                      >
                        Select &amp; Pay Manually
                      </button>
                    )}
                  </div>
                );
              })}
          </div>
        </section>

        {/* Manual Payment Instructions & Evidence Upload */}
        {selectedPlan && (
          <form
            onSubmit={handlePaymentSubmit}
            className="bg-[#12161C] border border-[#F97316]/60 rounded-xl p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-4 border-b border-zinc-800 pb-3">
              <div>
                <h3 className="text-base font-semibold text-white flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-[#F97316]" /> Submit Manual Payment for{' '}
                  {selectedPlan.name}
                </h3>
                <p className="text-xs text-zinc-400">
                  Transfer the amount using one of the enabled channels below, then submit your transaction reference and receipt. VPN activates after Super Admin approval.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPlan(null)}
                className="text-xs text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
            </div>

            {(catalog?.paymentMethods || []).length === 0 ? (
              <div className="bg-amber-950/30 border border-amber-800/60 text-amber-200 p-4 rounded-lg text-xs">
                No manual payment channels are enabled by the Super Admin yet. Please ask the administrator to configure MTN Mobile Money / Orange Money / International payment methods.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Dynamic Payment Channel Instructions */}
                  <div className="space-y-3">
                    <label className="block space-y-1 text-xs">
                      <span className="text-zinc-400">Choose Payment Channel</span>
                      <select
                        value={selectedMethodId}
                        onChange={(e) => setSelectedMethodId(e.target.value)}
                        className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                      >
                        {catalog!.paymentMethods.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.countryAvailability} · {m.supportedCurrenciesCsv})
                          </option>
                        ))}
                      </select>
                    </label>

                    {selectedMethod && (
                      <div className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-4 space-y-2.5 text-xs">
                        <div className="font-semibold text-white">{selectedMethod.name}</div>
                        <div className="grid grid-cols-2 gap-2 font-mono">
                          <div>
                            <div className="text-zinc-500">Account Holder</div>
                            <div className="text-zinc-200">{selectedMethod.accountHolderName}</div>
                          </div>
                          <div>
                            <div className="text-zinc-500">Payment Number / Account</div>
                            <div className="text-[#F97316]">{selectedMethod.registeredNumber}</div>
                          </div>
                        </div>
                        {selectedMethod.instructions && (
                          <div className="text-zinc-300 whitespace-pre-wrap pt-1 border-t border-zinc-800/80">
                            {selectedMethod.instructions}
                          </div>
                        )}
                        {selectedMethod.internationalInstructions && (
                          <div className="text-zinc-400 whitespace-pre-wrap pt-1 border-t border-zinc-800/80">
                            <span className="text-zinc-300 font-medium">International:</span>{' '}
                            {selectedMethod.internationalInstructions}
                          </div>
                        )}
                        {selectedMethod.referenceRequirements && (
                          <div className="text-zinc-500">
                            Reference needed: {selectedMethod.referenceRequirements}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Evidence Submission Fields */}
                  <div className="space-y-3 text-xs">
                    <div className="grid grid-cols-2 gap-3">
                      <label className="space-y-1">
                        <span className="text-zinc-400">Amount Paid ({currency})</span>
                        <input
                          type="number"
                          required
                          value={payAmount}
                          onChange={(e) => setPayAmount(e.target.value)}
                          className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-zinc-400">Payment Date & Time</span>
                        <input
                          type="datetime-local"
                          required
                          value={paymentDate}
                          onChange={(e) => setPaymentDate(e.target.value)}
                          className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                        />
                      </label>
                    </div>
                    <label className="block space-y-1">
                      <span className="text-zinc-400">
                        Transaction ID / Payment Reference (Unique)
                      </span>
                      <input
                        required
                        minLength={3}
                        value={txReference}
                        onChange={(e) => setTxReference(e.target.value)}
                        placeholder="e.g. MP260405.1234.A98765"
                        className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-zinc-400">
                        Sender Phone Number / Account Identifier
                      </span>
                      <input
                        required
                        minLength={4}
                        value={senderNumber}
                        onChange={(e) => setSenderNumber(e.target.value)}
                        placeholder="+237 6XXXXXXXX"
                        className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-zinc-400">
                        Payment Receipt / Screenshot (PNG, JPG, WEBP, PDF · max 2 MB){' '}
                        {selectedMethod?.receiptRequired ? '(Required)' : '(Optional)'}
                      </span>
                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-zinc-700 text-zinc-200 hover:border-[#F97316] cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{receiptFile ? receiptFile.fileName : 'Choose Receipt File'}</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,application/pdf"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              if (file.size > 2 * 1024 * 1024) {
                                setErrorMsg('Receipt must be 2 MB or smaller.');
                                return;
                              }
                              const encoded = await readFileAsBase64(file);
                              setReceiptFile(encoded);
                            }}
                          />
                        </label>
                      </div>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-zinc-400">Notes (Optional)</span>
                      <input
                        value={userNotes}
                        onChange={(e) => setUserNotes(e.target.value)}
                        placeholder="Any extra confirmation details..."
                        className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-2.5 px-4 rounded-lg bg-[#F97316] text-white font-medium hover:bg-[#EA580C] disabled:opacity-50"
                    >
                      {submitting ? 'Submitting Payment Evidence...' : 'Submit Payment for Approval'}
                    </button>
                  </div>
                </div>
              </>
            )}
          </form>
        )}

        {/* Payment Submissions & History + Notifications */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-800/80 font-semibold text-sm text-white">
              Your Payment Submissions & Verification Status
            </div>
            {(me?.submissions || []).length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-400">
                No manual payment submissions yet. Select a paid plan above when ready to upgrade.
              </div>
            ) : (
              <div className="divide-y divide-zinc-800/60">
                {me!.submissions.map((s) => (
                  <div key={s.id} className="p-4 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-medium text-white">{s.planName}</span>{' '}
                        <span className="text-zinc-500">· {s.paymentMethodName}</span>
                      </div>
                      <span
                        className={`font-mono uppercase ${
                          s.status === 'approved'
                            ? 'text-emerald-400'
                            : s.status === 'rejected'
                            ? 'text-red-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {s.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className="font-mono text-zinc-400 flex flex-wrap gap-3">
                      <span>Ref: {s.transactionReference}</span>
                      <span>
                        Amount: {s.amount.toLocaleString()} {s.currency}
                      </span>
                      <span>{new Date(s.createdAt).toLocaleString()}</span>
                    </div>
                    {s.rejectionReason && (
                      <div className="bg-red-950/30 border border-red-900/50 text-red-200 px-3 py-2 rounded">
                        Rejection reason: {s.rejectionReason}
                      </div>
                    )}
                    {s.status === 'additional_evidence_requested' && (
                      <div className="bg-amber-950/30 border border-amber-800/50 text-amber-200 px-3 py-2 rounded space-y-2">
                        <div className="flex items-center gap-1.5 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5" /> Additional Evidence Requested:{' '}
                          {s.additionalEvidencePrompt}
                        </div>
                        <button
                          type="button"
                          onClick={() => setResubmitTarget(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-600 text-white"
                        >
                          <FileUp className="w-3 h-3" /> Upload Additional Proof
                        </button>
                      </div>
                    )}
                    {(s.receipts || []).length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {s.receipts!.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={async () => {
                              const prev = await fetchReceiptPreview(r.id);
                              setReceiptModal({
                                fileName: prev.fileName,
                                mimeType: prev.mimeType,
                                dataUrl: prev.dataUrl,
                              });
                            }}
                            className="px-2 py-1 rounded border border-zinc-700 text-zinc-300 hover:border-[#F97316]"
                          >
                            View Receipt: {r.fileName}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-800/80 flex items-center justify-between">
              <span className="font-semibold text-sm text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#F97316]" /> Notifications
              </span>
              {(me?.unreadNotifications || 0) > 0 && (
                <span className="text-[11px] font-mono text-[#F97316]">
                  {me!.unreadNotifications} unread
                </span>
              )}
            </div>
            {(me?.notifications || []).length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-400">No notifications yet.</div>
            ) : (
              <div className="divide-y divide-zinc-800/60 max-h-96 overflow-y-auto">
                {me!.notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-4 space-y-1 text-xs ${!n.readAt ? 'bg-zinc-900/40' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-white">{n.title}</span>
                      {!n.readAt && (
                        <button
                          type="button"
                          onClick={() => void markNotificationRead(n.id).then(loadAll)}
                          className="text-[11px] text-[#F97316] hover:underline"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                    <p className="text-zinc-400">{n.body}</p>
                    <div className="text-[10px] font-mono text-zinc-500">
                      {new Date(n.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Resubmit Additional Evidence Form */}
        {resubmitTarget && (
          <form
            onSubmit={handleResubmit}
            className="bg-[#12161C] border border-amber-700 rounded-xl p-5 space-y-3 text-xs"
          >
            <div className="flex justify-between">
              <h3 className="font-semibold text-white">
                Upload Additional Proof for {resubmitTarget.transactionReference}
              </h3>
              <button
                type="button"
                onClick={() => setResubmitTarget(null)}
                className="text-zinc-400 hover:text-white"
              >
                Close
              </button>
            </div>
            <input
              value={resubmitNotes}
              onChange={(e) => setResubmitNotes(e.target.value)}
              placeholder="Updated explanation or clarification..."
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
            />
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setResubmitFile(await readFileAsBase64(file));
              }}
              className="text-zinc-300"
            />
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-[#F97316] text-white font-medium"
            >
              Submit Additional Evidence
            </button>
          </form>
        )}

        {/* Enforced Server Access */}
        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-800/80 flex items-center gap-2 font-semibold text-sm text-white">
            <Server className="w-4 h-4 text-[#F97316]" /> Server Locations Unlocked by Your Plan
          </div>
          {servers.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-400">
              No online WireGuard servers registered yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4">
              {servers.map((srv) => (
                <div
                  key={srv.id}
                  className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3.5 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-medium text-white">
                      {srv.countryCode} · {srv.city}
                    </div>
                    <div className="text-zinc-500 font-mono">
                      {srv.name} · {srv.tier.toUpperCase()}
                    </div>
                  </div>
                  <span
                    className={`font-mono uppercase ${
                      srv.allowedForUser ? 'text-emerald-400' : 'text-zinc-500'
                    }`}
                  >
                    {srv.allowedForUser ? 'UNLOCKED' : 'UPGRADE REQUIRED'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
          </>
        )}
      </main>

      {receiptModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-6">
          <div className="max-w-2xl w-full bg-[#12161C] border border-zinc-700 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-zinc-800 flex items-center justify-between">
              <span className="text-sm font-medium text-white">{receiptModal.fileName}</span>
              <button
                type="button"
                onClick={() => setReceiptModal(null)}
                className="text-xs px-3 py-1 rounded border border-zinc-700 text-zinc-200"
              >
                Close
              </button>
            </div>
            <div className="p-4 bg-[#0B0D10] flex justify-center max-h-[75vh] overflow-auto">
              {receiptModal.mimeType === 'application/pdf' ? (
                <iframe src={receiptModal.dataUrl} title={receiptModal.fileName} className="w-full h-[65vh]" />
              ) : (
                <img
                  src={receiptModal.dataUrl}
                  alt={receiptModal.fileName}
                  className="max-w-full max-h-[65vh] object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
