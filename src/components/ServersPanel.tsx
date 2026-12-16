import React, { useMemo, useState } from 'react';
import { Activity, Copy, Plus, Radio, RefreshCw, Terminal, Trash2 } from 'lucide-react';
import {
  deleteServerNode,
  probeServerNode,
  renderWireGuardConfig,
  saveServerNode,
  syncServerTelemetry,
} from '../lib/apiClient';
import type {
  GlobalSettingsBundle,
  LiveVpsTelemetryResponse,
  ServerHealthCheck,
  VpnLocation,
  VpnPeer,
  VpnServer,
} from '../types/vpn';

interface ServersPanelProps {
  servers: VpnServer[];
  locations: VpnLocation[];
  healthChecks: ServerHealthCheck[];
  peers: VpnPeer[];
  settings: GlobalSettingsBundle;
  onRefresh: () => Promise<void>;
}

interface ServerFormState {
  id: string;
  locationId: string;
  name: string;
  tier: 'free' | 'premium';
  endpointHost: string;
  udpPort: number;
  altUdpPort: number;
  managementUrl: string;
  serverPublicKey: string;
  subnetCidr: string;
  capacity: number;
  bandwidthPolicyMbps: number;
  priority: number;
  mtu: number;
  persistentKeepalive: number;
  status: 'online' | 'offline' | 'maintenance' | 'unverified';
}

export const ServersPanel: React.FC<ServersPanelProps> = ({
  servers,
  locations,
  healthChecks,
  peers,
  settings,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | 'free' | 'premium'>('all');
  const [probingId, setProbingId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [editing, setEditing] = useState<ServerFormState | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [configModal, setConfigModal] = useState<{
    wg0Conf: string;
    clientTemplate: string;
    title: string;
  } | null>(null);
  const [liveWgModal, setLiveWgModal] = useState<{
    title: string;
    data: LiveVpsTelemetryResponse;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const latestHealthByServer = useMemo(() => {
    const map = new Map<string, ServerHealthCheck>();
    for (const hc of healthChecks) {
      if (!map.has(hc.serverId)) {
        map.set(hc.serverId, hc);
      }
    }
    return map;
  }, [healthChecks]);

  const activePeersByServer = useMemo(() => {
    const counts = new Map<string, number>();
    for (const peer of peers) {
      if (peer.status === 'active') {
        counts.set(peer.serverId, (counts.get(peer.serverId) ?? 0) + 1);
      }
    }
    return counts;
  }, [peers]);

  const filtered = useMemo(() => {
    return servers.filter((s) => {
      const q = search.trim().toLowerCase();
      const matchesQ =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.country.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q) ||
        s.endpointHost.toLowerCase().includes(q);
      const matchesTier = tierFilter === 'all' || s.tier === tierFilter;
      return matchesQ && matchesTier;
    });
  }, [servers, search, tierFilter]);

  const openNewFromLocation = (loc?: VpnLocation) => {
    const target = loc || locations[0];
    setErrorMsg(null);
    setIsNew(true);
    setEditing({
      id: target ? `${target.id}-01` : `node-${Math.floor(Math.random() * 90 + 10)}`,
      locationId: target?.id || 'cm-dla',
      name: target ? `${target.country} — ${target.city}` : 'New WireGuard Node',
      tier: target?.countryCode === 'CM' || target?.countryCode === 'DE' ? 'free' : 'premium',
      endpointHost: '',
      udpPort: 51820,
      altUdpPort: 443,
      managementUrl: '',
      serverPublicKey: '',
      subnetCidr: '10.8.1.0/24',
      capacity: 250,
      bandwidthPolicyMbps: 250,
      priority: 10,
      mtu: settings.vpn?.defaultMtu ?? 1280,
      persistentKeepalive: settings.vpn?.keepaliveSeconds ?? 25,
      status: 'unverified',
    });
  };

  const openEditServer = (srv: VpnServer) => {
    setErrorMsg(null);
    setIsNew(false);
    setEditing({
      id: srv.id,
      locationId: srv.locationId,
      name: srv.name,
      tier: srv.tier,
      endpointHost: srv.endpointHost,
      udpPort: srv.udpPort,
      altUdpPort: srv.altUdpPort,
      managementUrl: srv.managementUrl || '',
      serverPublicKey: srv.serverPublicKey,
      subnetCidr: srv.subnetCidr,
      capacity: srv.capacity,
      bandwidthPolicyMbps: srv.bandwidthPolicyMbps,
      priority: srv.priority,
      mtu: srv.mtu,
      persistentKeepalive: srv.persistentKeepalive,
      status: srv.status,
    });
  };

  const handleProbe = async (srv: VpnServer) => {
    setProbingId(srv.id);
    setErrorMsg(null);
    try {
      await probeServerNode(srv.id);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Probe request failed');
    } finally {
      setProbingId(null);
    }
  };

  const handleSyncTelemetry = async (srv: VpnServer) => {
    setSyncingId(srv.id);
    setErrorMsg(null);
    try {
      const data = await syncServerTelemetry(srv.id);
      setLiveWgModal({ title: `${srv.name} (${srv.id})`, data });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Live VPS telemetry sync failed');
    } finally {
      setSyncingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setErrorMsg(null);
    try {
      await deleteServerNode(id);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete server');
    }
  };

  const handleRenderConfig = async (srv: VpnServer) => {
    setErrorMsg(null);
    try {
      const data = await renderWireGuardConfig({
        serverId: srv.id,
        endpointHost: srv.endpointHost,
        udpPort: srv.udpPort,
        subnetCidr: srv.subnetCidr,
        serverPublicKey: srv.serverPublicKey,
        mtu: srv.mtu,
        keepalive: srv.persistentKeepalive,
        primaryDns: settings.dns?.primaryDns ?? '1.1.1.1',
        secondaryDns: settings.dns?.secondaryDns ?? '9.9.9.9',
      });
      setConfigModal({
        title: `${srv.name} (${srv.id})`,
        wg0Conf: data.wg0Conf,
        clientTemplate: data.clientTemplate,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Template generation failed');
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setErrorMsg(null);
    setSaving(true);
    try {
      await saveServerNode({
        ...editing,
        managementUrl: editing.managementUrl.trim() ? editing.managementUrl.trim() : null,
      });
      setEditing(null);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save server');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">WireGuard Server Fleet</h1>
          <p className="text-sm text-zinc-400">
            Register real VPS WireGuard endpoints in Neon, run live TCP probes, and export wg0.conf node blueprints.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openNewFromLocation()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#F97316] text-white text-sm font-medium hover:bg-[#EA580C] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" /> Register Server
        </button>
      </div>

      {errorMsg && (
        <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-4 py-3 rounded-lg text-sm">
          {errorMsg}
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search country, city, or endpoint host..."
          className="bg-[#12161C] border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F97316] sm:w-80"
        />
        <div className="inline-flex items-center gap-1 p-1 bg-[#12161C] border border-zinc-800 rounded-lg self-start">
          {(['all', 'free', 'premium'] as const).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => setTierFilter(tier)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tierFilter === tier
                  ? 'bg-zinc-800 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tier === 'all' ? 'All Tiers' : tier === 'free' ? 'Free Web' : 'Premium Video & Web'}
            </button>
          ))}
        </div>
      </div>

      {locations.length > 0 && (
        <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl p-4 space-y-2">
          <div className="text-xs font-medium text-zinc-400">
            Target Deployment Regions (select a location to stage a new VPS endpoint)
          </div>
          <div className="flex flex-wrap gap-2">
            {locations.map((loc) => (
              <button
                key={loc.id}
                type="button"
                onClick={() => openNewFromLocation(loc)}
                className="px-2.5 py-1 rounded-md bg-zinc-900 border border-zinc-800 hover:border-[#F97316]/60 text-xs text-zinc-300 transition-colors whitespace-nowrap"
              >
                {loc.countryCode} · {loc.city}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-zinc-400">
              No WireGuard servers registered in Neon yet. Add a real VPS node to expose it to Android clients.
            </p>
            <button
              type="button"
              onClick={() => openNewFromLocation()}
              className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-sm font-medium hover:bg-[#EA580C]"
            >
              Add First Server
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-400 bg-zinc-900/40">
                  <th className="py-3 px-4 font-medium">Location</th>
                  <th className="py-3 px-4 font-medium">Endpoint</th>
                  <th className="py-3 px-4 font-medium">Tier & Policy</th>
                  <th className="py-3 px-4 font-medium">Status & Latency</th>
                  <th className="py-3 px-4 font-medium text-right">Capacity</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {filtered.map((srv) => {
                  const health = latestHealthByServer.get(srv.id);
                  const activeCount = activePeersByServer.get(srv.id) ?? 0;
                  return (
                    <tr key={srv.id} className="hover:bg-zinc-900/30">
                      <td className="py-3 px-4">
                        <div className="font-medium text-white">{srv.name}</div>
                        <div className="text-xs text-zinc-400">
                          {srv.countryCode} · {srv.city} · MTU {srv.mtu}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-zinc-300">
                        <div>{srv.endpointHost}:{srv.udpPort}</div>
                        <div className="text-zinc-500">{srv.subnetCidr}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-zinc-300">
                        <div className="capitalize">
                          {srv.tier === 'free' ? 'Free Web' : 'Premium Video & Web'}
                        </div>
                        <div className="text-zinc-500 font-mono tabular-nums">
                          {srv.bandwidthPolicyMbps} Mbps · Keepalive {srv.persistentKeepalive}s
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div
                          className={
                            srv.status === 'online'
                              ? 'text-emerald-400 font-medium'
                              : srv.status === 'offline'
                              ? 'text-red-400 font-medium'
                              : 'text-amber-400 font-medium'
                          }
                        >
                          {srv.status.toUpperCase()} ·{' '}
                          <span className="font-mono tabular-nums">
                            {health && health.latencyMs >= 0 ? `${health.latencyMs} ms` : 'Unprobed'}
                          </span>
                        </div>
                        <div className="text-zinc-500 truncate max-w-[200px]">
                          {health?.probeMessage || 'Awaiting live probe'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-zinc-300">
                        {activeCount} / {srv.capacity}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleProbe(srv)}
                            disabled={probingId === srv.id}
                            title="Run live TCP reachability probe"
                            className="p-1.5 rounded-md border border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-700 disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${probingId === srv.id ? 'animate-spin' : ''}`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSyncTelemetry(srv)}
                            disabled={syncingId === srv.id}
                            title="Sync live WireGuard kernel peer handshakes & bytes from VPS agent"
                            className="p-1.5 rounded-md border border-zinc-800 text-zinc-300 hover:text-[#F97316] hover:border-zinc-700 disabled:opacity-50"
                          >
                            <Radio
                              className={`w-3.5 h-3.5 ${syncingId === srv.id ? 'animate-pulse' : ''}`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRenderConfig(srv)}
                            title="Generate wg0.conf & client template"
                            className="p-1.5 rounded-md border border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-700"
                          >
                            <Terminal className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditServer(srv)}
                            className="px-2.5 py-1 rounded-md border border-zinc-800 text-xs text-zinc-300 hover:text-white"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(srv.id)}
                            title="Remove server"
                            className="p-1.5 rounded-md border border-zinc-800 text-zinc-400 hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Server Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleFormSubmit}
            className="bg-[#12161C] border border-zinc-800 rounded-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h2 className="text-lg font-semibold text-white">
                {isNew ? 'Register WireGuard Node' : `Edit ${editing.name}`}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-sm text-zinc-400 hover:text-white"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <label className="space-y-1">
                <span className="text-xs text-zinc-400">Server ID</span>
                <input
                  required
                  disabled={!isNew}
                  value={editing.id}
                  onChange={(e) => setEditing({ ...editing, id: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white disabled:opacity-60"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-zinc-400">Target Location</span>
                <select
                  value={editing.locationId}
                  onChange={(e) => setEditing({ ...editing, locationId: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                >
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.country} — {loc.city} ({loc.id})
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-zinc-400">Display Name</span>
                <input
                  required
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-zinc-400">Endpoint Hostname / IP</span>
                <input
                  required
                  placeholder="cm-dla-01.quickconnectcm.online"
                  value={editing.endpointHost}
                  onChange={(e) => setEditing({ ...editing, endpointHost: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-xs text-zinc-400">WireGuard Public Key (44-char base64)</span>
                <input
                  required
                  placeholder="Base64 Curve25519 public key"
                  value={editing.serverPublicKey}
                  onChange={(e) => setEditing({ ...editing, serverPublicKey: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-xs text-zinc-400">VPS Agent Management URL (Optional HTTPS)</span>
                <input
                  placeholder="https://cm-dla-01.quickconnectcm.online"
                  value={editing.managementUrl}
                  onChange={(e) => setEditing({ ...editing, managementUrl: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-zinc-400">Primary UDP Port</span>
                <input
                  type="number"
                  required
                  value={editing.udpPort}
                  onChange={(e) => setEditing({ ...editing, udpPort: Number(e.target.value) })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-zinc-400">Subnet CIDR</span>
                <input
                  required
                  value={editing.subnetCidr}
                  onChange={(e) => setEditing({ ...editing, subnetCidr: e.target.value })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-zinc-400">Tier Classification</span>
                <select
                  value={editing.tier}
                  onChange={(e) => setEditing({ ...editing, tier: e.target.value as 'free' | 'premium' })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                >
                  <option value="free">Free Web Server</option>
                  <option value="premium">Premium Video & Web Server</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-zinc-400">Operational Status</span>
                <select
                  value={editing.status}
                  onChange={(e) =>
                    setEditing({ ...editing, status: e.target.value as ServerFormState['status'] })
                  }
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 text-white"
                >
                  <option value="unverified">Unverified</option>
                  <option value="online">Online</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="offline">Offline</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-zinc-400">Capacity (Max Peers)</span>
                <input
                  type="number"
                  value={editing.capacity}
                  onChange={(e) => setEditing({ ...editing, capacity: Number(e.target.value) })}
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-zinc-400">Bandwidth Policy (Mbps)</span>
                <input
                  type="number"
                  value={editing.bandwidthPolicyMbps}
                  onChange={(e) =>
                    setEditing({ ...editing, bandwidthPolicyMbps: Number(e.target.value) })
                  }
                  className="w-full bg-[#0B0D10] border border-zinc-800 rounded-lg px-3 py-2 font-mono text-white"
                />
              </label>
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-lg border border-zinc-700 text-sm text-zinc-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-sm font-medium hover:bg-[#EA580C] disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Server Node'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* WireGuard Config Blueprint Modal */}
      {configModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#12161C] border border-zinc-800 rounded-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#F97316]" />
                <h2 className="text-base font-semibold text-white">{configModal.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setConfigModal(null)}
                className="text-sm text-zinc-400 hover:text-white"
              >
                Close
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>VPS Server Interface (/etc/wireguard/wg0.conf)</span>
                <button
                  type="button"
                  onClick={() => navigator.clipboard.writeText(configModal.wg0Conf)}
                  className="inline-flex items-center gap-1 text-[#F97316] hover:text-[#FB923C]"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy
                </button>
              </div>
              <pre className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3 text-xs font-mono text-zinc-200 overflow-x-auto">
                {configModal.wg0Conf}
              </pre>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Android Client Reference Template</span>
                <button
                  type="button"
                  onClick={() => navigator.clipboard.writeText(configModal.clientTemplate)}
                  className="inline-flex items-center gap-1 text-[#F97316] hover:text-[#FB923C]"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy
                </button>
              </div>
              <pre className="bg-[#0B0D10] border border-zinc-800 rounded-lg p-3 text-xs font-mono text-zinc-200 overflow-x-auto">
                {configModal.clientTemplate}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Live VPS Kernel WireGuard Telemetry Modal */}
      {liveWgModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#12161C] border border-zinc-800 rounded-xl max-w-3xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#F97316]" />
                <h2 className="text-base font-semibold text-white">
                  Live WireGuard Telemetry — {liveWgModal.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setLiveWgModal(null)}
                className="text-sm text-zinc-400 hover:text-white"
              >
                Close
              </button>
            </div>
            <div className="text-xs font-mono text-zinc-300">
              {liveWgModal.data.detail}
            </div>
            {liveWgModal.data.peers.length === 0 ? (
              <div className="p-6 text-center text-xs text-zinc-400 bg-[#0B0D10] border border-zinc-800 rounded-lg">
                No active WireGuard kernel peers reported on this node yet.
              </div>
            ) : (
              <div className="overflow-x-auto border border-zinc-800 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800 bg-zinc-900/50 text-zinc-400">
                      <th className="py-2.5 px-3 font-medium">Public Key</th>
                      <th className="py-2.5 px-3 font-medium">Allowed IPs</th>
                      <th className="py-2.5 px-3 font-medium">Last Handshake</th>
                      <th className="py-2.5 px-3 font-medium text-right">RX / TX</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60 font-mono">
                    {liveWgModal.data.peers.map((p) => (
                      <tr key={p.clientPublicKey}>
                        <td className="py-2 px-3 text-zinc-200 truncate max-w-[180px]">
                          {p.clientPublicKey}
                        </td>
                        <td className="py-2 px-3 text-zinc-300">{p.allowedIps}</td>
                        <td className="py-2 px-3 text-zinc-300">
                          {p.latestHandshakeEpoch > 0
                            ? new Date(p.latestHandshakeEpoch * 1000).toLocaleTimeString()
                            : 'No handshake'}
                        </td>
                        <td className="py-2 px-3 text-right text-zinc-300 tabular-nums">
                          {(p.rxBytes / 1024).toFixed(1)} KB / {(p.txBytes / 1024).toFixed(1)} KB
                        </td>
                      </tr>
                    ))}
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
