#!/usr/bin/env bash
set -euo pipefail

# QuickConnect CM VPS Firewall & Kernel Forwarding Hardening Script
WAN_IFACE="${1:-eth0}"
WG_PORT="${WG_ENDPOINT_PORT:-51820}"
ALT_UDP_PORT="${WG_ALT_PORT:-443}"

echo "[1/4] Enabling IPv4 and IPv6 kernel packet forwarding..."
cat <<EOF >/etc/sysctl.d/99-quickconnect-wg.conf
net.ipv4.ip_forward = 1
net.ipv6.conf.all.forwarding = 1
net.core.default_qdisc = fq
net.ipv4.tcp_congestion_control = bbr
EOF
sysctl --system

echo "[2/4] Configuring UFW baseline rules..."
ufw --force reset
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp comment 'SSH administration'
ufw allow 80/tcp comment 'HTTP ACME challenge redirect'
ufw allow 443/tcp comment 'HTTPS API & Admin Console'
ufw allow "${WG_PORT}/udp" comment 'WireGuard primary UDP tunnel'
if [ "${ENABLE_ALT_UDP_443:-false}" = "true" ]; then
  ufw allow "${ALT_UDP_PORT}/udp" comment 'WireGuard optional UDP 443 endpoint'
fi
ufw --force enable

echo "[3/4] Applying NAT masquerading on ${WAN_IFACE}..."
iptables -t nat -C POSTROUTING -s 10.8.0.0/24 -o "${WAN_IFACE}" -j MASQUERADE 2>/dev/null \
  || iptables -t nat -A POSTROUTING -s 10.8.0.0/24 -o "${WAN_IFACE}" -j MASQUERADE

echo "[4/4] Firewall & WireGuard routing configured."
