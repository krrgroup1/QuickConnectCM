# QuickConnect CM — Production Android WireGuard VPN & Neon Cloud Platform

QuickConnect CM is a production-ready VPN ecosystem engineered for Cameroon mobile networks (**MTN Cameroon** `624/01` and **Orange Cameroon** `624/02`), powered exclusively by **Neon Cloud PostgreSQL** + **Drizzle ORM** as the single persistent application database.

## Repository Structure
- `src/`, `server.ts`, `api/index.ts`, `netlify/functions/api.ts` — Express + React + TypeScript Operations & Administration Console and serverless adapters for **Vercel** (`vercel.json`) and **Netlify** (`netlify.toml`), communicating exclusively with `/api/v1/*` and streaming live Neon telemetry over SSE (`/api/v1/admin/stream`).
- `backend/` — Node.js + Express + TypeScript + `@neondatabase/serverless` (with `ws` WebSocket support) + Drizzle ORM (48 relational tables across auth, VPN, billing, telemetry, and governance) + Argon2id authentication + rotating JWT sessions + live VPS WireGuard telemetry sync (`POST /api/v1/admin/servers/:id/sync-telemetry`).
- `android/` — Android Studio Kotlin + Jetpack Compose + Material 3 + Hilt + `DataStore`/KeyStore + official `com.wireguard.android:tunnel` client (`TunnelController`, `NetworkMonitor`, `CarrierOptimizer`, `SelectServerScreen`, `SubscriptionManager`, `DiagnosticsManager`).
- `infrastructure/` — Docker Compose WireGuard + Nginx TLS stack, loopback-bound authenticated `wg-agent.mjs` peer controller (`POST/DELETE /wg/peers`, `GET /wg/status`), UFW/iptables hardening (`firewall.sh`), and Neon `pg_dump` / `psql` backup & recovery scripts.
- `docs/` — Architecture, Neon Cloud migration/deployment, Vercel/Netlify & VPS setup, MTN/Orange Cameroon real-device testing guides, privacy policy, and security incident procedures.

## Production Endpoints (`quickconnectcm.online`)
- **Frontend & Installable PWA**: `https://quickconnectcm.online`
- **Backend API**: `https://quickconnectcm.online/api` (also versioned at `/api/v1`)
- **Health Endpoint**: `https://quickconnectcm.online/api/health`
- **PWABuilder Store Readiness**: Full Web App Manifest (`/manifest.webmanifest`), PNG icons (`192x192`, `512x512`, `maskable`, `180x180` Apple touch icon), wide/narrow store screenshots, Workbox service worker, and dynamic Google Play TWA verification (`/.well-known/assetlinks.json`).

## Mandatory Database & Security Boundaries
- **Neon Cloud PostgreSQL Only**: All application records, subscriptions, 14-day trials, peer IP allocations, and audit logs live exclusively in Neon Cloud PostgreSQL via Drizzle ORM. No SQLite/Room, Redis, Firebase, or local Postgres containers are used.
- **Control Plane vs. WireGuard Data Plane**: Vercel and Netlify host the real-time Control Plane, Admin Console, REST API, and SSE stream backed by Neon Cloud PostgreSQL. Because serverless HTTP functions cannot bind UDP `51820` or create kernel `wg0` interfaces, encrypted WireGuard VPN tunnels terminate on the Linux VPS nodes (`infrastructure/`) synchronized in real time via HTTPS (`wg-agent.mjs`).
- **Native Tunnel vs. PWABuilder Boundary**: PWABuilder packages `https://quickconnectcm.online` for Play Store (TWA), App Store (`WKWebView`), and Microsoft Store for account management, server status, peer provisioning, and billing; OS-level encrypted WireGuard VPN tunneling uses the native Kotlin `com.wireguard.android:tunnel` client in `android/` (since browser/WebView sandboxes cannot open kernel TUN interfaces).
- **Cryptographic Key Isolation**: Client Curve25519 private keys are generated on-device and sealed with Android Keystore AES-256-GCM; private keys never leave the device or enter Neon.
- **Truthful Availability**: Server endpoints appear operational only after registration and live probe verification; subscriptions activate exclusively after verified payment-provider webhooks.
