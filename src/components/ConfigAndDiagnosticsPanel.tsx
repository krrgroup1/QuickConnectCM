import React, { useEffect, useState } from 'react';
import { CheckCircle2, Gauge, Save } from 'lucide-react';
import { resolveDiagnosticTicket, saveGlobalSettings } from '../lib/apiClient';
import { RuntimePlatformConfigSection } from './RuntimePlatformConfigSection';
import type { AuditLog, DiagnosticTicket, GlobalSettingsBundle } from '../types/vpn';

interface ConfigAndDiagnosticsPanelProps {
  currentUserRole?: string;
  settings: GlobalSettingsBundle;
  tickets: DiagnosticTicket[];
  auditLogs: AuditLog[];
  onRefresh: () => Promise<void>;
}

interface SpeedResult {
  downloadMbps: string;
  uploadMbps: string;
  pingMs: number;
  bytesTotal: number;
}

export const ConfigAndDiagnosticsPanel: React.FC<ConfigAndDiagnosticsPanelProps> = ({
  currentUserRole,
  settings,
  tickets,
  auditLogs,
  onRefresh,
}) => {
  const [apiBaseUrl, setApiBaseUrl] = useState(
    settings.app?.apiBaseUrl || 'https://quickconnectcm.online/api',
  );
  const [primaryDns, setPrimaryDns] = useState(settings.dns?.primaryDns || '1.1.1.1');
  const [secondaryDns, setSecondaryDns] = useState(settings.dns?.secondaryDns || '9.9.9.9');
  const [dohEnabled, setDohEnabled] = useState(settings.dns?.dohEnabled ?? true);
  const [defaultMtu, setDefaultMtu] = useState(settings.vpn?.defaultMtu ?? 1280);
  const [keepaliveSeconds, setKeepaliveSeconds] = useState(settings.vpn?.keepaliveSeconds ?? 25);
  const [healthCheckTimeoutMs, setHealthCheckTimeoutMs] = useState(
    settings.vpn?.healthCheckTimeoutMs ?? 3000,
  );
  const [trialDurationDays, setTrialDurationDays] = useState(
    settings.app?.trialDurationDays ?? 14,
  );
  const [minTrialEligibilityMb, setMinTrialEligibilityMb] = useState(
    settings.app?.minTrialEligibilityMb ?? 50,
  );
  const [minAndroidVersion, setMinAndroidVersion] = useState(
    settings.app?.minAndroidVersion || '1.0.0',
  );
  const [maintenanceMode, setMaintenanceMode] = useState(settings.app?.maintenanceMode ?? false);
  const [endpointSelectionPolicy, setEndpointSelectionPolicy] = useState(
    settings.vpn?.endpointSelectionPolicy || 'lowest_latency',
  );
  const [autoFailoverEnabled, setAutoFailoverEnabled] = useState(
    settings.vpn?.autoFailoverEnabled ?? true,
  );
  const [connectionTimeoutMs, setConnectionTimeoutMs] = useState(
    settings.vpn?.connectionTimeoutMs ?? 8000,
  );
  const [maxReconnectAttempts, setMaxReconnectAttempts] = useState(
    settings.vpn?.maxReconnectAttempts ?? settings.vpn?.maxRetries ?? 5,
  );
  const [networkChangeDetection, setNetworkChangeDetection] = useState(
    settings.vpn?.networkChangeDetection ?? true,
  );
  const [udpConnectivityCheck, setUdpConnectivityCheck] = useState(
    settings.vpn?.udpConnectivityCheck ?? true,
  );
  const [dataSaverDefaultEnabled, setDataSaverDefaultEnabled] = useState(
    settings.vpn?.dataSaverDefaultEnabled ?? true,
  );
  const [saverKeepaliveSeconds, setSaverKeepaliveSeconds] = useState(
    settings.vpn?.saverKeepaliveSeconds ?? 60,
  );
  const [saverMtu, setSaverMtu] = useState(settings.vpn?.saverMtu ?? 1280);
  const [blockAdsTrackersEnabled, setBlockAdsTrackersEnabled] = useState(
    settings.dns?.blockAdsTrackersEnabled ?? true,
  );
  const [adblockDnsPrimary, setAdblockDnsPrimary] = useState(
    settings.dns?.adblockDnsPrimary || '94.140.14.14',
  );
  const [adblockDnsSecondary, setAdblockDnsSecondary] = useState(
    settings.dns?.adblockDnsSecondary || '94.140.15.15',
  );

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [runningSpeed, setRunningSpeed] = useState(false);
  const [speedResult, setSpeedResult] = useState<SpeedResult | null>(null);

  useEffect(() => {
    setApiBaseUrl(settings.app?.apiBaseUrl || 'https://quickconnectcm.online/api');
    setPrimaryDns(settings.dns?.primaryDns || '1.1.1.1');
    setSecondaryDns(settings.dns?.secondaryDns || '9.9.9.9');
    setDohEnabled(settings.dns?.dohEnabled ?? true);
    setDefaultMtu(settings.vpn?.defaultMtu ?? 1280);
    setKeepaliveSeconds(settings.vpn?.keepaliveSeconds ?? 25);
    setHealthCheckTimeoutMs(settings.vpn?.healthCheckTimeoutMs ?? 3000);
    setTrialDurationDays(settings.app?.trialDurationDays ?? 14);
    setMinTrialEligibilityMb(settings.app?.minTrialEligibilityMb ?? 50);
    setMinAndroidVersion(settings.app?.minAndroidVersion || '1.0.0');
    setMaintenanceMode(settings.app?.maintenanceMode ?? false);
    setEndpointSelectionPolicy(settings.vpn?.endpointSelectionPolicy || 'lowest_latency');
    setAutoFailoverEnabled(settings.vpn?.autoFailoverEnabled ?? true);
    setConnectionTimeoutMs(settings.vpn?.connectionTimeoutMs ?? 8000);
    setMaxReconnectAttempts(settings.vpn?.maxReconnectAttempts ?? settings.vpn?.maxRetries ?? 5);
    setNetworkChangeDetection(settings.vpn?.networkChangeDetection ?? true);
    setUdpConnectivityCheck(settings.vpn?.udpConnectivityCheck ?? true);
    setDataSaverDefaultEnabled(settings.vpn?.dataSaverDefaultEnabled ?? true);
    setSaverKeepaliveSeconds(settings.vpn?.saverKeepaliveSeconds ?? 60);
    setSaverMtu(settings.vpn?.saverMtu ?? 1280);
    setBlockAdsTrackersEnabled(settings.dns?.blockAdsTrackersEnabled ?? true);
    setAdblockDnsPrimary(settings.dns?.adblockDnsPrimary || '94.140.14.14');
    setAdblockDnsSecondary(settings.dns?.adblockDnsSecondary || '94.140.15.15');
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    setErrorMsg(null);
    try {
      await saveGlobalSettings({
        app: {
          apiBaseUrl,
          trialDurationDays,
          minTrialEligibilityMb,
          dataWarningThresholdMb: settings.app?.dataWarningThresholdMb ?? 50,
          maintenanceMode,
          minAndroidVersion,
        },
        vpn: {
          defaultMtu,
          keepaliveSeconds,
          handshakeTimeoutMs: settings.vpn?.handshakeTimeoutMs ?? 10000,
          healthCheckTimeoutMs,
          maxRetries: maxReconnectAttempts,
          endpointSelectionPolicy,
          autoFailoverEnabled,
          connectionTimeoutMs,
          maxReconnectAttempts,
          networkChangeDetection,
          udpConnectivityCheck,
          dataSaverDefaultEnabled,
          saverKeepaliveSeconds,
          saverMtu,
        },
        dns: {
          primaryDns,
          secondaryDns,
          dohEnabled,
          blockAdsTrackersEnabled,
          adblockDnsPrimary,
          adblockDnsSecondary,
        },
        dataPolicies: settings.dataPolicies,
      });
      setSavedNotice(true);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save Neon settings');
    } finally {
      setSaving(false);
    }
  };

  const handleResolve = async (id: string) => {
    setErrorMsg(null);
    try {
      await resolveDiagnosticTicket(id);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to resolve diagnostic ticket');
    }
  };

  const handleRunLowDataSpeedTest = async () => {
    setRunningSpeed(true);
    try {
      const p0 = performance.now();
      await fetch('/api/v1/health');
      const pingMs = Math.round(performance.now() - p0);

      const dlBytes = 512 * 1024;
      const dlStart = performance.now();
      const dlResp = await fetch(`/api/v1/speedtest/download?bytes=${dlBytes}`);
      const dlBuf = await dlResp.arrayBuffer();
      const dlSec = Math.max((performance.now() - dlStart) / 1000, 0.001);
      const downloadMbps = ((dlBuf.byteLength * 8) / (dlSec * 1_000_000)).toFixed(2);

      const ulBytes = 512 * 1024;
      const ulPayload = new Uint8Array(ulBytes);
      const ulStart = performance.now();
      await fetch('/api/v1/speedtest/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: ulPayload,
      });
      const ulSec = Math.max((performance.now() - ulStart) / 1000, 0.001);
      const uploadMbps = ((ulBytes * 8) / (ulSec * 1_000_000)).toFixed(2);

      setSpeedResult({
        downloadMbps,
        uploadMbps,
        pingMs,
        bytesTotal: dlBuf.byteLength + ulBytes,
      });
    } finally {
      setRunningSpeed(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-zinc-800/80 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-white">
          Global Configuration & Diagnostics
        </h1>
        <p className="text-sm text-zinc-400">
          Tune WireGuard MTU, keepalive, DNS resolvers, 7-day trial rules, maintenance mode, and review leak diagnostics stored in Neon.
        </p>
      </div>

      {errorMsg && (
        <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-4 py-3 rounded-lg text-sm">
          {errorMsg}
        </div>
      )}

      {/* Global Settings Form */}
      <form
        onSubmit={handleSave}
        className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 space-y-6"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">Client & Fleet Parameters</h2>
          {savedNotice && (
            <span className="text-xs text-emerald-400 inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Saved to Neon PostgreSQL
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">API Base URL</span>
            <input
              required
              value={apiBaseUrl}
              onChange={(e) => setApiBaseUrl(e.target.value)}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Primary DNS (Cloudflare)</span>
            <input
              required
              value={primaryDns}
              onChange={(e) => setPrimaryDns(e.target.value)}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Secondary DNS (Quad9)</span>
            <input
              required
              value={secondaryDns}
              onChange={(e) => setSecondaryDns(e.target.value)}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Default Cellular MTU</span>
            <input
              type="number"
              value={defaultMtu}
              onChange={(e) => setDefaultMtu(Number(e.target.value))}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Persistent Keepalive (seconds)</span>
            <input
              type="number"
              value={keepaliveSeconds}
              onChange={(e) => setKeepaliveSeconds(Number(e.target.value))}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Health Check Timeout (ms)</span>
            <input
              type="number"
              value={healthCheckTimeoutMs}
              onChange={(e) => setHealthCheckTimeoutMs(Number(e.target.value))}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Trial Duration (days)</span>
            <input
              type="number"
              value={trialDurationDays}
              onChange={(e) => setTrialDurationDays(Number(e.target.value))}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Trial Eligibility Min Data (MB)</span>
            <input
              type="number"
              value={minTrialEligibilityMb}
              onChange={(e) => setMinTrialEligibilityMb(Number(e.target.value))}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Minimum Android App Version</span>
            <input
              required
              value={minAndroidVersion}
              onChange={(e) => setMinAndroidVersion(e.target.value)}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Endpoint Selection Policy</span>
            <select
              value={endpointSelectionPolicy}
              onChange={(e) => setEndpointSelectionPolicy(e.target.value)}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
            >
              <option value="lowest_latency">Lowest Latency (Cameroon First)</option>
              <option value="priority_weighted">Priority Weighted</option>
              <option value="carrier_affinity">Carrier Affinity (MTN / Orange)</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Connection Timeout (ms)</span>
            <input
              type="number"
              value={connectionTimeoutMs}
              onChange={(e) => setConnectionTimeoutMs(Number(e.target.value))}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Max Reconnect Attempts</span>
            <input
              type="number"
              value={maxReconnectAttempts}
              onChange={(e) => setMaxReconnectAttempts(Number(e.target.value))}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Data Saver Keepalive (0 = Off)</span>
            <input
              type="number"
              min={0}
              max={300}
              value={saverKeepaliveSeconds}
              onChange={(e) => setSaverKeepaliveSeconds(Number(e.target.value))}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Data Saver MTU (1180–1420)</span>
            <input
              type="number"
              min={1180}
              max={1420}
              value={saverMtu}
              onChange={(e) => setSaverMtu(Number(e.target.value))}
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Ad-Block Primary DNS</span>
            <input
              required
              value={adblockDnsPrimary}
              onChange={(e) => setAdblockDnsPrimary(e.target.value)}
              placeholder="94.140.14.14 or 10.8.0.1"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-zinc-400">Ad-Block Secondary DNS</span>
            <input
              required
              value={adblockDnsSecondary}
              onChange={(e) => setAdblockDnsSecondary(e.target.value)}
              placeholder="94.140.15.15"
              className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
            />
          </label>
        </div>

        <p className="text-xs text-zinc-400 leading-relaxed">
          Data Saver Mode reduces real wasted bytes by blocking ad/tracker/telemetry DNS lookups (pair with{' '}
          <code className="text-zinc-200">infrastructure/wireguard/adblock-dns.sh</code> on your VPS and set Ad-Block Primary DNS to{' '}
          <code className="text-zinc-200">10.8.0.1</code>) and reducing idle WireGuard keepalive traffic. It cannot bypass mobile carrier billing.
        </p>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-zinc-800/80">
          <div className="flex flex-wrap items-center gap-6 text-sm">
            <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={dataSaverDefaultEnabled}
                onChange={(e) => setDataSaverDefaultEnabled(e.target.checked)}
                className="accent-[#F97316]"
              />
              Data Saver Mode (Default ON)
            </label>
            <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={blockAdsTrackersEnabled}
                onChange={(e) => setBlockAdsTrackersEnabled(e.target.checked)}
                className="accent-[#F97316]"
              />
              Ad &amp; Tracker DNS Blocking
            </label>
            <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={dohEnabled}
                onChange={(e) => setDohEnabled(e.target.checked)}
                className="accent-[#F97316]"
              />
              Enable DNS-over-HTTPS (DoH)
            </label>
            <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoFailoverEnabled}
                onChange={(e) => setAutoFailoverEnabled(e.target.checked)}
                className="accent-[#F97316]"
              />
              Auto Server Failover
            </label>
            <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={networkChangeDetection}
                onChange={(e) => setNetworkChangeDetection(e.target.checked)}
                className="accent-[#F97316]"
              />
              Network Handover Detection
            </label>
            <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={udpConnectivityCheck}
                onChange={(e) => setUdpConnectivityCheck(e.target.checked)}
                className="accent-[#F97316]"
              />
              UDP Handshake Pre-Check
            </label>
            <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={maintenanceMode}
                onChange={(e) => setMaintenanceMode(e.target.checked)}
                className="accent-[#F97316]"
              />
              Maintenance Mode Notice
            </label>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#F97316] text-white text-sm font-medium hover:bg-[#EA580C] disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Global Config'}
          </button>
        </div>
      </form>

      {currentUserRole === 'super_admin' && <RuntimePlatformConfigSection />}

      {/* Bounded 1 MB Speed Check */}
      <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-white">
            Control-Plane Throughput Verification (~1 MB Cap)
          </h2>
          <p className="text-xs text-zinc-400">
            Executes a bounded 512 KB download + 512 KB upload test against /api/v1/speedtest without exceeding low-data limits.
          </p>
          {speedResult && (
            <div className="text-xs font-mono tabular-nums text-emerald-400 pt-1">
              Download {speedResult.downloadMbps} Mbps · Upload {speedResult.uploadMbps} Mbps · Ping {speedResult.pingMs} ms · {(speedResult.bytesTotal / 1024).toFixed(0)} KB consumed
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={handleRunLowDataSpeedTest}
          disabled={runningSpeed}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-zinc-700 text-sm text-white hover:border-[#F97316] whitespace-nowrap shrink-0"
        >
          <Gauge className="w-4 h-4 text-[#F97316]" />
          {runningSpeed ? 'Measuring...' : 'Run 1 MB Speed Check'}
        </button>
      </div>

      {/* Diagnostics Reports */}
      <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-800/80">
          <h2 className="text-base font-semibold text-white">Client Network & Leak Diagnostics</h2>
        </div>
        {tickets.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-400">
            No client diagnostic reports submitted yet. Reports from Android carrier handovers and DNS leak checks appear here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-400 bg-zinc-900/40">
                  <th className="py-3 px-4 font-medium">Carrier / Network</th>
                  <th className="py-3 px-4 font-medium">Leak & Handshake</th>
                  <th className="py-3 px-4 font-medium">Subject</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {tickets.map((d) => (
                  <tr key={d.id}>
                    <td className="py-3 px-4 text-xs">
                      <div className="text-white font-medium">{d.carrier}</div>
                      <div className="text-zinc-500 font-mono">
                        {d.networkType} · {d.latencyMs} ms
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono">
                      DNS Leak: {d.dnsLeakDetected ? 'YES' : 'NO'} · IPv6 Leak:{' '}
                      {d.ipv6LeakDetected ? 'YES' : 'NO'} · Handshake:{' '}
                      {d.handshakeOk ? 'OK' : 'FAIL'}
                    </td>
                    <td className="py-3 px-4 text-xs text-zinc-300">{d.subject}</td>
                    <td className="py-3 px-4 text-right">
                      {d.status === 'open' ? (
                        <button
                          type="button"
                          onClick={() => handleResolve(d.id)}
                          className="px-2.5 py-1 rounded-md border border-zinc-700 text-xs text-[#F97316] hover:border-[#F97316]"
                        >
                          Mark Resolved
                        </button>
                      ) : (
                        <span className="text-xs text-emerald-400">Resolved</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Audit Log Archive */}
      <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-800/80">
          <h2 className="text-base font-semibold text-white">Immutable Audit Archive</h2>
        </div>
        {auditLogs.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-400">No audit entries yet.</div>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <tbody className="divide-y divide-zinc-800/60">
                {auditLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 px-4 font-mono text-zinc-200 whitespace-nowrap">
                      {l.action}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-zinc-400 whitespace-nowrap">
                      {l.targetType}/{l.targetId}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-zinc-300">
                      {JSON.stringify(l.detail)}
                    </td>
                    <td className="py-2.5 px-4 text-zinc-500 text-right whitespace-nowrap">
                      {l.actorEmail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
