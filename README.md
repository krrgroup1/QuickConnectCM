# QuickConnect CM — Complete Production Setup, Real-Time VPN Configuration & App Store / Play Store Bundling Guide

**QuickConnect CM** (`https://quickconnectcm.online`) is a production WireGuard VPN platform built for **MTN Cameroon (`624/01`)**, **Orange Cameroon (`624/02`)**, and international networks. It combines a serverless **Control Plane** (Express + Drizzle ORM + Neon Cloud PostgreSQL + React Website/Admin Console/Subscriber Portal) with self-hosted **Linux WireGuard VPS nodes** (`/infrastructure`) and a **Native Android WireGuard Client** (`/android`).

---

## Architecture & Store Packaging Truths (Read Before Deploying)

1. **Control Plane vs. VPN Data Plane**:
   - **Vercel / Netlify (`https://quickconnectcm.online`)** host the public website, SEO sitemap/articles, Subscriber Portal, Super Admin Console, and `/api/v1/*` REST API backed exclusively by **Neon Cloud PostgreSQL** (63 tables).
   - **Linux WireGuard VPS Nodes (`/infrastructure`)** run the actual encrypted UDP port `51820` WireGuard tunnels and `wg-agent.mjs` HTTPS agent, because serverless HTTP hosts (Vercel/Netlify) cannot bind UDP ports or kernel `wg0` interfaces.
2. **Native Android App (`/android`) vs. PWABuilder Store Packages**:
   - **Native Android App (`/android` — `com.quickconnect.cm`)**: Full **Google Play Store `.aab` / direct `.apk`** application containing Sign In, Registration, Forgot Password, 7-Day Free Trial, Manual MoMo/Orange Money payments, 500 GB data meter, server selector, animated padlock/key tunnel indicator, live speed/timer telemetry, and the **real OS-level WireGuard TUN engine (`com.wireguard.android:tunnel`)**.
   - **PWABuilder Store Packages (`https://quickconnectcm.online`)**: Packages the installable PWA (website, Subscriber Portal, trial activation, manual payment submission, receipt upload, 500 GB meter, and Super Admin console) for **Google Play (Android TWA)**, **Apple App Store (iOS Xcode wrapper)**, and **Microsoft Store**. Browser/WebView wrappers cannot open OS `VpnService` / `NEPacketTunnelProvider` interfaces—so **Android users install `/android` (or Play Store `com.quickconnect.cm`) for active encrypted VPN tunneling**, while iOS PWABuilder installs the full portal/account/billing experience (an iOS native tunnel requires an Apple `NetworkExtension` + `WireGuardKit` target in Xcode).

---

## Part 1: Real-Time Backend & Domain Setup (`quickconnectcm.online`)

### Step 1. Provision Neon Cloud PostgreSQL
1. Ensure your Neon database is provisioned and pull/set these secrets in `.env` (local), Vercel Environment Variables, or Netlify Environment Variables:
   ```env
   DATABASE_URL="postgres://...@...-pooler.../neondb?sslmode=require"
   DATABASE_URL_UNPOOLED="postgres://...@.../neondb?sslmode=require"
   # Primary Domain:
   APP_URL="https://quickconnectcm.online"
   API_DOMAIN="https://quickconnectcm.online/api"
   # Also works simultaneously on Vercel serverless deployment domain:
   # APP_URL="https://quick-connect-cm-bmqv.vercel.app"
   # API_DOMAIN="https://quick-connect-cm-bmqv.vercel.app/api"
   CORS_ALLOWED_ORIGINS="https://quickconnectcm.online,https://www.quickconnectcm.online,https://quick-connect-cm-bmqv.vercel.app"
   JWT_ACCESS_SECRET="<generate-64-hex-random-secret>"
   JWT_REFRESH_SECRET="<generate-64-hex-random-secret>"
   PASSWORD_RESET_SECRET="<generate-64-hex-random-secret>"
   WG_AGENT_SHARED_SECRET="<generate-64-hex-random-secret>"
   ANDROID_PACKAGE_NAME="com.quickconnect.cm"
   ANDROID_SHA256_CERT_FINGERPRINT="<from-play-console-or-pwabuilder>"
   ```
2. Apply migrations and verify the 63-table schema:
   ```bash
   npm install
   npm run db:migrate
   npm run db:check
   ```

### Step 2. Deploy Control Plane (Vercel or Netlify)
- **Vercel**:
  ```bash
  npm run build
  vercel --prod
  ```
  `vercel.json` routes `/api/*`, `/sitemap.xml`, `/robots.txt`, and `/.well-known/assetlinks.json` to `api/index.ts`, and serves the compiled Vite PWA (`dist/`).
- **Netlify**:
  ```bash
  npm run build
  netlify deploy --prod
  ```
  `netlify.toml` routes `/api/*`, `/sitemap.xml`, `/robots.txt`, and `/.well-known/assetlinks.json` to `netlify/functions/api.ts`.
- Point your DNS records for `quickconnectcm.online` and `www.quickconnectcm.online` to your Vercel/Netlify project and verify:
  - `https://quickconnectcm.online/api/health` returns `"status": "ok"` and `"neonConnected": true`
  - `https://quickconnectcm.online/sitemap.xml` returns XML containing public routes + 10 seeded articles
  - `https://quickconnectcm.online/robots.txt` returns `Sitemap: https://quickconnectcm.online/sitemap.xml`

---

## Part 2: Deploy Real WireGuard VPS Server(s) (`/infrastructure`)

Users can only establish live encrypted VPN connections once at least one real Linux WireGuard VPS node is running and registered in Neon.

1. **Provision an Ubuntu 24.04 LTS VPS** (in Douala, Frankfurt, Nairobi, Miami, etc.) with public IPv4 and Docker installed.
2. **Clone/copy `/infrastructure` to the VPS** and open firewall ports (`443/tcp`, `51820/udp`, IPv4 forwarding, NAT masquerading, BBR congestion control):
   ```bash
   sudo bash infrastructure/wireguard/firewall.sh eth0
   ```
3. **Generate WireGuard Server Keys**:
   ```bash
   wg genkey | tee /etc/wireguard/privatekey | wg pubkey > /etc/wireguard/publickey
   ```
   Copy `/infrastructure/wireguard/wg0.conf.example` to `/etc/wireguard/wg0.conf` and insert the generated server `PrivateKey`.
4. **Configure TLS & Start WireGuard + `wg-agent.mjs`**:
   - Point your node subdomain (e.g., `cm-dla-01.quickconnectcm.online`) to the VPS IP and configure Nginx TLS (`/infrastructure/nginx/quickconnect.conf`) to proxy `/wg/` to the local agent.
   - Export the exact same `WG_AGENT_SHARED_SECRET` set on Vercel/Netlify:
     ```bash
     export WG_AGENT_SHARED_SECRET="<same-secret-as-vercel-netlify>"
     docker compose -f infrastructure/docker-compose.yml up -d
     node infrastructure/wireguard/wg-agent.mjs
     ```

---

## Part 3: Super Admin Live Configuration (`https://quickconnectcm.online`)

1. Open `https://quickconnectcm.online/`, click **Sign In**, and complete the one-time **Super Admin Claim** (`POST /api/v1/auth/bootstrap-admin`).
2. **Register Your VPS Server (`Server Fleet → Register Server`)**:
   - Enter Name (e.g. `Douala Core 01`), Location (`CM · Douala`), Endpoint Host (`cm-dla-01.quickconnectcm.online`), UDP Port (`51820`), Tier (`free` or `premium`), Subnet (`10.8.0.0/24`), Server Public Key (from `/etc/wireguard/publickey`), and Management URL (`https://cm-dla-01.quickconnectcm.online`).
   - Run **Probe Endpoint** (confirms live TCP/agent reachability), set status to **Online**, and click **Sync Live WG Telemetry** whenever needed to pull real kernel handshakes and `rxBytes`/`txBytes` into Neon.
3. **Enable Real Payment Methods (`Users & Billing → Payment Methods & FX`)**:
   - Edit **MTN Mobile Money (Cameroon)**, **Orange Money (Cameroon)**, and **International Manual Transfer**, enter your real recipient name + phone/account number + transfer instructions, verify **XAF / USD / EUR** exchange rates, and toggle **Enabled** ON. *(No payment numbers are hardcoded in code.)*
4. **Review 500 GB Plans & Data Policies (`Users & Billing → Plans & Tiers` & `500 GB & Data Usage`)**:
   - Confirm the seeded `500 GB Monthly` plan (`plan_500gb_monthly`), extra data add-ons (`+25 GB`, `+100 GB`, `+250 GB`), daily/weekly quotas, throttling/hard-cap policy, and 7-day trial defaults.
5. **Tune Cameroon Network Defaults & Serverless Runtime Secrets (`Config & Diagnostics`)**:
   - Set Default MTU (`1280`), Persistent Keepalive (`25s`), Primary/Secondary DNS (`1.1.1.1` / `9.9.9.9`), Auto-Failover (`Enabled`), UDP Connectivity Check (`Enabled`), Network Change Detection (`Enabled`), and Max Reconnect Attempts (`5`).
   - Inside the **Super Admin Serverless Runtime, Dual Domains & Deployment Secrets** section, manage `APP_URL` / `API_DOMAIN` for both `https://quickconnectcm.online` and `https://quick-connect-cm-bmqv.vercel.app`, configure `ANDROID_PACKAGE_NAME` & `ANDROID_SHA256_CERT_FINGERPRINT` (`/.well-known/assetlinks.json`), test `DATABASE_URL` / `DATABASE_URL_UNPOOLED` connectivity against Neon, and generate/rotate strong 64-char random secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `PASSWORD_RESET_SECRET`, `WG_AGENT_SHARED_SECRET`).
6. **Publish Website Copy, Android APK/Play Links & SEO (`Website & SEO`)**:
   - Edit Hero copy, 500 GB carrier-transparency statement, legal pages, FAQs, Blog articles, and enter your live Google Play Store URL + APK download URL under **Android App & Store Distribution** so the `/android-app` page shows real install links.

---

## Part 4: Build & Rebundle for Google Play Store & Apple App Store

### A. Build the Complete Native Android VPN App (Google Play Store `.aab` + Direct `.apk`)

This is the full Android app in `/android` containing Login, Registration, Forgot Password, 7-Day Trial, Manual MoMo/Orange Money submission, Server Selector, Animated Padlock/Key Indicator, Live Speed/Timer, 500 GB Meter, and **real WireGuard encryption**:

1. **Open `/android` in Android Studio Ladybug+ (JDK 17, Gradle 8.7+, `minSdk = 24`, `targetSdk = 35`)**.
2. **Verify Production API Domain** (already defaults to `https://quickconnectcm.online` in `android/app/build.gradle.kts`, or override via `-PQUICKCONNECT_API_URL`):
   ```bash
   cd android
   # Direct installable APK for testing or hosting on /android-app:
   ./gradlew assembleRelease -PQUICKCONNECT_API_URL=https://quickconnectcm.online

   # Signed Android App Bundle (.aab) for Google Play Store:
   ./gradlew bundleRelease -PQUICKCONNECT_API_URL=https://quickconnectcm.online
   ```
3. **Sign & Upload to Google Play Console**:
   - In Android Studio: **Build → Generate Signed Bundle / APK → Android App Bundle**, generate/select your upload `.jks` keystore, and build `release` (`app-release.aab`).
   - Upload `app-release.aab` to **Google Play Console** (`com.quickconnect.cm`), declare `VpnService` usage in Play Console App Content (encrypted WireGuard VPN client), complete Data Safety matching the disclosures in **Admin Console → Website & SEO**, and submit.
   - Note: Also make your direct signed `.apk` available or link the Google Play Store listing inside **Admin Console → Website & SEO → Android Play Store / APK URL**.

### B. Rebundle the Web App / Portal for Stores with PWABuilder (`https://quickconnectcm.online`)

QuickConnect CM includes a full Web App Manifest (`/manifest.webmanifest`), PNG icons (`192x192`, `512x512`, `maskable`, `180x180`), store screenshots (`screenshot-wide.png`, `screenshot-narrow.png`), Workbox service worker (`/sw.js`), and `/.well-known/assetlinks.json`.

1. Verify `https://quickconnectcm.online` is live and `/api/health` returns `200 OK`.
2. Open **[https://www.pwabuilder.com/](https://www.pwabuilder.com/)**, enter `https://quickconnectcm.online`, and click **Start**.
3. **Google Play Store (PWABuilder Android TWA — if distributing the web portal/console as a TWA)**:
   - Choose **Package for Stores → Android → Generate Package** (`Package ID`: `com.quickconnect.cm`, `Host`: `quickconnectcm.online`).
   - Copy the **SHA-256 certificate fingerprint** from PWABuilder (and/or Google Play App Signing → Setup → App integrity) into your Vercel/Netlify environment variable `ANDROID_SHA256_CERT_FINGERPRINT`, redeploy, and verify `https://quickconnectcm.online/.well-known/assetlinks.json` returns valid JSON so the Chrome URL bar disappears inside the installed TWA app.
4. **Apple App Store (iOS via PWABuilder)**:
   - Choose **Package for Stores → iOS → Generate Package** from PWABuilder using `https://quickconnectcm.online`.
   - Open the exported `.xcodeproj` in **Xcode** on macOS, set your Apple Developer Team & Bundle Identifier (`com.quickconnect.cm`), archive (`Product → Archive`), and upload to **App Store Connect** / **TestFlight**.
   - Users can sign up, activate their 7-day trial, submit MoMo/Orange receipts, view 500 GB consumption, and manage accounts inside the installed iOS app. *(Adding native on-device WireGuard tunneling on iOS later requires adding an Apple `NEPacketTunnelProvider` + `WireGuardKit` extension target in Xcode with the Network Extensions capability enabled in your Apple Developer portal.)*
5. **Microsoft Store / Direct Install (Desktop & Android Chrome)**:
   - Export the `.msix` package from PWABuilder for Windows, or click **Install App** directly in Chrome/Edge/Safari on `https://quickconnectcm.online`.

---

## Part 5: How End Users Use the Installed App in Real Time

1. **Install & Sign Up**: Users install the QuickConnect CM Android app (from Play Store or APK) and/or visit `https://quickconnectcm.online`.
2. **Create Account & Activate 7-Day Free Trial**: Sign up with email + password, then tap **Start 7-Day Trial** inside the app (or Subscriber Portal). Neon records the server-authoritative trial start/expiry and unlocks trial servers immediately.
3. **Connect the VPN**:
   - Select an online WireGuard server (e.g., `Douala Core 01`).
   - Tap the circular **Connect** button and grant Android VPN permission on first connect.
   - The app negotiates a Curve25519 peer IP (`10.8.0.x/32`), applies Cameroon carrier tuning (`MTU 1280`, `Keepalive 25s`), verifies Android `TRANSPORT_VPN` + WireGuard handshake freshness, and turns the **Padlock & Key indicator emerald green** alongside live duration (`HH:MM:SS`), upload/download speeds, and 500 GB service usage meter.
4. **Upgrade or Top Up Data**:
   - Choose a **500 GB Monthly** or other plan (XAF/USD/EUR), transfer via the enabled **MTN MoMo / Orange Money** instructions, and submit the transaction reference + receipt.
   - Once the Super Admin approves the receipt in **Users & Billing → Verification Queue**, the user's app entitlement and 500 GB allowance unlock immediately.

---

## Part 6: Verification Commands

```bash
# Type-check frontend & Vite PWA build
npm run lint
npm run build

# Verify Neon Drizzle schema & migrations
npm run db:check

# Type-check backend & run all API, RBAC, Developer Gateway & Expiration tests
npx tsc -p backend/tsconfig.json --noEmit
npx tsx --test backend/tests/api.test.ts

# Run full-stack Node.js server locally on port 3000
npm run dev
```

---

## Part 7: Developer API Keys, Secrets & Automatic Plan Expiration Alerts

### Developer API Plans & Real Gateway (`/api/v1/dev/*`)
Developers and agencies can purchase dedicated **Developer API** plans (`plan_dev_starter`, `plan_dev_agency`, `plan_dev_enterprise`, or any custom Super Admin `developer_api`/`bundle` plan) and manage credentials inside **Subscriber Portal → Developer API Keys & Secrets**:
- **Client Projects**: Isolate third-party applications (`qc_app_...` client IDs + AES-256-GCM sealed `whsec_...` HTTPS webhook signing secrets).
- **Cryptographic API Keys**: Issues real `qc_sk_live_<64hex>` / `qc_sk_test_<64hex>` secret keys (stored as SHA-256 hashes, verified via `crypto.timingSafeEqual`, shown once on creation/rotation), paired with `qc_pk_...` publishable IDs and `qc_hmac_...` signing secrets.
- **External Gateway Endpoints** (available at `https://quickconnectcm.online/api/v1/dev/*` and `https://quick-connect-cm-bmqv.vercel.app/api/v1/dev/*` using `X-API-Key` or `Authorization: Bearer`):
  - `GET /api/v1/dev/whoami` — inspects entitlement quotas & active scopes.
  - `GET /api/v1/dev/servers` — lists online WireGuard VPS nodes.
  - `POST /api/v1/dev/peers` & `DELETE /api/v1/dev/peers/:id` — provisions/revokes WireGuard peers for external app users and renders `.conf` profiles.
  - `GET /api/v1/dev/usage` — returns metered request usage and project activity.
  - `POST /api/v1/dev/webhooks/test` — sends an SSRF-validated, HMAC-SHA256 signed webhook test event.

### Strict Automatic Plan Expiration & Email Alerts
- **Total Service Stop on Expiry**: When any paid plan or trial reaches `expiresAt`, background/serverless sweeps (`GET /api/v1/cron/expire-plans` hourly on Vercel/Netlify + live request reconciliation) transition `vpn_entitlements` to `expired` (0 devices/connections/quota), revoke all active WireGuard peers in Neon and across VPS nodes, and pause all Developer API keys/projects (`paused_expired` → HTTP `403 SUBSCRIPTION_EXPIRED`) until the subscriber renews or upgrades.
- **Email Alerts**: Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, or `RESEND_API_KEY` under **Config & Diagnostics → Runtime & Domains** (or env vars). Subscribers automatically receive email warnings before expiration (`subscriptionExpiringDaysBefore` days) and immediate notice when their plan expires or is approved.

Additional documentation:
- `/android/README.md` — Android Studio & Gradle build reference
- `/docs/ARCHITECTURE_AND_DEPLOYMENT.md` — Full deployment, Search Console, AdSense & Neon PITR rollback guide
- `/docs/SECURITY_AND_PRIVACY_POLICY.md` — No-logs policy, 500 GB carrier transparency & incident response

