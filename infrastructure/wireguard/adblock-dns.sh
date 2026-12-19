#!/usr/bin/env bash
# QC VPN — Real Server-Side Ad, Tracker & Telemetry DNS Sinkhole Setup
# Runs on a Linux WireGuard VPS node (Debian/Ubuntu) to reduce wasted client
# mobile data by blocking ad/tracker domains before payloads are downloaded.
#
# Usage:
#   sudo bash infrastructure/wireguard/adblock-dns.sh
#
# Security notes:
#   - Binds dnsmasq strictly to the WireGuard tunnel interface (wg0 / 10.8.0.1)
#     so the VPS never becomes an open DNS resolver on the public internet.
#   - Validates downloaded hosts files before atomically replacing the active list.
#   - Does NOT bypass carrier billing or fake zero-rating; only stops avoidable
#     ad/tracker/telemetry traffic from being transferred over MTN/Orange data.

set -euo pipefail

WG_IFACE="${WG_IFACE:-wg0}"
WG_DNS_IP="${WG_DNS_IP:-10.8.0.1}"
UPSTREAM_DNS_1="${UPSTREAM_DNS_1:-1.1.1.1}"
UPSTREAM_DNS_2="${UPSTREAM_DNS_2:-9.9.9.9}"
BLOCKLIST_MODE="${BLOCKLIST_MODE:-standard}"
if [[ "${BLOCKLIST_MODE}" == "strict" ]]; then
  BLOCKLIST_URL="${BLOCKLIST_URL:-https://raw.githubusercontent.com/StevenBlack/hosts/master/alternates/fakenews-gambling/hosts}"
else
  BLOCKLIST_URL="${BLOCKLIST_URL:-https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts}"
fi
BLOCKLIST_FILE="/etc/dnsmasq.d/qc-vpn-blocklist.hosts"
CONF_FILE="/etc/dnsmasq.d/qc-vpn.conf"
TMP_FILE="$(mktemp)"

cleanup() {
  rm -f "${TMP_FILE}"
}
trap cleanup EXIT

if [[ "${EUID}" -ne 0 ]]; then
  echo "Please run as root: sudo bash $0" >&2
  exit 1
fi

echo "[1/4] Installing dnsmasq and curl (if missing)..."
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq dnsmasq curl ca-certificates >/dev/null

echo "[2/4] Downloading verified ad/tracker hosts blocklist (${BLOCKLIST_MODE} mode)..."
curl -fsSL --max-time 60 "${BLOCKLIST_URL}" -o "${TMP_FILE}"

LINE_COUNT="$(wc -l < "${TMP_FILE}")"
if [[ "${LINE_COUNT}" -lt 5000 ]]; then
  echo "Downloaded blocklist looks unexpectedly small (${LINE_COUNT} lines); aborting." >&2
  exit 1
fi

# Extract only safe 0.0.0.0 <domain> entries (no arbitrary directives)
grep -E '^0\.0\.0\.0[[:space:]]+[a-zA-Z0-9.-]+$' "${TMP_FILE}" \
  | grep -vE '0\.0\.0\.0$' \
  > "${BLOCKLIST_FILE}.new"

chmod 0644 "${BLOCKLIST_FILE}.new"
mv -f "${BLOCKLIST_FILE}.new" "${BLOCKLIST_FILE}"

echo "[3/4] Writing WireGuard-scoped dnsmasq config (${CONF_FILE})..."
cat > "${CONF_FILE}" <<EOF
# Managed by QC VPN adblock-dns.sh — bound strictly to WireGuard (${WG_IFACE})
interface=${WG_IFACE}
listen-address=${WG_DNS_IP}
bind-interfaces
except-interface=eth0
no-dhcp-interface=${WG_IFACE}
no-resolv
server=${UPSTREAM_DNS_1}
server=${UPSTREAM_DNS_2}
cache-size=10000
min-cache-ttl=600
max-cache-ttl=86400
neg-ttl=300
bogus-priv
domain-needed
addn-hosts=${BLOCKLIST_FILE}
EOF

echo "[4/4] Checking config and restarting dnsmasq..."
dnsmasq --test
systemctl enable dnsmasq >/dev/null 2>&1 || true
systemctl restart dnsmasq

# Allow DNS (UDP/TCP 53) strictly from WireGuard subnet
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow in on "${WG_IFACE}" to "${WG_DNS_IP}" port 53 proto udp >/dev/null 2>&1 || true
  ufw allow in on "${WG_IFACE}" to "${WG_DNS_IP}" port 53 proto tcp >/dev/null 2>&1 || true
fi

# Weekly refresh cron job
cat > /etc/cron.weekly/qc-vpn-adblock-refresh <<'CRON'
#!/usr/bin/env bash
set -euo pipefail
URL="https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts"
TMP="$(mktemp)"
trap 'rm -f "${TMP}"' EXIT
curl -fsSL --max-time 60 "${URL}" -o "${TMP}"
if [[ "$(wc -l < "${TMP}")" -ge 5000 ]]; then
  grep -E '^0\.0\.0\.0[[:space:]]+[a-zA-Z0-9.-]+$' "${TMP}" \
    | grep -vE '0\.0\.0\.0$' \
    > /etc/dnsmasq.d/qc-vpn-blocklist.hosts.new
  chmod 0644 /etc/dnsmasq.d/qc-vpn-blocklist.hosts.new
  mv -f /etc/dnsmasq.d/qc-vpn-blocklist.hosts.new /etc/dnsmasq.d/qc-vpn-blocklist.hosts
  systemctl reload dnsmasq || systemctl restart dnsmasq
fi
CRON
chmod 0755 /etc/cron.weekly/qc-vpn-adblock-refresh

BLOCKED_COUNT="$(wc -l < "${BLOCKLIST_FILE}")"
echo "QC VPN Ad/Tracker DNS sinkhole active on ${WG_DNS_IP}:53 (${BLOCKED_COUNT} blocked domains)."
echo "Next step: Set 'Ad-Block Primary DNS' to ${WG_DNS_IP} in QC VPN Super Admin -> Config & Diagnostics."
