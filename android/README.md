# QuickConnect CM — Android VPN Client

Kotlin + Jetpack Compose + Material 3 Android VPN client powered by the official WireGuard Android Tunnel library (`com.wireguard.android:tunnel`).

## Architecture Rules
- **Backend Control Plane**: All user accounts, server listings, WireGuard peer IP allocations, 14-day trials, subscriptions, and diagnostics communicate exclusively with the Express REST API (`/api/v1/*`) backed by **Neon Cloud PostgreSQL**.
- **On-Device Storage**: Uses `DataStore` Preferences + Android Hardware/TEE `KeyStore` AES-256-GCM sealing (`KeystoreCryptoManager`) only. No Room/SQLite database is used on-device.
- **Cryptographic Boundaries**: WireGuard Curve25519 private keys are generated on-device and never leave Android Keystore. Only the 44-character public key is registered via `POST /api/v1/peer`.

## Build & Run (Android Studio Ladybug+ / JDK 17)
1. Open `/android` in Android Studio or use Gradle CLI with JDK 17.
2. Build debug APK pointing to your Control-Plane API URL:
   ```bash
   ./gradlew assembleDebug -PQUICKCONNECT_API_URL=https://api.yourdomain.com
   ```
3. Run unit tests:
   ```bash
   ./gradlew testDebugUnitTest
   ```
4. Build signed release App Bundle for Google Play:
   ```bash
   ./gradlew bundleRelease -PQUICKCONNECT_API_URL=https://api.yourdomain.com
   ```
