# QuickConnect CM — Architecture, Deployment & Cameroon Carrier Testing Guide

## 1. Centralized System Architecture (Neon Cloud PostgreSQL Exclusive)
QuickConnect CM separates the **Control Plane** (Node.js/Express + Neon Cloud PostgreSQL via Drizzle ORM + React Website/Admin Console) from the **Data Plane** (WireGuard UDP tunnels on independent Linux VPS nodes):
- **Neon Cloud PostgreSQL (`backend/src/database/`)**: Exclusive persistent database using `@neondatabase/serverless` and Drizzle ORM across **63 relational tables** (`auth`, `vpn`, `billing`, `telemetry`, `governance`, `cms`). Managed via `npm run db:generate`, `npm run db:migrate`, and `npm run db:check`.
- **Backend Control Plane (`backend/src/`, `server.ts`)**: Express + TypeScript REST API (`/api/v1/*`), Argon2id password hashing, 15-minute JWT access tokens + rotating SHA-256 refresh tokens, first-run `POST /api/v1/auth/bootstrap-admin` claim, atomic `SELECT ... FOR UPDATE` IPv4 allocation in `POST /api/v1/peer`, server-clock-enforced 7-day trial validation, **idempotent WireGuard traffic metering & 500 GB allowance enforcement** (`usageService.ts`), dynamic SEO `/sitemap.xml` & `/robots.txt`, and Super Admin manual payment verification.
- **Public Marketing Website, Blog & SEO (`src/components/public/`)**: Public `/` home, 500 GB carrier-transparent service explanation, 10 original technical articles under `/blog/*`, dynamic `<title>`/OG/Twitter/JSON-LD (`SeoHead.tsx`), `/contact` persisted to Neon (`contact_messages`), legal pages (`/privacy`, `/terms`, `/refund`), and Cookie Consent banner editable live via **Admin Console -> Website & SEO**.
- **Android Client (`android/`)**: Official `com.wireguard.android:tunnel` (`GoBackend`), `KeystoreCryptoManager` (Android Keystore AES-256-GCM + DataStore only, no Room/SQLite), animated **Padlock/Key verification indicator** (turns green only when OS `TRANSPORT_VPN` + handshake freshness are confirmed), live speed/duration/500 GB progress bar, `TunnelController` with UDP socket pre-check & auto-failover, `NetworkMonitor` + `CarrierOptimizer` (dual-SIM detection for `624/01` MTN and `624/02` Orange, MTU 1280, Keepalive 25s), `DnsManager`, and in-app Login/Register/Trial/Manual Payment UI.
- **Operations Console (`src/`)**: React + TypeScript SPA storing JWTs strictly in JS memory (`src/lib/apiClient.ts`) and communicating solely with `/api/v1/*`.

## 2. Neon Database & Control-Plane Setup (Node, Vercel & Netlify)
QuickConnect CM runs cleanly on standalone Node.js (`server.ts`), **Vercel** (`vercel.json` + `api/index.ts`), and **Netlify** (`netlify.toml` + `netlify/functions/api.ts`) using `@neondatabase/serverless` with `ws` WebSocket support and real-time Server-Sent Events (`/api/v1/admin/stream`).

> **Important Network Boundary**: Serverless HTTP platforms (Vercel and Netlify) cannot bind UDP port `51820` or create kernel `wg0` (`NET_ADMIN`) interfaces. Therefore, Vercel/Netlify host the real-time **Control Plane**, public website/CMS, REST API, Neon connection pool, and Operations Console, while encrypted WireGuard UDP tunnels run on the **Linux VPS nodes** (`infrastructure/`) managed in real time via HTTPS (`wg-agent.mjs`).

1. Provision a Neon Cloud PostgreSQL project and configure these environment variables in `.env`, Vercel Project Settings, or Netlify Environment Variables (also manageable/rotatable by Super Admin inside **Config & Diagnostics**):
   - `DATABASE_URL` (pooled Neon URL)
   - `DATABASE_URL_UNPOOLED` (direct Neon URL for `drizzle-kit` migrations & `pg_dump`)
   - `APP_URL` (`https://quickconnectcm.online` or `https://quick-connect-cm-bmqv.vercel.app`)
   - `API_DOMAIN` (`https://quickconnectcm.online/api` or `https://quick-connect-cm-bmqv.vercel.app/api`)
   - `JWT_ACCESS_SECRET` (required in Vercel/Netlify serverless runtimes; 64-char hex random secret)
   - `JWT_REFRESH_SECRET` (64-char hex random secret)
   - `PASSWORD_RESET_SECRET` (64-char hex random secret)
   - `WG_AGENT_SHARED_SECRET` (shared header secret matching `/wg/` on VPS nodes)
   - `ANDROID_PACKAGE_NAME` (`com.quickconnect.cm`) & `ANDROID_SHA256_CERT_FINGERPRINT` (for Play Store TWA `/.well-known/assetlinks.json`)
   - `CORS_ALLOWED_ORIGINS` (defaults to `quickconnectcm.online`, `www.quickconnectcm.online`, and `quick-connect-cm-bmqv.vercel.app`)
2. Install dependencies and apply the 63-table Drizzle schema (`0000`, `0001`, `0002`):
   ```bash
   npm install
   npm run db:migrate
   npm run db:check
   ```
3. Deploy the Control Plane to **Vercel** (`vercel --prod`, configured via `vercel.json` -> `api/index.ts` + `dist/`) or **Netlify** (`netlify deploy --prod`, configured via `netlify/functions/api.ts` + `dist/`).
4. Open `https://quickconnectcm.online/` and click **Admin Console Sign In** (or navigate to `/admin`) to complete the **First-Run Super Admin Claim** (`POST /api/v1/auth/bootstrap-admin`), which ensures baseline regions, 17 planned target locations, the 500 GB monthly plan + XAF add-ons, 10 SEO educational articles, and locks further admin claiming.

## 3. SEO, Google Search Console & AdSense Editorial Verification
1. Verify live SEO artifacts after deployment:
   - `https://quickconnectcm.online/robots.txt` (`Allow: /`, `Disallow: /api/`, `Sitemap: https://quickconnectcm.online/sitemap.xml`)
   - `https://quickconnectcm.online/sitemap.xml` (dynamically includes all public pages + every published Neon `blog_articles` slug)
2. Open **Google Search Console**, add `https://quickconnectcm.online` as a property, verify ownership via DNS TXT record, and submit `sitemap.xml`.
3. Customize site title, hero copy, 500 GB carrier-transparency statement, legal pages (Privacy, Terms, Refund, Cookies, AdSense Disclosure), and publish/edit blog guides directly inside **Admin Console -> Website & SEO**. Never display fabricated AdSense verification codes or unapproved ad units until Google AdSense formally approves the domain.

## 4. VPS & WireGuard Server Deployment
1. Provision an Ubuntu 24.04 LTS VPS with a public IPv4 (and optional IPv6) address.
2. Run `sudo bash infrastructure/wireguard/firewall.sh eth0` to enable IP forwarding (`net.ipv4.ip_forward=1`), BBR congestion control, UFW rules (`443/tcp`, `51820/udp`), and NAT masquerading.
3. Generate server WireGuard keys on the VPS (`wg genkey | tee privatekey | wg pubkey > publickey`) and configure `/etc/wireguard/wg0.conf` from `infrastructure/wireguard/wg0.conf.example`.
4. Launch WireGuard and Nginx TLS reverse proxy: `docker compose -f infrastructure/docker-compose.yml up -d`.
5. Start the authenticated loopback WireGuard peer agent (`WG_AGENT_SHARED_SECRET=... node infrastructure/wireguard/wg-agent.mjs`) behind Nginx `/wg/` (`infrastructure/nginx/quickconnect.conf`). It exposes `POST/DELETE /wg/peers` and `GET /wg/status` (`wg show <iface> dump`).
6. Register the VPS node in the Operations Console (`Server Fleet -> Register Server`) using the server's **public key** and management URL (`https://cm-dla-01.quickconnectcm.online`), run the live reachability probe, and click **Sync Live WG Telemetry** (`POST /api/v1/admin/servers/:id/sync-telemetry`) to pull live kernel handshakes & `rxBytes`/`txBytes` into Neon (`recordIdempotentWireGuardTraffic`).

## 5. Android Studio Build & Release (Native WireGuard TUN Engine)
1. Open `android/` in Android Studio Ladybug+ (JDK 17, Gradle 8.7+, `minSdk = 24`, `targetSdk = 35`).
2. Pass your production domain at build time:
   ```bash
   ./gradlew assembleRelease -PQUICKCONNECT_API_URL=https://quickconnectcm.online
   ```
3. Build signed AAB for Play App Signing: `./gradlew bundleRelease`.

## 6. PWABuilder Packaging (`https://quickconnectcm.online`)
QuickConnect CM is pre-configured for **PWABuilder** (`https://www.pwabuilder.com/`) with a complete Web App Manifest (`/manifest.webmanifest`), Workbox service worker (`/sw.js`), PNG icons (`192x192`, `512x512`, `maskable`), store screenshots, and `/.well-known/assetlinks.json`.

> **Important Security & Tunnel Boundary**: Browser/WebView containers in PWABuilder packages cannot open OS-level WireGuard TUN interfaces (`VpnService` on Android / `NEPacketTunnelProvider` on iOS). PWABuilder bundles `https://quickconnectcm.online` as an installable app for operations, user portal, billing, and WireGuard peer config management; true encrypted WireGuard VPN traffic on Android devices is handled by the native Kotlin app in `android/` (`com.wireguard.android:tunnel`).

1. Deploy the app to `https://quickconnectcm.online` (Vercel or Netlify) and verify `https://quickconnectcm.online/api/health` returns `200 OK`.
2. Open `https://www.pwabuilder.com/`, enter `https://quickconnectcm.online`, and click **Start**.
3. **Google Play Store (Android TWA)**:
   - Package with PWABuilder Android (`Package ID`: `com.quickconnect.cm`, `Host`: `quickconnectcm.online`).
   - Copy the generated signing **SHA-256 certificate fingerprint** from PWABuilder / Google Play Console and set `ANDROID_SHA256_CERT_FINGERPRINT` in your Vercel/Netlify environment variables so `https://quickconnectcm.online/.well-known/assetlinks.json` validates Trusted Web Activity cleanly without browser bars.
4. **Apple App Store (iOS)** & **Microsoft Store (Windows)**:
   - Export the iOS Xcode package and Windows `.msix` package directly from PWABuilder using `https://quickconnectcm.online`, sign with your Apple Developer / Partner Center certificates, and submit.

## 7. Neon Backup, Point-in-Time Recovery & Rollback
1. Create a pre-migration Neon logical backup snapshot:
   ```bash
   pg_dump "$DATABASE_URL_UNPOOLED" -Fc -f quickconnectcm-pre-upgrade.dump
   ```
2. For Neon instant branching / PITR rollback, restore a branch to a point-in-time timestamp in the Neon Console (`Branches -> Restore`) or restore cleanly via `infrastructure/wireguard/recovery.sh`.
3. Never deploy unverified schema modifications without checking `npm run db:check` and keeping migrations idempotent.

## 8. MTN Cameroon (`624/01`) & Orange Cameroon (`624/02`) Real-Device Testing
1. Verify an active legitimate mobile data bundle on the target SIM slot (note: QuickConnect CM's 500 GB allowance is a VPN server traffic entitlement; it never converts 50 MB of carrier data into 500 GB of operator connectivity).
2. Confirm `CarrierOptimizer` detects the active data subscription (`MTN Cameroon` or `Orange Cameroon`) on dual-SIM devices.
3. Connect over 4G/LTE and 3G (`MTU = 1280`, `PersistentKeepalive = 25s`), confirm the green **Padlock + Key** verification badge turns green only after `TRANSPORT_VPN` and handshake confirmation, and verify exit IP (`GET /api/v1/ip-check`) matches the WireGuard VPS public IP.
4. Toggle Wi-Fi on/off and switch active data SIMs to confirm `NetworkMonitor` + `TunnelController` recover the tunnel with exponential backoff.
5. Verify DNS leak check (`DiagnosticsManager` + `DnsManager`), real-time 500 GB meter checkpoints (`POST /api/v1/usage/report`), and Android System Settings -> VPN -> QuickConnect CM -> *Always-on VPN* + *Block connections without VPN*.
