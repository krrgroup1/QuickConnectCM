# QuickConnect CM — Privacy Policy, Terms of Service & Security Procedures

## 1. Privacy Policy & No-Logs Commitment
QuickConnect CM enforces strict data minimization in **Neon Cloud PostgreSQL**:
- **Never Logged**: Browsing history, destination IP addresses, DNS query payloads, packet contents, and traffic payloads are never logged or inspected.
- **Never Stored Server-Side**: Client Curve25519 private keys remain sealed in Android Hardware/TEE Keystore and are never transmitted to or stored in Neon.
- **Operational Metadata**: Account email (with Argon2id password hash), device registration fingerprint, subscription/trial status, server-side peer allocation timestamp, assigned tunnel IP (`10.8.0.x`), and aggregate session byte counters (`bytes_rx`, `bytes_tx`) are retained strictly to enforce capacity limits, prevent trial abuse, and troubleshoot connectivity.

## 2. Data Retention Policy
- **Active Peer Allocations**: Retained while the session or device is active; revoked peer IP bindings are purged on the schedule defined in `data_policies.revoked_peer_retention_days` (default 30 days).
- **Diagnostic Reports**: User-submitted network/DNS leak diagnostics are retained according to `data_policies.diagnostic_retention_days` (default 90 days).
- **Audit Logs & Billing Records**: Administrative audit logs (`admin_audit_logs`) and verified payment references (`payment_transactions`, `payment_submissions`, `payment_webhooks`) are retained for regulatory accounting compliance.
- **Aggregate Usage Metering**: `data_usage_records` and `usage_sync_checkpoints` track only aggregate encrypted tunnel volume (`bytes_rx`, `bytes_tx`) per peer/day/month to enforce the 500 GB and custom service allowances—never destination websites, DNS hostnames, or packet payloads.

## 3. Terms of Service & Carrier Transparency
- QuickConnect CM provides encrypted WireGuard tunneling over legitimate internet connectivity supplied by the user's carrier or ISP (such as MTN Cameroon or Orange Cameroon).
- **No Carrier Bypass Claims**: A 500 GB QuickConnect CM subscription defines the metered traffic allowance across QuickConnect CM's WireGuard servers; it does not convert a 50 MB mobile operator bundle into 500 GB of operator connectivity unless a separate carrier-sponsored agreement is explicitly active.
- Abuse, unauthorized network scanning, or automated trial circumvention results in account suspension (`PATCH /api/v1/admin/users/:id/status`) and immediate WireGuard peer revocation.

## 4. Security Incident Response Procedure
1. **Detection**: Monitor `/api/v1/health`, `security_events`, `system_events`, and `admin_audit_logs` in Neon.
2. **Containment**: Revoke compromised peers via `DELETE /api/v1/peer/:peerId` or Operations Console -> `WireGuard Peers -> Revoke` (propagating removal to `wg-agent.mjs`); rotate `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `WG_AGENT_SHARED_SECRET`, and affected WireGuard server keys.
3. **Eradication & Recovery**: Restore clean Neon backup snapshot via `infrastructure/wireguard/recovery.sh` (`psql "${DATABASE_URL_UNPOOLED}"`) or Neon Console point-in-time recovery, and revoke active `refresh_tokens` / `user_sessions`.
4. **Notification**: Inform affected subscribers via verified account email and publish a maintenance notice via `app_settings.maintenance_mode`.
