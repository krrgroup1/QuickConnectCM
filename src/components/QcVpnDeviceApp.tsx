import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Copy,
  Fingerprint,
  Globe,
  LogOut,
  Menu,
  Plus,
  Power,
  Radar,
  RefreshCw,
  Search,
  Share2,
  Shield,
  ShieldCheck,
  Sliders,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import type { SiteConfig } from '../types/vpn';

export interface DeviceServerOption {
  id: string;
  name: string;
  tier: string;
  endpointHost: string;
  udpPort: number;
  status: string;
  country: string;
  countryCode: string;
  city: string;
}

export interface CarrierProfileOption {
  id: string;
  carrierName: string;
  mccMnc?: string;
  recommendedMtu?: number;
  keepaliveSeconds?: number;
  apnHint?: string | null;
  enabled?: boolean;
}

interface AppConfigPayload {
  appSettings?: {
    minAndroidVersion?: string;
    maintenanceMode?: boolean;
  } | null;
  vpnSettings?: {
    defaultMtu?: number;
    keepaliveSeconds?: number;
    udpConnectivityCheck?: boolean;
    dataSaverDefaultEnabled?: boolean;
    saverKeepaliveSeconds?: number;
    saverMtu?: number;
  } | null;
  dnsSettings?: {
    primaryDns?: string;
    secondaryDns?: string;
    dohEnabled?: boolean;
    blockAdsTrackersEnabled?: boolean;
    adblockDnsPrimary?: string;
    adblockDnsSecondary?: string;
  } | null;
  carriers?: CarrierProfileOption[];
}

interface IpCheckPayload {
  observedIp: string;
  timestamp: string;
}

export interface QcVpnDeviceAppProps {
  /** Real servers fetched from Neon PostgreSQL (optional; auto-fetched if omitted). */
  servers?: DeviceServerOption[];
  /** Optional public site config for real app version, notices, and store URLs. */
  site?: SiteConfig | null;
  /** Optional signed-in user info (for real usage bytes, device ID & sign-out). */
  userEmail?: string | null;
  deviceIdLabel?: string | null;
  usedBytesDownload?: number;
  usedBytesUpload?: number;
  entitlementStatus?: string | null;
  expiresAt?: string | null;
  /** Callbacks when embedded in SubscriberPortal or PublicWebsite. */
  onSignOut?: () => void;
  onOpenAuth?: () => void;
  onOpenPlans?: () => void;
  /** Optional compact frame toggle (true for /android-app preview alongside copy). */
  framed?: boolean;
}

function formatRealBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${Math.round(bytes)} B`;
}

function countryFlagEmoji(code?: string): string {
  if (!code || code.length !== 2) return '🌐';
  const upper = code.toUpperCase();
  const base = 127397;
  return String.fromCodePoint(upper.charCodeAt(0) + base, upper.charCodeAt(1) + base);
}

export const QcVpnDeviceApp: React.FC<QcVpnDeviceAppProps> = ({
  servers: propServers,
  site,
  userEmail,
  deviceIdLabel,
  usedBytesDownload = 0,
  usedBytesUpload = 0,
  entitlementStatus,
  expiresAt,
  onSignOut,
  onOpenAuth,
  onOpenPlans,
  framed = true,
}) => {
  const [appConfig, setAppConfig] = useState<AppConfigPayload | null>(null);
  const [ipInfo, setIpInfo] = useState<IpCheckPayload | null>(null);
  const [ipChecking, setIpChecking] = useState(false);
  const [publicServers, setPublicServers] = useState<DeviceServerOption[]>(propServers ?? []);

  const [selectedCarrierId, setSelectedCarrierId] = useState<string>('auto');
  const [selectedServerId, setSelectedServerId] = useState<string>('auto');
  const [dataSaverEnabled, setDataSaverEnabled] = useState(true);
  const [blockAdsTrackers, setBlockAdsTrackers] = useState(true);
  const [ultraLowKeepalive, setUltraLowKeepalive] = useState(false);
  const [mobileBundleMb, setMobileBundleMb] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('qcvpn_bundle_guard_mb'));
      return Number.isFinite(saved) && saved >= 50 ? saved : 500;
    } catch {
      return 500;
    }
  });
  const [dataSaverInitialized, setDataSaverInitialized] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [networkModalOpen, setNetworkModalOpen] = useState(false);
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [noticeModalOpen, setNoticeModalOpen] = useState(false);
  const [deviceModalOpen, setDeviceModalOpen] = useState(false);
  const [splitModalOpen, setSplitModalOpen] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Real measured API latency samples for the top-right spike chart (no fake traffic)
  const [latencySamples, setLatencySamples] = useState<number[]>([]);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (propServers) setPublicServers(propServers);
  }, [propServers]);

  const recordLatencySample = useCallback((ms: number) => {
    setLatencySamples((prev) => [...prev.slice(-23), Math.max(1, Math.min(ms, 1500))]);
  }, []);

  const refreshIpCheck = useCallback(async () => {
    setIpChecking(true);
    const start = performance.now();
    try {
      const resp = await apiFetch('/api/v1/ip-check');
      const elapsed = Math.round(performance.now() - start);
      recordLatencySample(elapsed);
      if (!resp.ok) throw new Error('IP check failed');
      const data = (await resp.json()) as IpCheckPayload;
      if (mountedRef.current) setIpInfo(data);
    } catch {
      if (mountedRef.current) setIpInfo(null);
    } finally {
      if (mountedRef.current) setIpChecking(false);
    }
  }, [recordLatencySample]);

  const refreshConfig = useCallback(
    async (announce = false) => {
      const start = performance.now();
      try {
        const resp = await apiFetch('/api/v1/app/config');
        const elapsed = Math.round(performance.now() - start);
        recordLatencySample(elapsed);
        if (!resp.ok) return;
        const data = (await resp.json()) as AppConfigPayload;
        if (!mountedRef.current) return;
        setAppConfig(data);
        if (!dataSaverInitialized) {
          if (data.vpnSettings?.dataSaverDefaultEnabled !== undefined) {
            setDataSaverEnabled(data.vpnSettings.dataSaverDefaultEnabled);
          }
          if (data.dnsSettings?.blockAdsTrackersEnabled !== undefined) {
            setBlockAdsTrackers(data.dnsSettings.blockAdsTrackersEnabled);
          }
          setDataSaverInitialized(true);
        }
        if (announce) {
          const mtu = data.vpnSettings?.saverMtu ?? data.vpnSettings?.defaultMtu ?? 1280;
          const keepalive = data.vpnSettings?.saverKeepaliveSeconds ?? data.vpnSettings?.keepaliveSeconds ?? 60;
          setStatusFeedback(
            `Configuration synced from Neon (Data Saver MTU ${mtu}, Keepalive ${keepalive === 0 ? 'Off' : `${keepalive}s`}).`,
          );
        }
      } catch {
        if (announce && mountedRef.current) {
          setStatusFeedback('Unable to reach QC VPN API right now.');
        }
      }
    },
    [dataSaverInitialized, recordLatencySample],
  );

  useEffect(() => {
    void refreshConfig(false);
    void refreshIpCheck();
  }, [refreshConfig, refreshIpCheck]);

  const carriers = useMemo<CarrierProfileOption[]>(() => {
    const raw = appConfig?.carriers ?? [];
    return raw.filter((c) => c.enabled !== false);
  }, [appConfig]);

  const selectedCarrier = useMemo(
    () => carriers.find((c) => c.id === selectedCarrierId) ?? carriers[0] ?? null,
    [carriers, selectedCarrierId],
  );

  const onlineServers = useMemo(
    () => publicServers.filter((s) => s.status === 'online'),
    [publicServers],
  );

  const selectedServer = useMemo(
    () => (selectedServerId === 'auto' ? null : onlineServers.find((s) => s.id === selectedServerId) ?? null),
    [onlineServers, selectedServerId],
  );

  const filteredCarriers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return carriers;
    return carriers.filter(
      (c) =>
        c.carrierName.toLowerCase().includes(q) ||
        (c.mccMnc || '').toLowerCase().includes(q) ||
        (c.apnHint || '').toLowerCase().includes(q),
    );
  }, [carriers, searchQuery]);

  const maxSample = useMemo(
    () => Math.max(100, ...latencySamples),
    [latencySamples],
  );

  const effectiveDeviceId = useMemo(() => {
    if (deviceIdLabel) return deviceIdLabel;
    try {
      const existing = localStorage.getItem('qcvpn_web_device_id');
      if (existing) return existing;
      const created = `qcvpn-web-${crypto.randomUUID().slice(0, 12)}`;
      localStorage.setItem('qcvpn_web_device_id', created);
      return created;
    } catch {
      return 'qcvpn-web-session';
    }
  }, [deviceIdLabel]);

  const handlePowerPress = () => {
    if (!userEmail && onOpenAuth) {
      setStatusFeedback('Sign in to activate your QC VPN account and WireGuard profile.');
      onOpenAuth();
      return;
    }
    if (onlineServers.length === 0) {
      setStatusFeedback(
        'No online WireGuard VPS nodes are registered yet. Deploy a Linux node in Server Fleet to establish live tunnels.',
      );
      setNoticeModalOpen(true);
      return;
    }
    setStatusFeedback(
      'Browsers cannot open OS-level WireGuard TUN interfaces. Install QC VPN for Android to establish an encrypted WireGuard tunnel to the selected server.',
    );
    setNoticeModalOpen(true);
  };

  const handleShareApp = async () => {
    setDrawerOpen(false);
    const shareUrl = 'https://quickconnectcm.online';
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'QC VPN',
          text: 'QC VPN — Secure WireGuard VPN for Cameroon & global networks.',
          url: shareUrl,
        });
        return;
      } catch {
        // Fall through to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setStatusFeedback(`Copied official QC VPN link: ${shareUrl}`);
    } catch {
      setStatusFeedback(`Official link: ${shareUrl}`);
    }
  };

  const handleCopyDeviceId = async () => {
    try {
      await navigator.clipboard.writeText(effectiveDeviceId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const adblockDnsPrimary = appConfig?.dnsSettings?.adblockDnsPrimary || '94.140.14.14';
  const saverMtu = appConfig?.vpnSettings?.saverMtu ?? 1280;
  const saverKeepalive = ultraLowKeepalive ? 0 : (appConfig?.vpnSettings?.saverKeepaliveSeconds ?? 60);
  const activeDnsLabel =
    blockAdsTrackers && dataSaverEnabled
      ? `DNS Ad-Block (${adblockDnsPrimary})`
      : `DNS (${appConfig?.dnsSettings?.primaryDns || '1.1.1.1'} · Standard)`;

  const totalUsedBytes = Math.max(0, usedBytesDownload + usedBytesUpload);
  const bundleLimitBytes = Math.max(10, mobileBundleMb) * 1024 * 1024;
  const bundlePct = Math.min(100, Math.round((totalUsedBytes / bundleLimitBytes) * 100));

  const applyUltraLow500Preset = () => {
    setDataSaverEnabled(true);
    setBlockAdsTrackers(true);
    setUltraLowKeepalive(true);
    setMobileBundleMb(500);
    try {
      localStorage.setItem('qcvpn_bundle_guard_mb', '500');
    } catch {
      // Storage unavailable
    }
    setStatusFeedback(
      '500 MB Bundle Saver active: Ad/Tracker DNS ON, MTU 1280, Idle Keepalive Off. Real measured usage is tracked below.',
    );
  };

  const handleSelectBundleMb = (mb: number) => {
    setMobileBundleMb(mb);
    try {
      localStorage.setItem('qcvpn_bundle_guard_mb', String(mb));
    } catch {
      // Storage unavailable
    }
  };

  const buildVersion = site?.androidAppVersion || '1.0.0';
  const activeMtu = dataSaverEnabled
    ? saverMtu
    : selectedCarrier?.recommendedMtu || appConfig?.vpnSettings?.defaultMtu || 1280;
  const configVersion = `MTU ${activeMtu}`;
  const isEntitled = entitlementStatus === 'enabled';

  return (
    <div
      className={
        framed
          ? 'mx-auto w-full max-w-[400px] rounded-[2rem] border-[6px] border-slate-900 bg-white text-slate-900 shadow-2xl overflow-hidden relative'
          : 'mx-auto w-full max-w-[460px] bg-white text-slate-900 rounded-2xl border border-slate-200 overflow-hidden relative'
      }
    >
      {/* Top Bar matching reference layout */}
      <div className="flex items-center justify-between px-4 pt-4 pb-2 bg-white">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open QC VPN menu"
          className="h-11 w-11 rounded-xl flex items-center justify-center text-slate-900 hover:bg-slate-100 transition-colors"
        >
          <Menu className="w-7 h-7 stroke-[2.5]" />
        </button>

        {/* Centered circular QC VPN emblem */}
        <div className="flex flex-col items-center">
          <img
            src="/icon.svg"
            alt="QC VPN emblem"
            className="w-16 h-16 rounded-full shadow-md ring-2 ring-slate-100"
          />
        </div>

        {/* Right: compact real API latency spike chart + bell notification trigger */}
        <div className="flex items-center gap-1.5">
          <div
            className="w-16 h-10 flex items-end gap-[2px] border-b border-slate-300 pb-[1px]"
            title="Real API latency probes (ms)"
          >
            {(latencySamples.length > 0 ? latencySamples.slice(-12) : [0]).map((val, idx) => {
              const pct = val > 0 ? Math.max(8, Math.round((val / maxSample) * 100)) : 4;
              return (
                <div
                  key={idx}
                  className="flex-1 rounded-t-[1px] bg-gradient-to-t from-blue-600 via-purple-600 to-rose-500"
                  style={{ height: `${pct}%` }}
                />
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setNoticeModalOpen(true)}
            aria-label="View QC VPN notices"
            className="h-11 w-11 rounded-xl flex items-center justify-center text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <Bell className="w-6 h-6 fill-slate-900" />
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="px-4 pb-6 pt-2 space-y-3.5 bg-white">
        {/* Local IP Pill Bar (real /api/v1/ip-check) */}
        <button
          type="button"
          onClick={() => void refreshIpCheck()}
          className="w-full h-11 px-4 rounded-full border border-slate-800 bg-white flex items-center justify-between gap-2 text-xs font-medium text-slate-900 hover:bg-slate-50 transition-colors"
        >
          <Wifi className="w-4 h-4 text-slate-900 shrink-0" />
          <span className="truncate font-mono tabular-nums">
            {ipChecking
              ? 'Checking observed IP...'
              : ipInfo
                ? `Observed IP: ${ipInfo.observedIp}`
                : 'Observed IP: Unavailable'}
          </span>
          <RefreshCw className={`w-3.5 h-3.5 text-slate-500 shrink-0 ${ipChecking ? 'animate-spin' : ''}`} />
        </button>

        {/* Received / Connection Shield Status / Sent Row */}
        <div className="grid grid-cols-3 gap-2 items-center pt-1">
          <div className="rounded-2xl border border-slate-800 bg-white px-2.5 py-2.5 text-center space-y-1">
            <div className="flex items-center justify-center gap-1 text-slate-900">
              <span className="w-6 h-6 rounded-full bg-emerald-100 flex items-center justify-center">
                <CloudDownload className="w-3.5 h-3.5 text-emerald-600" />
              </span>
              <span className="text-[11px] font-bold font-mono tabular-nums">
                {formatRealBytes(usedBytesDownload)}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 font-medium">Received</div>
          </div>

          <div className="flex flex-col items-center text-center px-1">
            <ShieldCheck
              className={`w-7 h-7 ${
                isEntitled && onlineServers.length > 0 ? 'text-emerald-600' : 'text-slate-400'
              }`}
            />
            <div
              className={`text-sm font-bold leading-tight mt-0.5 ${
                isEntitled && onlineServers.length > 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {isEntitled && onlineServers.length > 0 ? 'Ready' : 'Disconnected'}
            </div>
            <div className="text-[10px] leading-tight text-slate-500 mt-0.5">
              {onlineServers.length > 0
                ? 'Use Android app for OS tunnel'
                : 'No online VPS registered'}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-white px-2.5 py-2.5 text-center space-y-1">
            <div className="flex items-center justify-center gap-1 text-slate-900">
              <span className="w-6 h-6 rounded-full bg-blue-100 flex items-center justify-center">
                <CloudUpload className="w-3.5 h-3.5 text-blue-600" />
              </span>
              <span className="text-[11px] font-bold font-mono tabular-nums">
                {formatRealBytes(usedBytesUpload)}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 font-medium">Sent</div>
          </div>
        </div>

        {/* 3-Cell Info Strip: Build Version | Duration | Config Version */}
        <div className="rounded-2xl border border-slate-800 bg-white grid grid-cols-3 divide-x divide-slate-800 py-2.5 text-center">
          <div className="px-1">
            <div className="text-[10px] text-slate-500 font-medium">Build Version</div>
            <div className="text-xs font-bold text-slate-900 font-mono tabular-nums mt-0.5">
              {buildVersion}
            </div>
          </div>
          <div className="px-1">
            <div className="text-[10px] text-slate-500 font-medium">Duration</div>
            <div className="text-xs font-bold text-slate-900 font-mono tabular-nums mt-0.5">
              00:00:00
            </div>
          </div>
          <div className="px-1">
            <div className="text-[10px] text-slate-500 font-medium">Config Version</div>
            <div className="text-xs font-bold text-slate-900 font-mono tabular-nums mt-0.5">
              {configVersion}
            </div>
          </div>
        </div>

        {/* Floating-label NETWORK Selector Card */}
        <div className="relative pt-2">
          <span className="absolute top-0 left-4 z-10 px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase text-white bg-emerald-600 rounded">
            NETWORK
          </span>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setNetworkModalOpen(true);
            }}
            className="w-full min-h-[58px] px-3 py-2.5 rounded-2xl border border-emerald-600 bg-white flex items-center justify-between gap-2.5 hover:bg-emerald-50/40 transition-colors text-left"
          >
            <img src="/icon.svg" alt="" className="w-8 h-8 rounded-full shrink-0" />
            <div className="min-w-0 flex-1 text-center">
              <div className="text-sm font-bold text-slate-900 truncate">
                {selectedCarrier
                  ? `${countryFlagEmoji('CM')} ${selectedCarrier.carrierName}`
                  : 'Select Carrier Network'}
              </div>
              <div className="text-[11px] font-medium text-rose-600 truncate">
                {selectedCarrier
                  ? `MTU ${selectedCarrier.recommendedMtu ?? 1280} · WireGuard UDP`
                  : 'Synced from Neon DB'}
              </div>
            </div>
            <span className="w-7 h-7 rounded bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Plus className="w-4 h-4 stroke-[2.5]" />
            </span>
          </button>
        </div>

        {/* Floating-label SERVER Selector Card */}
        <div className="relative pt-2">
          <span className="absolute top-0 left-4 z-10 px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase text-white bg-blue-700 rounded">
            SERVER
          </span>
          <button
            type="button"
            onClick={() => setServerModalOpen(true)}
            className="w-full min-h-[58px] px-3 py-2.5 rounded-2xl border border-blue-700 bg-white flex items-center justify-between gap-2.5 hover:bg-blue-50/40 transition-colors text-left"
          >
            <img src="/icon.svg" alt="" className="w-8 h-8 rounded-full shrink-0" />
            <div className="min-w-0 flex-1 text-center">
              <div className="text-sm font-bold text-slate-900 truncate">
                {selectedServer
                  ? `${countryFlagEmoji(selectedServer.countryCode)} ${selectedServer.name}`
                  : onlineServers.length > 0
                    ? 'Auto Select Server'
                    : 'No Online VPS Yet'}
              </div>
              <div className="text-[11px] font-medium text-rose-600 truncate">
                {selectedServer
                  ? `${selectedServer.city} · ${selectedServer.endpointHost}`
                  : onlineServers.length > 0
                    ? `QC VPN · ${onlineServers.length} online node(s)`
                    : 'Register node in Server Fleet'}
              </div>
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wide text-rose-600 shrink-0">
              {selectedServer ? selectedServer.tier : onlineServers.length > 0 ? 'AUTO' : 'NONE'}
            </span>
          </button>
        </div>

        {/* DNS Ad/Tracker Filter Toggle Row */}
        <button
          type="button"
          onClick={() => setBlockAdsTrackers((prev) => !prev)}
          className="w-full min-h-[48px] px-3.5 py-2 rounded-2xl border border-slate-800 bg-white flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors text-left"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Shield className="w-5 h-5 text-emerald-600 shrink-0" />
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-slate-900 truncate">
                {activeDnsLabel}
              </span>
              <span className="block text-[10px] text-slate-500 truncate">
                {blockAdsTrackers
                  ? 'Blocks ads, trackers & telemetry domains'
                  : `Fallback: ${appConfig?.dnsSettings?.secondaryDns || '9.9.9.9'}`}
              </span>
            </span>
          </span>
          <span
            className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
              blockAdsTrackers ? 'bg-emerald-600 justify-end' : 'bg-slate-400 justify-start'
            }`}
          >
            <span className="w-5 h-5 rounded-full bg-white shadow" />
          </span>
        </button>

        {/* Real Data Saver Mode Toggle Row */}
        <button
          type="button"
          onClick={() => setDataSaverEnabled((prev) => !prev)}
          className={`w-full px-3.5 py-2 rounded-2xl border text-left transition-colors ${
            dataSaverEnabled
              ? 'border-emerald-600 bg-emerald-50/70 hover:bg-emerald-50'
              : 'border-slate-800 bg-white hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <span className="min-w-0">
              <span className="block text-xs font-bold text-slate-900">
                Data Saver Mode: {dataSaverEnabled ? 'ON' : 'OFF'}
              </span>
              <span className="block text-[10px] font-mono text-slate-600">
                MTU {saverMtu} · Keepalive {saverKeepalive === 0 ? 'Off' : `${saverKeepalive}s`} · Ad-Block DNS
              </span>
            </span>
            <span
              className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                dataSaverEnabled ? 'bg-emerald-600 justify-end' : 'bg-slate-400 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow" />
            </span>
          </div>
          <span className="block text-[10px] text-slate-500 leading-tight mt-1">
            Stops avoidable ad/tracker &amp; idle keepalive packets. Your carrier still bills real transferred bytes.
          </span>
        </button>

        {/* Real Mobile Bundle Guard (default 500 MB) */}
        <div className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-200 bg-slate-50 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-900">
              Mobile Bundle Guard ({mobileBundleMb} MB)
            </span>
            <button
              type="button"
              onClick={applyUltraLow500Preset}
              className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold hover:bg-emerald-700"
            >
              500 MB Saver Preset
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            {[100, 500, 1024, 2048].map((mb) => (
              <button
                key={mb}
                type="button"
                onClick={() => handleSelectBundleMb(mb)}
                className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                  mobileBundleMb === mb
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300'
                }`}
              >
                {mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`}
              </button>
            ))}
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
            <div
              className={`h-full transition-all ${
                bundlePct >= 90 ? 'bg-rose-600' : bundlePct >= 75 ? 'bg-amber-500' : 'bg-emerald-600'
              }`}
              style={{ width: `${bundlePct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-600">
            <span>
              Measured: {formatRealBytes(totalUsedBytes)} / {mobileBundleMb} MB
            </span>
            <span className={bundlePct >= 90 ? 'text-rose-600 font-bold' : ''}>
              {bundlePct >= 100
                ? 'Bundle reached'
                : bundlePct >= 75
                  ? `${bundlePct}% alert`
                  : `${bundlePct}% used`}
            </span>
          </div>
        </div>

        {/* Large Centered Circular Power Button */}
        <div className="pt-2 pb-1 flex flex-col items-center gap-2.5">
          <button
            type="button"
            onClick={handlePowerPress}
            className={`w-36 h-36 rounded-full p-3 transition-transform active:scale-95 flex items-center justify-center ${
              isEntitled && onlineServers.length > 0
                ? 'bg-emerald-500 shadow-[0_0_28px_rgba(34,197,94,0.45)]'
                : 'bg-blue-600 shadow-[0_0_24px_rgba(37,99,235,0.35)]'
            }`}
            aria-label={isEntitled && onlineServers.length > 0 ? 'Start QC VPN' : 'Connect QC VPN'}
          >
            <div
              className={`w-full h-full rounded-full flex flex-col items-center justify-center gap-1 border-4 border-white/40 ${
                isEntitled && onlineServers.length > 0
                  ? 'bg-gradient-to-b from-emerald-500 to-emerald-700'
                  : 'bg-gradient-to-b from-blue-600 to-blue-800'
              }`}
            >
              <Power className="w-10 h-10 text-white stroke-[2.5]" />
              <span className="text-xs font-extrabold tracking-widest text-white uppercase">
                START
              </span>
            </div>
          </button>

          {expiresAt && (
            <div className="text-[11px] font-mono text-slate-500">
              Access expires: {expiresAt.slice(0, 10)}
            </div>
          )}

          {statusFeedback && (
            <div className="w-full px-3 py-2 rounded-xl bg-slate-100 border border-slate-300 text-[11px] text-slate-800 text-center leading-snug">
              {statusFeedback}
            </div>
          )}
        </div>
      </div>

      {/* Slide-out Navigation Drawer (matching photo_3 layout) */}
      {drawerOpen && (
        <div className="absolute inset-0 z-30 flex bg-black/40">
          <div className="w-[74%] max-w-[280px] h-full flex flex-col shadow-2xl">
            <div className="bg-white px-4 py-3 flex items-center justify-between border-b border-slate-200">
              <div className="flex items-center gap-2">
                <img src="/icon.svg" alt="" className="w-8 h-8 rounded-full" />
                <span className="font-bold text-slate-900 text-sm">QC VPN</span>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                void refreshConfig(true);
              }}
              className="flex items-center justify-between px-4 py-3.5 bg-emerald-600 text-white text-xs font-bold tracking-wider uppercase hover:bg-emerald-700"
            >
              <span>Update Config</span>
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                if (onOpenPlans) {
                  onOpenPlans();
                } else {
                  setNoticeModalOpen(true);
                }
              }}
              className="flex items-center justify-between px-4 py-3.5 bg-slate-600 text-white text-xs font-bold tracking-wider uppercase hover:bg-slate-700"
            >
              <span>Plans &amp; Support</span>
              <Smartphone className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void handleShareApp()}
              className="flex items-center justify-between px-4 py-3.5 bg-amber-500 text-white text-xs font-bold tracking-wider uppercase hover:bg-amber-600"
            >
              <span>VPN Share</span>
              <Share2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                setSplitModalOpen(true);
              }}
              className="flex items-center justify-between px-4 py-3.5 bg-red-800 text-white text-xs font-bold tracking-wider uppercase hover:bg-red-900"
            >
              <span>Split Tunneling</span>
              <Sliders className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                void refreshIpCheck();
                setStatusFeedback('Ran live IP check via /api/v1/ip-check.');
              }}
              className="flex items-center justify-between px-4 py-3.5 bg-blue-900 text-white text-xs font-bold tracking-wider uppercase hover:bg-blue-950"
            >
              <span>IP Check</span>
              <Radar className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                setDeviceModalOpen(true);
              }}
              className="flex items-center justify-between px-4 py-3.5 bg-green-700 text-white text-xs font-bold tracking-wider uppercase hover:bg-green-800"
            >
              <span>Device ID</span>
              <Fingerprint className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                if (userEmail && onSignOut) {
                  onSignOut();
                } else if (onOpenAuth) {
                  onOpenAuth();
                }
              }}
              className="flex items-center justify-between px-4 py-3.5 bg-red-600 text-white text-xs font-bold tracking-wider uppercase hover:bg-red-700"
            >
              <span>{userEmail ? 'Sign Out' : 'Sign In'}</span>
              <LogOut className="w-4 h-4" />
            </button>
            <div className="flex-1 bg-slate-900/95 p-4 text-[11px] text-slate-300 flex flex-col justify-end">
              <div className="font-mono truncate">{userEmail || 'Guest preview'}</div>
              <div className="text-slate-400">quickconnectcm.online</div>
            </div>
          </div>
          <button
            type="button"
            className="flex-1"
            onClick={() => setDrawerOpen(false)}
            aria-label="Dismiss menu overlay"
          />
        </div>
      )}

      {/* Searchable NETWORK Picker Modal (real carrier_settings from Neon DB) */}
      {networkModalOpen && (
        <div className="absolute inset-0 z-40 bg-black/50 p-4 flex items-center justify-center">
          <div className="w-full max-h-[88%] rounded-2xl bg-white text-slate-900 shadow-2xl flex flex-col overflow-hidden">
            <div className="p-3 border-b border-slate-200">
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl border-2 border-blue-700">
                <Search className="w-4 h-4 text-slate-500 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Network/Country"
                  className="w-full text-sm outline-none text-slate-900 placeholder:text-slate-400 bg-transparent"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {filteredCarriers.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 space-y-1">
                  <div className="font-semibold text-slate-800">No matching carrier profile</div>
                  <div>
                    Only real, Super Admin-configured carrier profiles from Neon PostgreSQL appear here (no unofficial bypass configs).
                  </div>
                </div>
              ) : (
                filteredCarriers.map((c) => {
                  const active = selectedCarrier?.id === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedCarrierId(c.id);
                        setNetworkModalOpen(false);
                      }}
                      className={`w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-slate-50 ${
                        active ? 'bg-emerald-50/70' : ''
                      }`}
                    >
                      <img src="/icon.svg" alt="" className="w-8 h-8 rounded-full shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-slate-900 truncate">
                          {countryFlagEmoji('CM')} {c.carrierName}
                        </div>
                        <div className="text-[11px] font-medium text-blue-700 truncate">
                          QC VPN · MTU {c.recommendedMtu ?? 1280} · Keepalive {c.keepaliveSeconds ?? 25}s
                        </div>
                      </div>
                      {active && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
            <div className="p-2.5 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setNetworkModalOpen(false)}
                className="px-4 py-1.5 text-xs font-bold uppercase text-emerald-700 hover:bg-emerald-50 rounded-lg"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SERVER Picker Modal (real online WireGuard VPS nodes only) */}
      {serverModalOpen && (
        <div className="absolute inset-0 z-40 bg-black/50 p-4 flex items-center justify-center">
          <div className="w-full max-h-[82%] rounded-2xl bg-white text-slate-900 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-bold text-sm text-slate-900">
              Select WireGuard Server
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              <button
                type="button"
                onClick={() => {
                  setSelectedServerId('auto');
                  setServerModalOpen(false);
                }}
                className={`w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-slate-50 ${
                  selectedServerId === 'auto' ? 'bg-blue-50/70' : ''
                }`}
              >
                <img src="/icon.svg" alt="" className="w-8 h-8 rounded-full shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-slate-900">Auto Select Server</div>
                  <div className="text-[11px] font-medium text-blue-700">QC VPN · Lowest latency</div>
                </div>
                <span className="text-[11px] font-semibold text-blue-700">Auto</span>
              </button>

              {onlineServers.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 space-y-1.5">
                  <Globe className="w-6 h-6 text-slate-400 mx-auto" />
                  <div className="font-semibold text-slate-800">No online WireGuard servers yet</div>
                  <div>
                    QC VPN never displays fake server nodes. Register a real Linux WireGuard VPS in{' '}
                    <strong>Super Admin → Server Fleet</strong> to see live nodes here.
                  </div>
                </div>
              ) : (
                onlineServers.map((srv) => {
                  const active = selectedServerId === srv.id;
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => {
                        setSelectedServerId(srv.id);
                        setServerModalOpen(false);
                      }}
                      className={`w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-slate-50 ${
                        active ? 'bg-blue-50/70' : ''
                      }`}
                    >
                      <img src="/icon.svg" alt="" className="w-8 h-8 rounded-full shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-slate-900 truncate">
                          {countryFlagEmoji(srv.countryCode)} {srv.name}
                        </div>
                        <div className="text-[11px] font-medium text-blue-700 truncate">
                          {srv.country} · {srv.city} · {srv.endpointHost}:{srv.udpPort}
                        </div>
                      </div>
                      <span className="text-[10px] font-bold uppercase text-rose-600 shrink-0">
                        {srv.tier}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
            <div className="p-2.5 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setServerModalOpen(false)}
                className="px-4 py-1.5 text-xs font-bold uppercase text-emerald-700 hover:bg-emerald-50 rounded-lg"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Official Notice Modal (matching photo_4 style) */}
      {noticeModalOpen && (
        <div className="absolute inset-0 z-40 bg-black/50 p-5 flex items-center justify-center">
          <div className="w-full rounded-xl bg-[#5E83A8] text-white p-5 shadow-2xl space-y-3">
            <div className="flex items-center gap-2.5">
              <img src="/icon.svg" alt="" className="w-9 h-9 rounded-full shrink-0" />
              <h3 className="text-xl font-bold">Notice!</h3>
            </div>
            <div className="text-xs font-semibold">Official QC VPN Status</div>
            <div className="text-xs leading-relaxed space-y-2 text-white/95">
              <p>
                ✓ Real WireGuard VPN platform for Cameroon (MTN &amp; Orange) and global networks.
              </p>
              <p>
                Only download <strong>QC VPN</strong> from Google Play Store, Apple App Store, or{' '}
                <strong>quickconnectcm.online</strong>. Unofficial APK modifications can put your
                data at risk.
              </p>
              {site?.androidUpdateNotes && <p>{site.androidUpdateNotes}</p>}
              {onlineServers.length === 0 && (
                <p className="font-semibold">
                  • Currently 0 online WireGuard VPS nodes are registered in Neon PostgreSQL.
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              {onlineServers.length > 0 && (
                <a
                  href={`web+qcvpn://connect?serverId=${encodeURIComponent(selectedServer?.id || onlineServers[0].id)}`}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-500 transition-colors"
                >
                  Open QC VPN App
                </a>
              )}
              <a
                href="/android-app"
                className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-white/15 text-white hover:bg-white/25 transition-colors"
              >
                Android Setup
              </a>
              <button
                type="button"
                onClick={() => setNoticeModalOpen(false)}
                className="px-4 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider text-white hover:bg-white/15"
              >
                Okay
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Device ID Modal (real fingerprint for device limit control) */}
      {deviceModalOpen && (
        <div className="absolute inset-0 z-40 bg-black/50 p-5 flex items-center justify-center">
          <div className="w-full rounded-2xl bg-white text-slate-900 p-5 shadow-2xl space-y-3">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Fingerprint className="w-4 h-4 text-emerald-600" /> Device ID (HWID)
            </h3>
            <p className="text-xs text-slate-600">
              Used by QC VPN to enforce per-plan device limits securely inside Neon PostgreSQL.
            </p>
            <div className="px-3 py-2 rounded-lg bg-slate-100 border border-slate-200 font-mono text-xs flex items-center justify-between gap-2">
              <span className="truncate">{effectiveDeviceId}</span>
              <button
                type="button"
                onClick={() => void handleCopyDeviceId()}
                className="p-1 text-slate-600 hover:text-slate-900"
                aria-label="Copy Device ID"
              >
                {copiedId ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setDeviceModalOpen(false)}
                className="px-4 py-1.5 rounded-lg text-xs font-bold uppercase text-emerald-700 hover:bg-emerald-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Split Tunneling Info Modal */}
      {splitModalOpen && (
        <div className="absolute inset-0 z-40 bg-black/50 p-5 flex items-center justify-center">
          <div className="w-full rounded-2xl bg-white text-slate-900 p-5 shadow-2xl space-y-3">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Sliders className="w-4 h-4 text-red-700" /> Split Tunneling
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Per-app Split Tunneling (choosing which Android apps bypass the WireGuard tunnel) is
              enforced by Android&apos;s OS <code className="text-slate-900">VpnService.Builder</code>{' '}
              inside the installed <strong>QC VPN Android app</strong>. Web browsers cannot intercept
              other apps&apos; traffic.
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSplitModalOpen(false)}
                className="px-4 py-1.5 rounded-lg text-xs font-bold uppercase text-slate-800 hover:bg-slate-100"
              >
                Okay
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
