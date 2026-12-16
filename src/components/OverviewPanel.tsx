import React, { useEffect, useState } from 'react';
import { Activity, ArrowUpRight, Database, Globe, Server, ShieldAlert, Users } from 'lucide-react';
import { fetchHealth } from '../lib/apiClient';
import type { AdminOverviewBundle, HealthResponse, LiveTelemetryEvent } from '../types/vpn';

interface OverviewPanelProps {
  overview: AdminOverviewBundle;
  liveTelemetry: LiveTelemetryEvent | null;
  streamStatus: 'live' | 'reconnecting' | 'error';
  onSeedBaseline: () => Promise<void>;
  onNavigate: (tab: string) => void;
}

export const OverviewPanel: React.FC<OverviewPanelProps> = ({
  overview,
  liveTelemetry,
  streamStatus,
  onSeedBaseline,
  onNavigate,
}) => {
  const [apiHealth, setApiHealth] = useState<HealthResponse | null>(null);
  const [observedIp, setObservedIp] = useState<string>('Checking...');
  const [seeding, setSeeding] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetchHealth()
      .then((d) => {
        if (mounted) setApiHealth(d);
      })
      .catch(() => {
        if (mounted) setApiHealth(null);
      });
    fetch('/api/v1/ip-check')
      .then((r) => r.json())
      .then((d: { observedIp?: string }) => {
        if (mounted) setObservedIp(d.observedIp || 'Unavailable');
      })
      .catch(() => {
        if (mounted) setObservedIp('Unavailable');
      });
    return () => {
      mounted = false;
    };
  }, []);

  const onlineServers =
    liveTelemetry?.onlineServers ?? overview.servers.filter((s) => s.status === 'online').length;
  const totalServers = liveTelemetry?.totalServers ?? overview.servers.length;
  const offlineOrUnverified = totalServers - onlineServers;
  const activePeers =
    liveTelemetry?.activePeers ?? overview.peers.filter((p) => p.status === 'active').length;
  const paidSubscribers = new Set(overview.activeSubscriptions.map((s) => s.userId)).size;
  const activeTrials = overview.trials.filter(
    (t) => t.status === 'active' && new Date(t.expiresAt).getTime() > Date.now(),
  ).length;
  const freeUsers = Math.max(0, overview.users.length - paidSubscribers - activeTrials);
  const verifiedRevenueXaf = overview.payments
    .filter((p) => p.status === 'verified')
    .reduce((sum, p) => sum + p.amount, 0);
  const openDiagnostics =
    liveTelemetry?.openTickets ?? overview.tickets.filter((t) => t.status === 'open').length;
  const totalBytes = liveTelemetry?.totalTransferredBytes ?? overview.totalTransferredBytes;
  const effectiveLatencyMs = liveTelemetry?.neonLatencyMs ?? apiHealth?.neonLatencyMs ?? -1;

  const formatData = (bytes: number): string => {
    if (bytes >= 1024 * 1024 * 1024) {
      return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await onSeedBaseline();
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-zinc-800/80 pb-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Operations Overview
          </h1>
          <p className="text-sm text-zinc-400">
            Real-time Neon Cloud PostgreSQL stream, WireGuard node readiness, Cameroon carrier metrics, and peer telemetry.
          </p>
        </div>
        {overview.locations.length === 0 && (
          <button
            type="button"
            onClick={handleSeed}
            disabled={seeding}
            className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-sm font-medium hover:bg-[#EA580C] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {seeding ? 'Seeding Neon...' : 'Seed Baseline Catalog'}
          </button>
        )}
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Registered Accounts</span>
            <Users className="w-4 h-4 text-zinc-500" />
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-white">
            {overview.users.length}
          </div>
          <div className="text-xs text-zinc-400 font-mono tabular-nums">
            {paidSubscribers} paid · {activeTrials} trial · {freeUsers} free
          </div>
        </div>

        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>WireGuard Nodes</span>
            <Server className="w-4 h-4 text-zinc-500" />
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-white">
            {onlineServers} <span className="text-sm text-zinc-500">/ {totalServers}</span>
          </div>
          <div className="text-xs text-zinc-400 font-mono tabular-nums">
            {onlineServers} verified online · {offlineOrUnverified} offline or unverified
          </div>
        </div>

        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Active Peers & Traffic</span>
            <Activity className="w-4 h-4 text-zinc-500" />
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-white">
            {activePeers}
          </div>
          <div className="text-xs text-zinc-400 font-mono tabular-nums">
            {formatData(totalBytes)} total transferred
          </div>
        </div>

        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Verified Revenue</span>
            <Globe className="w-4 h-4 text-zinc-500" />
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-white">
            {verifiedRevenueXaf.toLocaleString()} XAF
          </div>
          <div className="text-xs text-zinc-400 font-mono tabular-nums">
            {openDiagnostics} open diagnostic alerts
          </div>
        </div>
      </div>

      {/* Live Neon + API Readiness */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Database className="w-4 h-4 text-[#F97316]" /> Neon Control Plane
            </h2>
            <span
              className={`text-xs font-medium ${
                streamStatus === 'live'
                  ? 'text-emerald-400'
                  : streamStatus === 'reconnecting'
                  ? 'text-amber-400'
                  : 'text-red-400'
              }`}
            >
              {streamStatus === 'live'
                ? 'LIVE SSE'
                : streamStatus === 'reconnecting'
                ? 'RECONNECTING'
                : 'STREAM ERROR'}
            </span>
          </div>
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-4 border-b border-zinc-800/60 pb-2">
              <dt className="text-zinc-400">Hosting Runtime</dt>
              <dd className="font-mono uppercase text-zinc-200">
                {apiHealth?.runtime || 'node'}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-zinc-800/60 pb-2">
              <dt className="text-zinc-400">Neon Query RTT</dt>
              <dd className="font-mono tabular-nums text-zinc-200">
                {effectiveLatencyMs >= 0 ? `${effectiveLatencyMs} ms` : '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-zinc-800/60 pb-2">
              <dt className="text-zinc-400">API Uptime / RSS</dt>
              <dd className="font-mono tabular-nums text-zinc-200">
                {apiHealth ? `${apiHealth.uptimeSeconds}s · ${apiHealth.memoryRssMb} MB` : '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-zinc-400">Observed Client IP</dt>
              <dd className="font-mono tabular-nums text-zinc-200 truncate max-w-[180px]">
                {observedIp}
              </dd>
            </div>
          </dl>
        </div>

        <div className="lg:col-span-2 bg-[#12161C] border border-zinc-800/80 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Recent Administrative Audit Log</h2>
            <button
              type="button"
              onClick={() => onNavigate('config')}
              className="text-xs font-medium text-[#F97316] hover:text-[#FB923C] inline-flex items-center gap-1"
            >
              View settings <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {overview.auditLogs.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <ShieldAlert className="w-5 h-5 text-zinc-500 mx-auto" />
              <p className="text-sm text-zinc-400">
                No administrative audit events recorded yet. Actions on servers, peers, and plans appear here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                    <th className="py-2 pr-4 font-medium">Action</th>
                    <th className="py-2 pr-4 font-medium">Target</th>
                    <th className="py-2 pr-4 font-medium">Detail</th>
                    <th className="py-2 font-medium text-right">Operator</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {overview.auditLogs.slice(0, 6).map((log) => (
                    <tr key={log.id} className="hover:bg-zinc-900/40">
                      <td className="py-2.5 pr-4 font-mono text-xs text-zinc-200 whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-xs text-zinc-400 whitespace-nowrap">
                        {log.targetType}/{log.targetId}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-xs text-zinc-300 max-w-xs truncate">
                        {JSON.stringify(log.detail)}
                      </td>
                      <td className="py-2.5 text-xs text-zinc-400 text-right whitespace-nowrap">
                        {log.actorEmail}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
