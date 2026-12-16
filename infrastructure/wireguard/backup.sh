#!/usr/bin/env bash
set -euo pipefail

# QuickConnect CM WireGuard VPS Config Backup (Database backups run via Neon Cloud Branching & pg_dump)
BACKUP_DIR="${BACKUP_DIR:-/var/backups/quickconnect-wg}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "${BACKUP_DIR}"

echo "Backing up WireGuard VPS configuration..."
tar -czf "${BACKUP_DIR}/wg_${STAMP}.tar.gz" -C /etc wireguard 2>/dev/null || true

if [ -n "${DATABASE_URL_UNPOOLED:-}" ]; then
  echo "Creating logical Neon PostgreSQL snapshot..."
  pg_dump "${DATABASE_URL_UNPOOLED}" | gzip > "${BACKUP_DIR}/neon_${STAMP}.sql.gz"
fi

echo "Backup completed in ${BACKUP_DIR} (${STAMP})."
