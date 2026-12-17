import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getEffectiveRuntimeSnapshotSafe } from '../services/runtimeConfigService.js';

const execFileAsync = promisify(execFile);

export function isValidWireGuardPublicKey(key: string): boolean {
  if (typeof key !== 'string' || key.length !== 44 || !key.endsWith('=')) {
    return false;
  }
  const decoded = Buffer.from(key, 'base64');
  return decoded.length === 32;
}

export function allocateNextIpv4FromCidr(subnetCidr: string, usedIps: Set<string>): string | null {
  const [networkPart, maskStr] = subnetCidr.split('/');
  const mask = Number(maskStr || 24);
  if (!networkPart || mask !== 24) {
    throw new Error(`Unsupported subnet CIDR ${subnetCidr}; /24 expected`);
  }
  const octets = networkPart.split('.').map(Number);
  if (octets.length !== 4 || octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) {
    throw new Error(`Invalid IPv4 network prefix: ${subnetCidr}`);
  }
  const prefix = `${octets[0]}.${octets[1]}.${octets[2]}`;
  for (let host = 2; host <= 254; host += 1) {
    const candidate = `${prefix}.${host}`;
    if (!usedIps.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

export async function syncPeerWithVpsAgent(params: {
  managementUrl: string | null;
  action: 'add' | 'remove';
  clientPublicKey: string;
  assignedIp?: string;
}): Promise<{ synced: boolean; detail: string }> {
  const runtimeSnapshot = await getEffectiveRuntimeSnapshotSafe();
  const sharedSecret =
    runtimeSnapshot.wgAgentSharedSecret || process.env.WG_AGENT_SHARED_SECRET?.trim() || '';
  if (!params.managementUrl || !sharedSecret) {
    return {
      synced: false,
      detail: 'VPS management agent URL or WG_AGENT_SHARED_SECRET not configured; peer stored in Neon.',
    };
  }
  try {
    const parsed = new URL(params.managementUrl);
    if (parsed.protocol !== 'https:') {
      return { synced: false, detail: 'Rejected non-HTTPS WireGuard VPS agent URL.' };
    }
    const resp = await fetch(`${parsed.origin}/wg/peers`, {
      method: params.action === 'add' ? 'POST' : 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        'X-WG-Agent-Secret': sharedSecret,
      },
      body: JSON.stringify({
        clientPublicKey: params.clientPublicKey,
        assignedIp: params.assignedIp,
      }),
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) {
      return { synced: false, detail: `VPS agent returned HTTP ${resp.status}` };
    }
    return { synced: true, detail: 'Synchronized peer with WireGuard VPS agent.' };
  } catch (err) {
    return {
      synced: false,
      detail: err instanceof Error ? err.message : 'VPS agent unreachable',
    };
  }
}

export interface LiveVpsPeerStatus {
  clientPublicKey: string;
  endpoint: string | null;
  allowedIps: string;
  latestHandshakeEpoch: number;
  rxBytes: number;
  txBytes: number;
  persistentKeepalive: number;
}

export async function fetchVpsWgStatus(managementUrl: string | null): Promise<{
  reachable: boolean;
  interfaceName?: string;
  listenPort?: number | null;
  peers: LiveVpsPeerStatus[];
  detail: string;
}> {
  const runtimeSnapshot = await getEffectiveRuntimeSnapshotSafe();
  const sharedSecret =
    runtimeSnapshot.wgAgentSharedSecret || process.env.WG_AGENT_SHARED_SECRET?.trim() || '';
  if (!managementUrl || !sharedSecret) {
    return {
      reachable: false,
      peers: [],
      detail: 'VPS managementUrl or WG_AGENT_SHARED_SECRET not configured.',
    };
  }
  try {
    const parsed = new URL(managementUrl);
    if (parsed.protocol !== 'https:') {
      return {
        reachable: false,
        peers: [],
        detail: 'Rejected non-HTTPS WireGuard VPS agent URL.',
      };
    }
    const resp = await fetch(`${parsed.origin}/wg/status`, {
      method: 'GET',
      headers: {
        'X-WG-Agent-Secret': sharedSecret,
      },
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) {
      return {
        reachable: false,
        peers: [],
        detail: `VPS agent returned HTTP ${resp.status}`,
      };
    }
    const data = (await resp.json()) as {
      ok?: boolean;
      interface?: string;
      listenPort?: number | null;
      peers?: LiveVpsPeerStatus[];
      error?: string;
    };
    if (!data.ok) {
      return {
        reachable: false,
        peers: [],
        detail: data.error || 'VPS agent reported WireGuard query failure',
      };
    }
    return {
      reachable: true,
      interfaceName: data.interface,
      listenPort: data.listenPort ?? null,
      peers: Array.isArray(data.peers) ? data.peers : [],
      detail: `Live WireGuard status fetched (${data.peers?.length ?? 0} peers on ${data.interface || 'wg0'})`,
    };
  } catch (err) {
    return {
      reachable: false,
      peers: [],
      detail: err instanceof Error ? err.message : 'VPS agent unreachable',
    };
  }
}

export class LocalWgCliAdapter {
  async addPeer(iface: string, clientPublicKey: string, assignedIp: string): Promise<void> {
    if (!isValidWireGuardPublicKey(clientPublicKey)) {
      throw new Error('Rejected invalid Curve25519 public key');
    }
    if (!/^[a-zA-Z0-9_]{1,15}$/.test(iface)) {
      throw new Error('Invalid WireGuard interface name');
    }
    await execFileAsync('wg', [
      'set',
      iface,
      'peer',
      clientPublicKey,
      'allowed-ips',
      `${assignedIp}/32`,
    ]);
  }

  async removePeer(iface: string, clientPublicKey: string): Promise<void> {
    if (!isValidWireGuardPublicKey(clientPublicKey)) {
      throw new Error('Rejected invalid Curve25519 public key');
    }
    if (!/^[a-zA-Z0-9_]{1,15}$/.test(iface)) {
      throw new Error('Invalid WireGuard interface name');
    }
    await execFileAsync('wg', ['set', iface, 'peer', clientPublicKey, 'remove']);
  }
}

export function renderClientTunnelConfig(params: {
  assignedIp: string;
  primaryDns: string;
  secondaryDns: string;
  mtu: number;
  serverPublicKey: string;
  endpointHost: string;
  endpointPort: number;
  persistentKeepalive: number;
}): string {
  // Note: Client PrivateKey is NEVER transmitted to or stored in Neon.
  return [
    '[Interface]',
    `Address = ${params.assignedIp}/32`,
    `DNS = ${params.primaryDns}, ${params.secondaryDns}`,
    `MTU = ${params.mtu}`,
    '',
    '[Peer]',
    `PublicKey = ${params.serverPublicKey}`,
    `Endpoint = ${params.endpointHost}:${params.endpointPort}`,
    'AllowedIPs = 0.0.0.0/0, ::/0',
    `PersistentKeepalive = ${params.persistentKeepalive}`,
  ].join('\n');
}
