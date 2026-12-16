#!/usr/bin/env bash
set -euo pipefail

# QuickConnect CM Recovery Script (Neon Cloud PostgreSQL + WireGuard Config)
if [ $# -lt 1 ]; then
  echo "Usage: $0 <path-to-neon_backup.sql.gz> [path-to-wg_config.tar.gz]"
  exit 1
fi

ARCHIVE="$1"
WG_ARCHIVE="${2:-}"

if [ -z "${DATABASE_URL_UNPOOLED:-}" ]; then
  echo "Error: DATABASE_URL_UNPOOLED environment variable is required to restore Neon Cloud PostgreSQL."
  exit 1
fi

echo "Restoring Neon Cloud PostgreSQL backup from ${ARCHIVE}..."
gunzip -c "${ARCHIVE}" | psql "${DATABASE_URL_UNPOOLED}"

if [ -n "${WG_ARCHIVE}" ] && [ -f "${WG_ARCHIVE}" ]; then
  echo "Restoring WireGuard /etc/wireguard configuration from ${WG_ARCHIVE}..."
  tar -xzf "${WG_ARCHIVE}" -C /
fi

echo "Recovery finished."
