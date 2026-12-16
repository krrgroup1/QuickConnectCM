import React, { useMemo, useState } from 'react';
import { Ban } from 'lucide-react';
import { revokePeer } from '../lib/apiClient';
import type { VpnPeer } from '../types/vpn';

interface PeersPanelProps {
  peers: VpnPeer[];
  onRefresh: () => Promise<void>;
}

export const PeersPanel: React.FC<PeersPanelProps> = ({ peers, onRefresh }) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'revoked'>('all');
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return peers.filter((p) => {
      const matchesQ =
        !q ||
        p.serverId.toLowerCase().includes(q) ||
        p.assignedIp.toLowerCase().includes(q) ||
        p.clientPublicKey.toLowerCase().includes(q) ||
        p.userId.toLowerCase().includes(q);
      const matchesStatus = statusFilter === 'all' || p.status === statusFilter;
      return matchesQ && matchesStatus;
    });
  }, [peers, search, statusFilter]);

  const handleRevoke = async (peerId: string) => {
    setError(null);
    setRevokingId(peerId);
    try {
      await revokePeer(peerId);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke peer');
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-zinc-800/80 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-white">
          WireGuard Peer Allocations
        </h1>
        <p className="text-sm text-zinc-400">
          Inspect device public keys and tunnel IPv4 allocations stored in Neon, and immediately revoke compromised peers.
        </p>
      </div>

      {error && (
        <div className="bg-red-950/40 border border-red-800/70 text-red-200 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by server ID, tunnel IP, or public key..."
          className="bg-[#12161C] border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F97316] sm:w-96"
        />
        <div className="inline-flex items-center gap-1 p-1 bg-[#12161C] border border-zinc-800 rounded-lg self-start">
          {(['all', 'active', 'revoked'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === st ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-[#12161C] border border-zinc-800/80 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-400">
            No WireGuard peers recorded yet. Android clients allocate peers atomically via POST /api/v1/peer.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-400 bg-zinc-900/40">
                  <th className="py-3 px-4 font-medium">Peer / Device</th>
                  <th className="py-3 px-4 font-medium">Server</th>
                  <th className="py-3 px-4 font-medium">Tunnel IP</th>
                  <th className="py-3 px-4 font-medium">Client Public Key</th>
                  <th className="py-3 px-4 font-medium">Allocated</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-zinc-900/30">
                    <td className="py-3 px-4">
                      <div className="font-mono text-xs text-white truncate max-w-[160px]">
                        {p.deviceId}
                      </div>
                      <div className="font-mono text-xs text-zinc-500 truncate max-w-[160px]">
                        {p.userId}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-zinc-300">{p.serverId}</td>
                    <td className="py-3 px-4 font-mono text-xs text-white">{p.assignedIp}</td>
                    <td className="py-3 px-4 font-mono text-xs text-zinc-400 max-w-[180px] truncate">
                      {p.clientPublicKey}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-zinc-400 whitespace-nowrap">
                      {new Date(p.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span
                        className={
                          p.status === 'active' ? 'text-emerald-400 font-medium' : 'text-red-400'
                        }
                      >
                        {p.status.toUpperCase()}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {p.status === 'active' && (
                        <button
                          type="button"
                          disabled={revokingId === p.id}
                          onClick={() => handleRevoke(p.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-zinc-800 text-xs text-red-400 hover:border-red-700 disabled:opacity-50"
                        >
                          <Ban className="w-3 h-3" />{' '}
                          {revokingId === p.id ? 'Revoking...' : 'Revoke'}
                        </button>
                      )}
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
