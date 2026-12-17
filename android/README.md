# QuickConnect CM — Native Android WireGuard VPN Client

Kotlin + Jetpack Compose + Material 3 Android VPN client powered by the official WireGuard Android Tunnel library (`com.wireguard.android:tunnel`).

## Complete Features Included
- **Authentication & Account Session**: Sign In, Registration, Forgot Password / Reset Token, persisted securely using Android Hardware Keystore AES-256-GCM + `DataStore` Preferences (`KeystoreCryptoManager`). No SQLite/Room database is used on-device.
- **Cryptographic Key Isolation**: WireGuard Curve25519 private keys are generated on-device inside Android Keystore and never leave the phone. Only the 44-character public key is registered via `POST /api/v1/peer`.
- **Animated Padlock / Key Security Indicator**: Turns green only when Android OS confirms `TRANSPORT_VPN` routing plus a verified WireGuard handshake (`WireGuardManager`).
- **Live Telemetry & 500 GB Meter**: Displays connection duration (`HH:MM:SS`), live download/upload speeds, exit IP, MTN/Orange Cameroon carrier profile (`MTU 1280` / `Keepalive 25s`), expiration date, and real-time gateway-metered allowance (`POST /api/v1/usage/report`).
- **Trials, Plans & Manual Payments**: Activate the server-enforced 7-day Free Trial, browse plans, and submit MTN MoMo / Orange Money payment references directly from the app.

## Build & Rebundle for Google Play Store / Direct APK Install (Android Studio Ladybug+ / JDK 17)
1. Open `/android` in Android Studio or run Gradle CLI with JDK 17 (`build.gradle.kts` defaults `API_BASE_URL` to `https://quickconnectcm.online`).
2. Build direct installable Release APK:
   ```bash
   ./gradlew assembleRelease -PQUICKCONNECT_API_URL=https://quickconnectcm.online
   ```
3. Run Android unit tests:
   ```bash
   ./gradlew testDebugUnitTest
   ```
4. Build signed Release App Bundle (`.aab`) for Google Play Console:
   ```bash
   ./gradlew bundleRelease -PQUICKCONNECT_API_URL=https://quickconnectcm.online
   ```
