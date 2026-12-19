# QC VPN — Complete Production Setup, Real-Time VPN, Store Rebundling & Developer API Guide

**QC VPN** (`https://quickconnectcm.online` and `https://quick-connect-cm-bmqv.vercel.app`) is a production WireGuard VPN and Developer API platform built for **MTN Cameroon (`624/01`)**, **Orange Cameroon (`624/02`)**, and international networks. It combines a serverless **Control Plane** (Express + Drizzle ORM + Neon Cloud PostgreSQL + React/TypeScript website, Subscriber Portal, Developer API Portal & Super Admin Console) with self-hosted **Linux WireGuard VPS nodes** (`/infrastructure`) and a **Native Android WireGuard Client** (`/android`).

---

## Architecture & Store Packaging Truths (Read First)

1. **Control Plane vs. VPN Data Plane**:
   - **Vercel / Netlify (`https://quickconnectcm.online` & `https://quick-connect-cm-bmqv.vercel.app`)** host the public website, SEO sitemap/articles, Subscriber Portal, Developer API Gateway (`/api/v1/dev/*`), Super Admin Console, and `/api/v1/*` REST API backed exclusively by **Neon Cloud PostgreSQL (69 tables)**.
   - **Linux WireGuard VPS Nodes (`/infrastructure`)** run the actual encrypted UDP port `51820` WireGuard tunnels and the `wg-agent.mjs` HTTPS agent. Serverless HTTP hosts (Vercel/Netlify) cannot bind UDP ports or kernel `wg0` interfaces.
2. **Native Android App (`/android`) vs. PWABuilder Store Packages**:
   - **Native Android App (`/android` — `com.quickconnect.cm`)**: Full **Google Play Store `.aab` / direct `.apk`** application containing Sign In, Registration, Forgot Password, 7-Day Free Trial, Manual MoMo/Orange Money payments, 500 GB data meter, server selector, animated padlock/key tunnel indicator, live speed/timer telemetry, and the **real OS-level WireGuard TUN engine (`com.wireguard.android:tunnel`)**.
   - **PWABuilder Store Packages (`https://quickconnectcm.online`)**: Packages the installable PWA (public site, Subscriber Portal, Developer API Keys portal, 7-day trial activation, manual payment submission, receipt upload, 500 GB meter, and Super Admin console) for **Google Play (Android TWA)**, **Apple App Store (iOS Xcode wrapper)**, and **Microsoft Store**. Browser/WebView wrappers cannot open OS `VpnService` or `NEPacketTunnelProvider` interfaces—so **Android users install `/android` (or Play Store `com.quickconnect.cm`) for active OS-level encrypted WireGuard tunneling**, while the iOS PWABuilder wrapper gives users the full portal/account/billing/API experience (native on-device iOS WireGuard tunneling requires adding an Apple `NetworkExtension` + `WireGuardKit` extension target in Xcode).
3. **Data Allowance Honesty**:
   - QC VPN's **500 GB Monthly** allowance is a real, metered server-side subscription quota enforced in Neon PostgreSQL (`vpn_entitlements`). A VPN cannot turn a small carrier bundle (such as 50 MB) into 500 GB of operator data; users still need an active mobile data bundle, Wi-Fi, or an authorized carrier-sponsored connection.

---

## Part 1: Real-Time Backend, Dual Domains & Email/Cron Setup

### Step 1. Provision Neon Cloud PostgreSQL & Environment Variables
Set these environment variables in `.env` (local), Vercel Project Settings, and Netlify Site Configuration:

```env
# Neon Cloud PostgreSQL (69-table Drizzle schema)
DATABASE_URL="postgres://...@...-pooler.../neondb?sslmode=require"
DATABASE_URL_UNPOOLED="postgres://...@.../neondb?sslmode=require"

# Primary & Secondary Serverless Domains (both active simultaneously)
APP_URL="https://quickconnectcm.online"
API_DOMAIN="https://quickconnectcm.online/api"
# Vercel deployment alias also supported automatically:
# APP_URL="https://quick-connect-cm-bmqv.vercel.app"
# API_DOMAIN="https://quick-connect-cm-bmqv.vercel.app/api"
CORS_ALLOWED_ORIGINS="https://quickconnectcm.online,https://www.quickconnectcm.online,https://quick-connect-cm-bmqv.vercel.app"

# Strong 64-char random hex secrets (rotate via Super Admin -> Config & Diagnostics or `openssl rand -hex 32`)
JWT_ACCESS_SECRET="<generate-64-hex-random-secret>"
JWT_REFRESH_SECRET="<generate-64-hex-random-secret>"
PASSWORD_RESET_SECRET="<generate-64-hex-random-secret>"
WG_AGENT_SHARED_SECRET="<generate-64-hex-random-secret>"
CRON_SECRET="<generate-64-hex-random-secret>"

# Android Digital Asset Links (Play Store TWA /.well-known/assetlinks.json)
ANDROID_PACKAGE_NAME="com.quickconnect.cm"
ANDROID_SHA256_CERT_FINGERPRINT="<colon-separated-sha256-from-play-console-or-pwabuilder>"

# Transactional Email Alerts (expiring-soon reminders, expired stop notices, approvals)
# Option A: Resend API
RESEND_API_KEY=""
EMAIL_FROM="QC VPN <no-reply@quickconnectcm.online>"
# Option B: Standard SMTP (e.g. Brevo, Mailgun, Postmark, Zoho, Gmail App Password)
SMTP_HOST=""
SMTP_PORT="587"
SMTP_USER=""
SMTP_PASSWORD=""
SMTP_FROM="QC VPN <no-reply@quickconnectcm.online>"
```

Apply Drizzle migrations and verify the 69-table schema:

```bash
npm install
npm run db:migrate
npm run db:check
```

### Step 2. Deploy Control Plane (Vercel and/or Netlify)

- **Vercel**:
  ```bash
  npm run build
  vercel --prod
  ```
  `vercel.json` routes `/api/*`, `/sitemap.xml`, `/robots.txt`, and `/.well-known/assetlinks.json` to `api/index.ts`, serves the compiled Vite PWA (`dist/`), and schedules the hourly automatic plan expiration cron (`GET /api/v1/cron/expire-plans`).
- **Netlify**:
  ```bash
  npm run build
  netlify deploy --prod
  ```
  `netlify.toml` routes `/api/*`, `/sitemap.xml`, `/robots.txt`, and `/.well-known/assetlinks.json` to `netlify/functions/api.ts`, and `netlify/functions/expire-sweep.ts` runs the scheduled expiration sweep.
- **Verify Live Endpoints** (on both `https://quickconnectcm.online` and `https://quick-connect-cm-bmqv.vercel.app`):
  - `/api/health` → `"status": "ok"`, `"neonConnected": true`
  - `/sitemap.xml` → valid XML with public pages + published blog articles
  - `/robots.txt` → includes `Sitemap:` directive
  - `/.well-known/assetlinks.json` → returns `404` with setup instructions until `ANDROID_SHA256_CERT_FINGERPRINT` is configured, then returns valid Google Digital Asset Links JSON
  - `/api/v1/cron/expire-plans` → returns `401` without auth, or `200` with sweep summary when called with `Authorization: Bearer <CRON_SECRET>` or `X-Cron-Secret: <CRON_SECRET>`

---

## Part 2: Deploy Real Linux WireGuard VPS Node(s) (`/infrastructure`)

Live VPN tunnels only activate once at least one real Linux WireGuard VPS node is deployed and registered in the Super Admin Console.

1. **Provision an Ubuntu 24.04 LTS VPS** (Douala, Yaoundé, Frankfurt, Nairobi, Miami, etc.) with a public IPv4 address and Docker installed.
2. **Copy `/infrastructure` to the VPS and configure firewall/NAT/BBR**:
   ```bash
   sudo bash infrastructure/wireguard/firewall.sh eth0
   ```
   Opens `443/tcp` (HTTPS agent), `51820/udp` (WireGuard tunnel), enables IPv4 forwarding, NAT masquerading, and BBR congestion control.
3. **Generate WireGuard Server Keys**:
   ```bash
   wg genkey | tee /etc/wireguard/privatekey | wg pubkey > /etc/wireguard/publickey
   ```
   Copy `/infrastructure/wireguard/wg0.conf.example` to `/etc/wireguard/wg0.conf` and insert the generated `PrivateKey`.
4. **Configure TLS & Start WireGuard + `wg-agent.mjs`**:
   - Point a DNS A record (e.g., `cm-dla-01.quickconnectcm.online`) to the VPS IPv4.
   - Configure Nginx TLS using `/infrastructure/nginx/quickconnect.conf` to reverse-proxy `/wg/` to the local agent.
   - Export the **exact same `WG_AGENT_SHARED_SECRET`** configured on Vercel/Netlify:
     ```bash
     export WG_AGENT_SHARED_SECRET="<same-secret-as-vercel-netlify>"
     docker compose -f infrastructure/docker-compose.yml up -d
     node infrastructure/wireguard/wg-agent.mjs
     ```
5. **Enable Optional Server-Side Ad/Tracker DNS Blocking (Data Saver Mode)**:
   ```bash
   sudo bash infrastructure/wireguard/adblock-dns.sh
   ```
   Installs `dnsmasq` bound strictly to `wg0` (`10.8.0.1:53`, never exposed on `eth0`) with a weekly-refreshed ad/tracker/telemetry blocklist so connected clients drop avoidable ad payloads before they consume MTN/Orange mobile data. After running it, set **Ad-Block Primary DNS** to `10.8.0.1` in **Super Admin → Config & Diagnostics** (default public fallback is AdGuard DNS `94.140.14.14` / `94.140.15.15`).
   - Users can also toggle **Data Saver Mode** (ad/tracker DNS filtering + lower idle keepalive `60s` or `0` = Off + cellular MTU `1280`) and **Per-App Split Tunneling** (`VpnService.Builder.excludeApplication`) directly inside the Android QC VPN app.
   - *Transparency*: These controls genuinely cut avoidable background, ad, tracker, and idle keepalive traffic, but no VPN can eliminate or bypass mobile carrier data billing completely.

---

## Part 3: Super Admin Live Configuration Checklist

1. **Claim Super Admin**: Open `https://quickconnectcm.online/`, click **Sign In**, and complete the one-time **Super Admin Claim** (`POST /api/v1/auth/bootstrap-admin`).
2. **Register VPS Server (`Server Fleet → Register Server`)**:
   - Name: `Douala Core 01` · Location: `CM · Douala` · Host: `cm-dla-01.quickconnectcm.online` · UDP Port: `51820` · Tier: `free` or `premium` · Subnet: `10.8.0.0/24` · Server Public Key: contents of `/etc/wireguard/publickey` · Management URL: `https://cm-dla-01.quickconnectcm.online`.
   - Click **Probe Endpoint**, verify reachability, set status to **Online**, and use **Sync Live WG Telemetry** to pull real kernel handshakes and byte counters into Neon.
3. **Configure Real Manual Payment Methods (`Users & Billing → Payment Methods & FX`)**:
   - Edit **MTN Mobile Money (Cameroon)**, **Orange Money (Cameroon)**, and **International Manual Transfer**.
   - Enter your real account holder name, registered phone/account number, and payment instructions, confirm **XAF / USD / EUR** exchange rates, and toggle **Enabled** ON. *(No payment numbers are hardcoded in the codebase.)*
4. **Review Plans & Data Policies (`Users & Billing → Plans & Tiers` & `500 GB & Data Usage`)**:
   - Review the **500 GB Monthly** plan (`plan_500gb_monthly`), extra data add-ons (`+25 GB`, `+100 GB`, `+250 GB`), 7-day free trial policy, daily/weekly quotas, hard-cap/throttle settings, and the **3 live Developer API plans** (`plan_dev_starter`, `plan_dev_agency`, `plan_dev_enterprise`).
5. **Runtime Secrets, Dual Domains, Asset Links & Email Test (`Config & Diagnostics → Runtime & Domains`)**:
   - Configure/verify `APP_URL`, `API_DOMAIN`, `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `ANDROID_PACKAGE_NAME`, and `ANDROID_SHA256_CERT_FINGERPRINT`.
   - Rotate strong 64-character secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `PASSWORD_RESET_SECRET`, `WG_AGENT_SHARED_SECRET`).
   - Enter your **SMTP** or **Resend** credentials and click **Send Test Email** (`POST /api/v1/admin/runtime-config/test-email`) to confirm expiring-soon and expiration notices arrive reliably.
6. **Cameroon Carrier & WireGuard Defaults (`Config & Diagnostics`)**:
   - Keep Default MTU `1280`, Persistent Keepalive `25s`, DNS `1.1.1.1` / `9.9.9.9`, Auto-Failover ON, UDP Connectivity Check ON, Network Change Detection ON, and Max Reconnect Attempts `5`.
7. **Website, Store Links & SEO (`Website & SEO`)**:
   - Publish Hero copy, 500 GB transparency notice, FAQs, legal policies, Blog articles, and add your live Google Play Store URL + direct signed APK download URL.

---

## Part 4: Rebundle & Publish to Google Play Store and Apple App Store

### A. Google Play Store — Native Android WireGuard App (`.aab` + Direct `.apk`)
Use this option so Android users get **identical account/billing features PLUS real OS-level encrypted WireGuard VPN tunneling** (`VpnService` + `com.wireguard.android:tunnel`):

1. **Prerequisites**: Android Studio Ladybug+ (JDK 17, Gradle 8.7+, `minSdk = 24`, `targetSdk = 35`).
2. **Build Release APK & Play Store App Bundle**:
   ```bash
   cd android
   # Direct installable APK (share on /android-app):
   ./gradlew assembleRelease -PQUICKCONNECT_API_URL=https://quickconnectcm.online

   # Signed Android App Bundle (.aab) for Google Play Store:
   ./gradlew bundleRelease -PQUICKCONNECT_API_URL=https://quickconnectcm.online
   ```
   *(To point at the Vercel alias instead, pass `-PQUICKCONNECT_API_URL=https://quick-connect-cm-bmqv.vercel.app`.)*
3. **Sign in Android Studio**:
   - **Build → Generate Signed Bundle / APK → Android App Bundle**, choose/create your upload `.jks` keystore, and generate `app-release.aab`.
4. **Publish on Google Play Console**:
   - Create app `com.quickconnect.cm`, upload `app-release.aab`, declare `VpnService` usage in **App Content** (encrypted WireGuard VPN client), complete **Data Safety** matching `/privacy`, and submit for review.
   - Paste the Play Store listing URL and signed `.apk` URL into **Super Admin → Website & SEO → Android App & Store Distribution**.

### B. Google Play Store — PWABuilder Android TWA (Web Portal Wrapper)
QC VPN's PWA manifest (`/manifest.webmanifest`), PNG icons (`192x192`, `512x512`, `maskable`, `180x180`), store screenshots (`screenshot-wide.png`, `screenshot-narrow.png`), and Workbox service worker (`/sw.js`, excluding `/api`, `/.well-known`, `/sitemap.xml`, and `/robots.txt`) are already PWABuilder-ready.

1. Confirm `https://quickconnectcm.online/api/health` returns `200 OK`.
2. Open **[https://www.pwabuilder.com/](https://www.pwabuilder.com/)**, enter `https://quickconnectcm.online`, and click **Start**.
3. Select **Package for Stores → Android → Generate Package**:
   - **Package ID**: `com.quickconnect.cm`
   - **Host**: `quickconnectcm.online`
   - **Display mode**: `standalone`
4. Copy the **SHA-256 certificate fingerprint** from PWABuilder (and after upload, also from **Play Console → Setup → App integrity → App signing key certificate**; comma-separate multiple fingerprints if needed).
5. Save it in **Super Admin → Config & Diagnostics → Runtime & Domains → `ANDROID_SHA256_CERT_FINGERPRINT`** (or in Vercel/Netlify env vars and redeploy).
6. Verify `https://quickconnectcm.online/.well-known/assetlinks.json` returns HTTP `200` with your `package_name` and `sha256_cert_fingerprints` so the Chrome address bar disappears inside the installed Play Store TWA app.

### C. Apple App Store — PWABuilder iOS Package (Xcode)
1. Open **[https://www.pwabuilder.com/](https://www.pwabuilder.com/)**, enter `https://quickconnectcm.online`, and click **Start**.
2. Select **Package for Stores → iOS → Generate Package** (Bundle ID: `com.quickconnect.cm`).
3. Open the downloaded `.xcodeproj` in **Xcode** on macOS:
   - Select your **Apple Developer Team** under **Signing & Capabilities**.
   - Confirm icons, splash screens, and display name (`QC VPN`).
   - Run on a test iPhone or choose **Product → Archive → Distribute App → App Store Connect / TestFlight**.
4. **Important iOS Tunneling Note**: The PWABuilder iOS wrapper delivers the full website, Subscriber Portal, 7-day trial, MoMo/Orange receipt submission, 500 GB meter, and Developer API Keys portal. To add native on-device WireGuard tunneling on iOS, add a separate `NetworkExtension` (`NEPacketTunnelProvider`) target using `WireGuardKit` in Xcode with the Network Extensions entitlement enabled on your Apple Developer account.

### D. Direct Install (Desktop, Android Chrome & Safari)
Users can also install QC VPN without an app store:
- **Chrome / Edge (Desktop & Android)**: Open `https://quickconnectcm.online` → click **Install QC VPN** in the address bar/menu.
- **iOS Safari**: Open `https://quickconnectcm.online` → **Share → Add to Home Screen**.
- **Microsoft Store**: Export the `.msix` package from PWABuilder.

---

## Part 5: How End Users Use the Installed App in Real Time

Everything in the installed app talks to the exact same live Neon PostgreSQL database and Express API as the web platform:

1. **Sign Up & Sign In**: Create an account with email + password (hashed with Argon2id) or sign in with an existing account.
2. **Start 7-Day Free Trial**: Tap **Start 7-Day Trial**; Neon records server-authoritative start/expiry timestamps and unlocks eligible servers immediately.
3. **Connect the VPN (Native Android `/android`)**:
   - Choose an online WireGuard server (e.g., `Douala Core 01`).
   - Tap the circular **Connect** button and approve the Android VPN prompt on first connect.
   - The app negotiates a Curve25519 peer IP (`10.8.0.x/32`), applies Cameroon defaults (`MTU 1280`, `Keepalive 25s`), verifies `TRANSPORT_VPN` + handshake freshness, and shows an **emerald padlock & key indicator**, live timer (`HH:MM:SS`), upload/download speeds, and 500 GB usage meter.
4. **Subscribe, Renew or Top Up Data**:
   - Select any VPN or Developer API plan in **XAF / USD / EUR**, transfer using the enabled **MTN MoMo / Orange Money / International** instructions, and upload the transaction reference + receipt.
   - Once approved in **Super Admin → Users & Billing → Verification Queue**, the user's app entitlement, 500 GB allowance, and/or Developer API capacity unlock immediately.
5. **Receive Real-Time Alerts**: Users see live expiry countdowns inside the app and receive email alerts before expiration and immediately if their plan expires.

---

## Part 6: Verification Commands

```bash
# Type-check frontend & build Vite PWA bundle
npm run lint
npm run build

# Verify Neon Drizzle schema & migrations (69 tables)
npm run db:check

# Type-check backend & run all unit, RBAC, CORS, Developer API & Expiration tests
npx tsc -p backend/tsconfig.json --noEmit
npx tsx --test backend/tests/api.test.ts

# Run full-stack Node.js server locally on port 3000
npm run dev
```

---

## Part 7: Developer API Keys, Secrets & Automatic Plan Expiration

### 1. Live Purchasable Developer API Plans (Seeded in Neon)

Developers and agencies can purchase real API access directly through the platform (manual MoMo/Orange/International payment + Super Admin approval) and manage everything in **Subscriber Portal → Developer API Keys & Secrets**:

| Plan ID | Name | Category | Price (XAF) | Duration | Projects | API Keys | Monthly Requests | Rate Limit | VPN Quota |
|---|---|---|---:|---:|---:|---:|---:|---:|---|
| `plan_dev_starter` | **Developer API Starter** | `developer_api` | 10,000 XAF | 30 days | 2 | 4 | 100,000 | 60 req/min | 100 GB |
| `plan_dev_agency` | **Developer API Agency** | `developer_api` | 35,000 XAF | 30 days | 10 | 25 | 1,000,000 | 300 req/min | 500 GB |
| `plan_dev_enterprise` | **Enterprise VPN + API Bundle** | `bundle` | 95,000 XAF | 90 days | 50 | 100 | 10,000,000 | 1,200 req/min | Unlimited |

*(Super Admin can edit prices, quotas, scopes, or add custom `developer_api` / `bundle` plans anytime inside **Users & Billing → Plans & Tiers**.)*

### 2. Real Cryptographic Credentials & Security Model

When a developer has an active Developer API plan, they can create isolated **Client Projects** and issue real **Live / Sandbox API Keys**:

- **Client ID**: `qc_app_<24hex>` — identifies the external app/project.
- **Publishable Key ID**: `qc_pk_live_<24hex>` / `qc_pk_test_<24hex>` — safe identifier for logs/dashboards.
- **Secret API Key**: `qc_sk_live_<64hex>` / `qc_sk_test_<64hex>` — **shown once** on creation or rotation. Stored in Neon strictly as a SHA-256 hash and verified with `crypto.timingSafeEqual`.
- **HMAC Signing Secret**: `qc_hmac_<48hex>` — sealed at rest with AES-256-GCM.
- **Webhook Signing Secret**: `whsec_<48hex>` — sealed at rest with AES-256-GCM; used to sign outbound HTTPS webhooks (SSRF-guarded against localhost/private/metadata IPs).
- **Available Scopes**: `vpn:servers:read`, `vpn:peers:write`, `vpn:usage:read`, `diagnostics:read`, `projects:webhooks`.
- **CORS Support**: Allowed headers on both domains include `Authorization`, `Content-Type`, `X-API-Key`, `X-Cron-Secret`, and `Idempotency-Key`.

### 3. External Developer API Gateway Reference (`/api/v1/dev/*`)

Base URLs (both live):
- `https://quickconnectcm.online/api/v1/dev`
- `https://quick-connect-cm-bmqv.vercel.app/api/v1/dev`

Authenticate every request with **either** header:
- `X-API-Key: qc_sk_live_...` *(or `qc_sk_test_...`)*
- `Authorization: Bearer qc_sk_live_...`

| Method & Endpoint | Required Scope | Description |
|---|---|---|
| `GET /dev/whoami` | *(any valid key)* | Returns project info, active subscription status, expiry timestamp, scopes, and remaining monthly/per-minute quotas. |
| `GET /dev/servers` | `vpn:servers:read` | Lists online WireGuard VPS nodes (`endpointHost`, `udpPort`, `publicKey`, `mtu`, `persistentKeepalive`) and enabled Cameroon carriers. |
| `POST /dev/peers` | `vpn:peers:write` | Allocates an IPv4 tunnel address in Neon, syncs the client Curve25519 `clientPublicKey` to the live VPS agent, fires a `peer.provisioned` webhook, and returns the ready `.conf` profile (never includes private keys). |
| `DELETE /dev/peers/:peerId` | `vpn:peers:write` | Revokes a project-owned WireGuard peer in Neon and removes it from the live VPS node. |
| `GET /dev/usage` | `vpn:usage:read` | Returns remaining request quota, active provisioned peer count, linked VPN gateway entitlement, and the last 25 API request logs. |
| `POST /dev/webhooks/test` | `projects:webhooks` | Dispatches a signed `webhook.test` HTTPS POST event to the project's configured `webhookUrl`. |

#### Subscriber Portal & Admin Endpoints
- **Subscriber Portal (JWT Auth)**: `GET /api/v1/developer/workspace`, `POST /api/v1/developer/projects`, `PATCH /api/v1/developer/projects/:id`, `POST /api/v1/developer/projects/:id/rotate-webhook-secret`, `POST /api/v1/developer/keys`, `POST /api/v1/developer/keys/:id/rotate`, `DELETE /api/v1/developer/keys/:id`.
- **Super Admin (RBAC)**: `GET /api/v1/admin/developer/overview`, `POST /api/v1/admin/developer/keys/:id/revoke`, `POST /api/v1/admin/runtime-config/test-email`.

#### Quick Start Examples

**cURL — Verify key & inspect quota**
```bash
curl -sS https://quickconnectcm.online/api/v1/dev/whoami \
  -H "X-API-Key: $QUICKCONNECT_API_KEY"
```

**cURL — Provision a WireGuard peer for an external client app user**
```bash
curl -sS -X POST https://quickconnectcm.online/api/v1/dev/peers \
  -H "Authorization: Bearer $QUICKCONNECT_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "serverId": "srv_douala_01",
    "externalUserId": "client_user_42",
    "clientPublicKey": "<32-byte-curve25519-base64-pubkey>"
  }'
```

**Node.js / TypeScript — Verify `X-QuickConnect-Signature` Webhook Header**
QC VPN sends headers:
- `X-QuickConnect-Event`: e.g. `webhook.test` or `peer.provisioned`
- `X-QuickConnect-Signature`: `t=<unix_seconds>,v1=<hmac_sha256_hex>`

```ts
import crypto from 'node:crypto';

export function verifyQuickConnectWebhook(
  rawBody: string,
  signatureHeader: string,
  webhookSecret: string,
  toleranceSec = 300,
): boolean {
  const parts = Object.fromEntries(
    signatureHeader.split(',').map((kv) => kv.split('=') as [string, string]),
  );
  const ts = Number(parts.t);
  const provided = parts.v1;
  if (!Number.isFinite(ts) || !provided) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - ts) > toleranceSec) return false;

  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(`${ts}.${rawBody}`)
    .digest('hex');

  const a = Buffer.from(provided, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
```

### 4. Automatic Plan Expiration & Email Alerts

- **Pre-Expiration Reminders**: Hourly serverless sweeps (`GET/POST /api/v1/cron/expire-plans` on Vercel & Netlify + a 5-minute interval on long-running Node servers) send email warnings `subscriptionExpiringDaysBefore` days before expiry using your configured **Resend** or **SMTP** transport.
- **Total Stop on Expiry**: Once `expiresAt` passes, the sweep (and live request reconciliation inside `/api/v1/dev/*`) immediately:
  1. Transitions `vpn_entitlements` to `expired` (0 devices, 0 connections, 0 quota).
  2. Revokes all active WireGuard peers in Neon and across VPS agents.
  3. Pauses all Developer API projects and keys (`paused_expired` → HTTP `403 SUBSCRIPTION_EXPIRED`).
  4. Sends an expiration email notice instructing the subscriber to renew or upgrade.
- **Instant Restore on Renewal**: When a renewal or upgrade is approved by the Super Admin, previously paused (non-revoked) projects and API keys automatically return to `active` with refreshed quotas.

---

Additional documentation:
- `/android/README.md` — Android Studio & Gradle build reference
- `/docs/ARCHITECTURE_AND_DEPLOYMENT.md` — Detailed deployment, Search Console, AdSense & Neon PITR rollback guide
- `/docs/SECURITY_AND_PRIVACY_POLICY.md` — No-logs policy, 500 GB carrier transparency & incident response
