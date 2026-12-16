#!/usr/bin/env node
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const SHARED_SECRET = process.env.WG_AGENT_SHARED_SECRET || '';
const WG_IFACE = process.env.WG_INTERFACE || 'wg0';
const PORT = Number(process.env.WG_AGENT_PORT || 8443);

if (!SHARED_SECRET || SHARED_SECRET.length < 24) {
  console.error('WG_AGENT_SHARED_SECRET (>=24 chars) is required.');
  process.exit(1);
}

function isValidPubKey(k) {
  return typeof k === 'string' && k.length === 44 && k.endsWith('=') && Buffer.from(k, 'base64').length === 32;
}

function isValidIpv4(ip) {
  return /^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(ip);
}

function parseWgDump(rawDump) {
  const lines = rawDump.trim().split('\n').filter(Boolean);
  if (lines.length === 0) {
    return { publicKey: null, listenPort: null, peers: [] };
  }
  const ifaceParts = lines[0].split('\t');
  const peers = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split('\t');
    if (cols.length < 8) continue;
    peers.push({
      clientPublicKey: cols[0],
      endpoint: cols[2] === '(none)' ? null : cols[2],
      allowedIps: cols[3],
      latestHandshakeEpoch: Number(cols[4]) || 0,
      rxBytes: Number(cols[5]) || 0,
      txBytes: Number(cols[6]) || 0,
      persistentKeepalive: cols[7] === 'off' ? 0 : Number(cols[7]) || 0,
    });
  }
  return {
    publicKey: ifaceParts[1] || null,
    listenPort: Number(ifaceParts[2]) || null,
    peers,
  };
}

const server = http.createServer(async (req, res) => {
  const provided = String(req.headers['x-wg-agent-secret'] || '');
  const a = Buffer.from(provided);
  const b = Buffer.from(SHARED_SECRET);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Unauthorized' }));
    return;
  }

  if (req.url === '/wg/status' && req.method === 'GET') {
    try {
      const { stdout } = await execFileAsync('wg', ['show', WG_IFACE, 'dump']);
      const parsed = parseWgDump(stdout);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          interface: WG_IFACE,
          ...parsed,
          timestamp: new Date().toISOString(),
        }),
      );
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'wg show failed' }));
    }
    return;
  }

  if (req.url !== '/wg/peers' || (req.method !== 'POST' && req.method !== 'DELETE')) {
    res.writeHead(404);
    res.end();
    return;
  }

  let body = '';
  for await (const chunk of req) body += chunk;
  const parsed = JSON.parse(body || '{}');
  const { clientPublicKey, assignedIp } = parsed;

  if (!isValidPubKey(clientPublicKey)) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Invalid WireGuard public key' }));
    return;
  }

  try {
    if (req.method === 'POST') {
      if (!isValidIpv4(String(assignedIp))) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid assignedIp' }));
        return;
      }
      await execFileAsync('wg', ['set', WG_IFACE, 'peer', clientPublicKey, 'allowed-ips', `${assignedIp}/32`]);
    } else {
      await execFileAsync('wg', ['set', WG_IFACE, 'peer', clientPublicKey, 'remove']);
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'wg set failed' }));
  }
});

// Bind strictly to loopback; terminate TLS via Nginx reverse proxy with IP allowlist
server.listen(PORT, '127.0.0.1', () => {
  console.log(`QuickConnect WireGuard VPS Agent listening on 127.0.0.1:${PORT}`);
});
