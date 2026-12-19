package com.quickconnect.cm

import android.Manifest
import android.app.Application
import android.content.Intent
import android.content.pm.PackageManager
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.jakewharton.retrofit2.converter.kotlinx.serialization.asConverterFactory
import com.quickconnect.cm.core.network.*
import com.quickconnect.cm.core.security.KeystoreCryptoManager
import com.quickconnect.cm.features.home.HomeScreen
import com.quickconnect.cm.features.servers.SelectServerScreen
import com.quickconnect.cm.services.*
import com.quickconnect.cm.ui.theme.CharcoalSurface
import com.quickconnect.cm.ui.theme.ObsidianBackground
import com.quickconnect.cm.ui.theme.QuickConnectOrange
import com.quickconnect.cm.ui.theme.QuickConnectTheme
import com.quickconnect.cm.vpn.NetworkMonitor
import com.quickconnect.cm.vpn.TunnelController
import com.quickconnect.cm.vpn.VpnConnectionState
import com.quickconnect.cm.vpn.WireGuardManager
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.AndroidEntryPoint
import dagger.hilt.android.HiltAndroidApp
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import java.time.Instant
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

@HiltAndroidApp
class QuickConnectApp : Application()

@Module
@InstallIn(SingletonComponent::class)
object NetworkModule {
    @Provides
    @Singleton
    fun provideOkHttpClient(): OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()

    @Provides
    @Singleton
    fun provideApiService(client: OkHttpClient): QuickConnectApiService {
        val json = Json { ignoreUnknownKeys = true }
        return Retrofit.Builder()
            .baseUrl(BuildConfig.API_BASE_URL)
            .client(client)
            .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
            .build()
            .create(QuickConnectApiService::class.java)
    }
}

@AndroidEntryPoint
class MainActivity : ComponentActivity() {

    @Inject lateinit var apiService: QuickConnectApiService
    @Inject lateinit var cryptoManager: KeystoreCryptoManager
    @Inject lateinit var wireGuardManager: WireGuardManager
    @Inject lateinit var tunnelController: TunnelController
    @Inject lateinit var networkMonitor: NetworkMonitor
    @Inject lateinit var speedTestManager: SpeedTestManager
    @Inject lateinit var diagnosticsManager: DiagnosticsManager
    @Inject lateinit var subscriptionManager: SubscriptionManager
    @Inject lateinit var trialManager: TrialManager
    @Inject lateinit var notificationManager: NotificationManager
    @Inject lateinit var lowDataMonitor: LowDataMonitor

    private var pendingVpnAction: (() -> Unit)? = null
    private var onVpnConsentDenied: (() -> Unit)? = null
    private val deepLinkServerIdState = mutableStateOf<String?>(null)

    private val vpnConsentLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val action = pendingVpnAction
            val denied = onVpnConsentDenied
            pendingVpnAction = null
            onVpnConsentDenied = null
            if (result.resultCode == RESULT_OK) {
                action?.invoke()
            } else {
                denied?.invoke()
            }
        }

    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    private fun extractDeepLinkServerId(intent: Intent?): String? {
        val uri = intent?.data ?: return null
        val scheme = uri.scheme?.lowercase() ?: return null
        return if (scheme == "web+qcvpn" || scheme == "https") {
            uri.getQueryParameter("serverId")?.takeIf { it.isNotBlank() && it != "auto" }
        } else {
            null
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        extractDeepLinkServerId(intent)?.let { deepLinkServerIdState.value = it }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        notificationManager.ensureChannels()
        extractDeepLinkServerId(intent)?.let { deepLinkServerIdState.value = it }

        setContent {
            QuickConnectTheme {
                Surface(modifier = Modifier.fillMaxSize(), color = ObsidianBackground) {
                    val navController = rememberNavController()
                    val telemetry by wireGuardManager.telemetry.collectAsState()
                    val networkProfile by networkMonitor.networkProfile.collectAsState()
                    val cachedUsage by tunnelController.usageSummary.collectAsState()
                    val scope = rememberCoroutineScope()

                    var selectedServer by remember { mutableStateOf<ServerItemDto?>(null) }
                    val servers = remember { mutableStateListOf<ServerItemDto>() }
                    val carriers = remember { mutableStateListOf<CarrierSettingDto>() }
                    var selectedCarrier by remember { mutableStateOf<CarrierSettingDto?>(null) }
                    var observedIp by remember { mutableStateOf<String?>(null) }
                    var primaryDns by remember { mutableStateOf("1.1.1.1") }
                    var secondaryDns by remember { mutableStateOf("9.9.9.9") }
                    var adblockDnsPrimary by remember { mutableStateOf("94.140.14.14") }
                    val prefs = remember {
                        this@MainActivity.getSharedPreferences("qc_vpn_prefs", MODE_PRIVATE)
                    }
                    var dataSaverEnabled by remember {
                        mutableStateOf(prefs.getBoolean("data_saver_enabled", true))
                    }
                    var blockAdsTrackers by remember {
                        mutableStateOf(prefs.getBoolean("block_ads_trackers", true))
                    }
                    var saverKeepaliveSeconds by remember { mutableStateOf(60) }
                    var saverMtu by remember { mutableStateOf(1280) }
                    var ultraLowKeepalive by remember {
                        mutableStateOf(prefs.getBoolean("ultra_low_keepalive", false))
                    }
                    var selectedBundleMb by remember {
                        mutableStateOf(prefs.getLong("bundle_guard_mb", 500L))
                    }
                    val dataBudget by lowDataMonitor.budget.collectAsState()
                    LaunchedEffect(selectedBundleMb) {
                        lowDataMonitor.setBudgetMegabytes(selectedBundleMb)
                    }
                    LaunchedEffect(telemetry.bytesRx, telemetry.bytesTx) {
                        lowDataMonitor.updateTunnelBytes(telemetry.bytesRx, telemetry.bytesTx)
                    }
                    val excludedPackages = remember {
                        mutableStateListOf<String>().apply {
                            addAll(prefs.getStringSet("split_excluded_pkgs", emptySet()) ?: emptySet())
                        }
                    }
                    val installedApps = remember {
                        runCatching {
                            val pm = this@MainActivity.packageManager
                            val launchIntent = Intent(Intent.ACTION_MAIN, null).apply {
                                addCategory(Intent.CATEGORY_LAUNCHER)
                            }
                            pm.queryIntentActivities(launchIntent, 0)
                                .mapNotNull { info ->
                                    val pkg = info.activityInfo?.packageName ?: return@mapNotNull null
                                    if (pkg == this@MainActivity.packageName) return@mapNotNull null
                                    val label = info.loadLabel(pm).toString()
                                    pkg to label
                                }
                                .distinctBy { it.first }
                                .sortedBy { it.second.lowercase() }
                        }.getOrDefault(emptyList())
                    }
                    var deviceFingerprint by remember { mutableStateOf<String?>(null) }
                    val latencies = remember { mutableStateMapOf<String, Int>() }
                    var trialStatus by remember { mutableStateOf<TrialStatusDto?>(null) }
                    var billingMe by remember { mutableStateOf<BillingMeResponse?>(null) }
                    var catalog by remember { mutableStateOf<BillingCatalogResponse?>(null) }
                    var accessToken by remember { mutableStateOf<String?>(null) }
                    var signedInEmail by remember { mutableStateOf<String?>(null) }
                    var statusBanner by remember { mutableStateOf<String?>(null) }

                    var showAuthDialog by remember { mutableStateOf(false) }
                    var showPlansDialog by remember { mutableStateOf(false) }

                    suspend fun loadLiveAppConfig() {
                        runCatching { apiService.getAppConfig() }.onSuccess { cfg ->
                            carriers.clear()
                            carriers.addAll(cfg.carriers.filter { it.enabled })
                            if (selectedCarrier == null) {
                                selectedCarrier = carriers.firstOrNull()
                            }
                            cfg.dnsSettings?.let { dns ->
                                primaryDns = dns.primaryDns
                                secondaryDns = dns.secondaryDns
                                adblockDnsPrimary = dns.adblockDnsPrimary
                                if (!prefs.contains("block_ads_trackers")) {
                                    blockAdsTrackers = dns.blockAdsTrackersEnabled
                                }
                            }
                            cfg.vpnSettings?.let { vpn ->
                                saverKeepaliveSeconds = vpn.saverKeepaliveSeconds.coerceIn(0, 300)
                                saverMtu = vpn.saverMtu.coerceIn(1180, 1420)
                                if (!prefs.contains("data_saver_enabled")) {
                                    dataSaverEnabled = vpn.dataSaverDefaultEnabled
                                }
                            }
                        }
                        runCatching { apiService.checkPublicIp() }.onSuccess { ip ->
                            observedIp = ip.observedIp
                        }
                    }

                    suspend fun refreshUserWorkspace(token: String) {
                        val bearer = "Bearer $token"
                        val fp = runCatching { cryptoManager.getOrCreateDeviceFingerprint() }.getOrNull()
                        if (!fp.isNullOrBlank()) {
                            runCatching {
                                apiService.registerDevice(
                                    bearer = bearer,
                                    request = DeviceRegisterRequest(
                                        deviceFingerprint = fp,
                                        deviceModel = "${Build.MANUFACTURER} ${Build.MODEL}".take(80),
                                        androidSdk = Build.VERSION.SDK_INT.coerceIn(24, 40),
                                        appVersion = BuildConfig.VERSION_NAME
                                    )
                                )
                            }
                        }
                        runCatching { apiService.getServers(bearer) }.onSuccess { resp ->
                            servers.clear()
                            servers.addAll(resp.servers)
                            val deepId = deepLinkServerIdState.value
                            if (!deepId.isNullOrBlank()) {
                                val matched = resp.servers.firstOrNull { it.id == deepId }
                                if (matched != null) {
                                    selectedServer = matched
                                    deepLinkServerIdState.value = null
                                }
                            }
                            if (selectedServer == null || resp.servers.none { it.id == selectedServer?.id && it.status == "online" }) {
                                selectedServer = resp.servers.firstOrNull { it.status == "online" } ?: resp.servers.firstOrNull()
                            }
                        }
                        runCatching { apiService.getServersHealth() }.onSuccess { h ->
                            h.healthChecks.forEach { check -> latencies[check.serverId] = check.latencyMs }
                        }
                        runCatching { apiService.getBillingMe(bearer) }.onSuccess { me ->
                            billingMe = me
                            trialStatus = me.trial
                            tunnelController.updateCachedUsageSummary(me.usageSummary)
                        }
                        runCatching { apiService.getBillingCatalog() }.onSuccess { cat ->
                            catalog = cat
                        }
                        tunnelController.refreshRemoteVpnPolicies()
                    }

                    val pendingDeepLinkId by deepLinkServerIdState
                    LaunchedEffect(pendingDeepLinkId, servers.size) {
                        val id = pendingDeepLinkId ?: return@LaunchedEffect
                        val matched = servers.firstOrNull { it.id == id }
                        if (matched != null) {
                            selectedServer = matched
                            deepLinkServerIdState.value = null
                            statusBanner = "Selected ${matched.name} from link. Tap START to connect."
                        }
                    }

                    LaunchedEffect(Unit) {
                        networkMonitor.start()
                        deviceFingerprint = cryptoManager.getOrCreateDeviceFingerprint()
                        tunnelController.refreshRemoteVpnPolicies()
                        loadLiveAppConfig()
                        val storedAccess = cryptoManager.getAccessToken()
                        val storedRefresh = cryptoManager.getRefreshToken()
                        val email = cryptoManager.getSavedEmail()
                        if (!storedAccess.isNullOrBlank()) {
                            accessToken = storedAccess
                            signedInEmail = email
                            refreshUserWorkspace(storedAccess)
                        } else if (!storedRefresh.isNullOrBlank()) {
                            runCatching { apiService.refreshToken(RefreshRequest(storedRefresh)) }.onSuccess { auth ->
                                cryptoManager.saveAuthSession(auth.accessToken, auth.refreshToken, auth.email ?: email)
                                accessToken = auth.accessToken
                                signedInEmail = auth.email ?: email
                                refreshUserWorkspace(auth.accessToken)
                            }
                        } else {
                            runCatching { apiService.getBillingCatalog() }.onSuccess { catalog = it }
                        }
                    }

                    NavHost(navController = navController, startDestination = "home") {
                        composable("home") {
                            HomeScreen(
                                telemetry = telemetry,
                                networkProfile = networkProfile,
                                selectedServer = selectedServer,
                                carriers = carriers,
                                selectedCarrier = selectedCarrier,
                                observedIp = observedIp,
                                primaryDns = primaryDns,
                                secondaryDns = secondaryDns,
                                adblockDnsPrimary = adblockDnsPrimary,
                                dataSaverEnabled = dataSaverEnabled,
                                blockAdsTrackers = blockAdsTrackers,
                                saverKeepaliveSeconds = if (ultraLowKeepalive && dataSaverEnabled) 0 else saverKeepaliveSeconds,
                                saverMtu = if (ultraLowKeepalive && dataSaverEnabled) 1280 else saverMtu,
                                dataBudget = dataBudget,
                                selectedBundleMb = selectedBundleMb,
                                installedApps = installedApps,
                                excludedPackages = excludedPackages.toSet(),
                                deviceFingerprint = deviceFingerprint,
                                trialStatus = trialStatus,
                                billingMe = billingMe,
                                usageSummary = cachedUsage ?: billingMe?.usageSummary,
                                signedInEmail = signedInEmail,
                                statusBanner = statusBanner,
                                onSelectCarrier = { c -> selectedCarrier = c },
                                onSelectBundleMb = { mb ->
                                    selectedBundleMb = mb
                                    prefs.edit().putLong("bundle_guard_mb", mb).apply()
                                    lowDataMonitor.setBudgetMegabytes(mb)
                                },
                                onApply500MbPreset = {
                                    dataSaverEnabled = true
                                    blockAdsTrackers = true
                                    ultraLowKeepalive = true
                                    selectedBundleMb = 500L
                                    prefs.edit()
                                        .putBoolean("data_saver_enabled", true)
                                        .putBoolean("block_ads_trackers", true)
                                        .putBoolean("ultra_low_keepalive", true)
                                        .putLong("bundle_guard_mb", 500L)
                                        .apply()
                                    lowDataMonitor.setBudgetMegabytes(500L)
                                    statusBanner = "500 MB Saver Preset active: Ad-block DNS ON, Keepalive Off, MTU 1280. Reconnect to apply."
                                },
                                onToggleDataSaver = { enabled ->
                                    dataSaverEnabled = enabled
                                    if (!enabled) {
                                        ultraLowKeepalive = false
                                        prefs.edit().putBoolean("ultra_low_keepalive", false).apply()
                                    }
                                    prefs.edit().putBoolean("data_saver_enabled", enabled).apply()
                                    val effectiveKa = if (ultraLowKeepalive && enabled) 0 else saverKeepaliveSeconds
                                    val effectiveMtu = if (ultraLowKeepalive && enabled) 1280 else saverMtu
                                    statusBanner = if (enabled) {
                                        "Data Saver ON (Ad-block DNS + MTU $effectiveMtu + Keepalive ${if (effectiveKa == 0) "Off" else "${effectiveKa}s"}). Reconnect to apply."
                                    } else {
                                        "Data Saver OFF. Reconnect to apply standard profile."
                                    }
                                },
                                onToggleBlockAds = { enabled ->
                                    blockAdsTrackers = enabled
                                    prefs.edit().putBoolean("block_ads_trackers", enabled).apply()
                                    statusBanner = if (enabled) {
                                        "Ad & Tracker DNS blocking enabled ($adblockDnsPrimary). Reconnect to apply."
                                    } else {
                                        "Standard DNS selected ($primaryDns). Reconnect to apply."
                                    }
                                },
                                onToggleExcludedPackage = { pkg ->
                                    if (excludedPackages.contains(pkg)) {
                                        excludedPackages.remove(pkg)
                                    } else {
                                        excludedPackages.add(pkg)
                                    }
                                    prefs.edit().putStringSet("split_excluded_pkgs", excludedPackages.toSet()).apply()
                                },
                                onToggleConnect = {
                                    if (accessToken.isNullOrBlank()) {
                                        showAuthDialog = true
                                        return@HomeScreen
                                    }
                                    val isActiveOrPending = telemetry.state == VpnConnectionState.CONNECTED ||
                                        telemetry.state == VpnConnectionState.CONNECTING ||
                                        telemetry.state == VpnConnectionState.RECONNECTING
                                    if (isActiveOrPending) {
                                        scope.launch {
                                            tunnelController.disconnectAndRevoke(accessToken)
                                            statusBanner = null
                                        }
                                        return@HomeScreen
                                    }
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                                        ContextCompat.checkSelfPermission(
                                            this@MainActivity,
                                            Manifest.permission.POST_NOTIFICATIONS
                                        ) != PackageManager.PERMISSION_GRANTED
                                    ) {
                                        notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                                    }
                                    val startRealTunnel: () -> Unit = {
                                        scope.launch {
                                            val srv = selectedServer ?: servers.firstOrNull { it.status == "online" }
                                            if (srv == null) {
                                                statusBanner = "No online WireGuard server registered in Server Fleet yet."
                                            } else {
                                                statusBanner = null
                                                runCatching {
                                                    tunnelController.connectToServer(
                                                        bearerToken = accessToken!!,
                                                        server = srv,
                                                        fallbackServers = servers.toList(),
                                                        dataSaverEnabled = dataSaverEnabled,
                                                        blockAdsTrackers = blockAdsTrackers,
                                                        excludedPackages = excludedPackages.toSet(),
                                                        keepaliveOverrideSeconds = if (dataSaverEnabled && ultraLowKeepalive) 0 else null,
                                                        mtuOverride = if (dataSaverEnabled && ultraLowKeepalive) 1280 else null
                                                    )
                                                }.onFailure { err ->
                                                    statusBanner = err.message ?: "Unable to connect VPN"
                                                }
                                            }
                                        }
                                    }
                                    val consentIntent = VpnService.prepare(this@MainActivity)
                                    if (consentIntent != null) {
                                        pendingVpnAction = startRealTunnel
                                        onVpnConsentDenied = {
                                            statusBanner = "VPN permission is required to start the encrypted WireGuard tunnel."
                                        }
                                        vpnConsentLauncher.launch(consentIntent)
                                    } else {
                                        startRealTunnel()
                                    }
                                },
                                onOpenServers = { navController.navigate("servers") },
                                onRunSpeedTest = {
                                    scope.launch {
                                        runCatching { speedTestManager.runTest(BuildConfig.API_BASE_URL) }
                                            .onSuccess { res ->
                                                statusBanner = "Speed check complete: ${String.format("%.2f", res.downloadMbps)} Mbps"
                                            }
                                            .onFailure { statusBanner = "Speed check failed: ${it.message}" }
                                    }
                                },
                                onOpenWifiSecurity = {
                                    scope.launch {
                                        runCatching {
                                            diagnosticsManager.runAndReport(
                                                bearerToken = accessToken,
                                                serverId = selectedServer?.id,
                                                latencyMs = latencies[selectedServer?.id] ?: -1
                                            )
                                        }.onSuccess {
                                            statusBanner = "DNS & tunnel diagnostics submitted to QC VPN."
                                        }.onFailure { statusBanner = "Diagnostics check failed: ${it.message}" }
                                    }
                                },
                                onRefreshIpCheck = {
                                    scope.launch {
                                        runCatching { apiService.checkPublicIp() }
                                            .onSuccess {
                                                observedIp = it.observedIp
                                                statusBanner = "Observed IP updated: ${it.observedIp}"
                                            }
                                            .onFailure { statusBanner = "IP check failed: ${it.message}" }
                                    }
                                },
                                onRefreshConfig = {
                                    scope.launch {
                                        loadLiveAppConfig()
                                        tunnelController.refreshRemoteVpnPolicies()
                                        statusBanner = "QC VPN configuration refreshed from Neon."
                                    }
                                },
                                onShareApp = {
                                    val shareIntent = Intent(Intent.ACTION_SEND).apply {
                                        type = "text/plain"
                                        putExtra(
                                            Intent.EXTRA_TEXT,
                                            "Download QC VPN for secure WireGuard privacy: https://quickconnectcm.online"
                                        )
                                    }
                                    startActivity(Intent.createChooser(shareIntent, "Share QC VPN"))
                                },
                                onActivateTrial = {
                                    val token = accessToken ?: return@HomeScreen
                                    scope.launch {
                                        runCatching {
                                            val fp = cryptoManager.getOrCreateDeviceFingerprint()
                                            trialManager.activateTrial(token, fp)
                                            refreshUserWorkspace(token)
                                        }.onSuccess {
                                            statusBanner = "7-Day Free Trial activated!"
                                        }.onFailure {
                                            statusBanner = it.message ?: "Trial activation failed"
                                        }
                                    }
                                },
                                onOpenUpgrade = { showPlansDialog = true },
                                onOpenAccount = { showAuthDialog = true }
                            )
                        }
                        composable("servers") {
                            SelectServerScreen(
                                servers = servers,
                                latenciesMs = latencies,
                                onSelectServer = { srv ->
                                    selectedServer = srv
                                    navController.popBackStack()
                                },
                                onBack = { navController.popBackStack() }
                            )
                        }
                    }

                    if (showAuthDialog) {
                        AuthAccountDialog(
                            signedInEmail = signedInEmail,
                            onDismiss = { showAuthDialog = false },
                            onLogin = { email, password ->
                                val fp = cryptoManager.getOrCreateDeviceFingerprint()
                                val resp = apiService.login(LoginRequest(email.trim(), password, fp))
                                cryptoManager.saveAuthSession(resp.accessToken, resp.refreshToken, resp.email ?: email.trim())
                                accessToken = resp.accessToken
                                signedInEmail = resp.email ?: email.trim()
                                refreshUserWorkspace(resp.accessToken)
                                showAuthDialog = false
                                statusBanner = "Signed in as ${signedInEmail}"
                            },
                            onRegister = { email, password, displayName ->
                                val fp = cryptoManager.getOrCreateDeviceFingerprint()
                                val resp = apiService.register(
                                    RegisterRequest(
                                        email = email.trim(),
                                        password = password,
                                        displayName = displayName.trim().ifBlank { email.substringBefore("@") },
                                        deviceFingerprint = fp,
                                        deviceModel = "${Build.MANUFACTURER} ${Build.MODEL}",
                                        androidSdk = Build.VERSION.SDK_INT,
                                        appVersion = BuildConfig.VERSION_NAME
                                    )
                                )
                                cryptoManager.saveAuthSession(resp.accessToken, resp.refreshToken, resp.email ?: email.trim())
                                accessToken = resp.accessToken
                                signedInEmail = resp.email ?: email.trim()
                                refreshUserWorkspace(resp.accessToken)
                                showAuthDialog = false
                                statusBanner = "Account created! Tap Start 7-Day Trial to unlock VPN nodes."
                            },
                            onForgotPassword = { email ->
                                val res = apiService.forgotPassword(ForgotPasswordRequest(email.trim()))
                                res.message ?: "If registered, password reset instructions have been issued."
                            },
                            onResetPassword = { token, newPass ->
                                apiService.resetPassword(ResetPasswordRequest(token.trim(), newPass))
                            },
                            onLogout = {
                                val tok = accessToken
                                if (!tok.isNullOrBlank()) {
                                    runCatching {
                                        tunnelController.disconnectAndRevoke(tok)
                                        apiService.logout("Bearer $tok")
                                    }
                                }
                                cryptoManager.clearAuthTokens()
                                accessToken = null
                                signedInEmail = null
                                billingMe = null
                                trialStatus = null
                                tunnelController.updateCachedUsageSummary(null)
                                showAuthDialog = false
                                statusBanner = "Signed out."
                            }
                        )
                    }

                    if (showPlansDialog) {
                        UpgradePlansDialog(
                            catalog = catalog,
                            onDismiss = { showPlansDialog = false },
                            onSubmitManualPayment = { plan, method, txRef, sender ->
                                val tok = accessToken ?: return@UpgradePlansDialog
                                apiService.submitManualPayment(
                                    bearer = "Bearer $tok",
                                    request = ManualPaymentSubmitRequest(
                                        planId = plan.id,
                                        paymentMethodId = method.id,
                                        amount = plan.priceXaf,
                                        currency = plan.currency,
                                        transactionReference = txRef.trim(),
                                        senderNumber = sender.trim(),
                                        paymentDate = Instant.now().toString(),
                                        userNotes = "Submitted from QC VPN Android client"
                                    )
                                )
                                refreshUserWorkspace(tok)
                                showPlansDialog = false
                                statusBanner = "Payment reference submitted! Status is PENDING Super Admin verification."
                            }
                        )
                    }
                }
            }
        }
    }

    override fun onDestroy() {
        networkMonitor.stop()
        super.onDestroy()
    }
}

@Composable
private fun AuthAccountDialog(
    signedInEmail: String?,
    onDismiss: () -> Unit,
    onLogin: suspend (String, String) -> Unit,
    onRegister: suspend (String, String, String) -> Unit,
    onForgotPassword: suspend (String) -> String,
    onResetPassword: suspend (String, String) -> Unit,
    onLogout: suspend () -> Unit
) {
    val scope = rememberCoroutineScope()
    var mode by remember { mutableStateOf("login") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var displayName by remember { mutableStateOf("") }
    var resetToken by remember { mutableStateOf("") }
    var msg by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = CharcoalSurface,
        title = {
            Text(
                if (signedInEmail != null) "Account Session"
                else when (mode) {
                    "register" -> "Create QC VPN Account"
                    "forgot" -> "Reset Password"
                    else -> "Sign In to QC VPN"
                },
                fontWeight = FontWeight.Bold
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (signedInEmail != null) {
                    Text("Signed in as $signedInEmail", color = Color(0xFF0F172A), fontSize = 14.sp)
                    Text("Your WireGuard Curve25519 keys are sealed with Android Keystore AES-GCM.", fontSize = 12.sp)
                } else {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        TextButton(onClick = { mode = "login"; msg = null }) {
                            Text("Sign In", color = if (mode == "login") QuickConnectOrange else Color.Gray)
                        }
                        TextButton(onClick = { mode = "register"; msg = null }) {
                            Text("Register", color = if (mode == "register") QuickConnectOrange else Color.Gray)
                        }
                        TextButton(onClick = { mode = "forgot"; msg = null }) {
                            Text("Forgot", color = if (mode == "forgot") QuickConnectOrange else Color.Gray)
                        }
                    }

                    if (mode == "register") {
                        OutlinedTextField(
                            value = displayName,
                            onValueChange = { displayName = it },
                            label = { Text("Display Name") },
                            singleLine = true
                        )
                    }
                    if (mode != "reset") {
                        OutlinedTextField(
                            value = email,
                            onValueChange = { email = it },
                            label = { Text("Email") },
                            singleLine = true
                        )
                    }
                    if (mode == "forgot") {
                        OutlinedTextField(
                            value = resetToken,
                            onValueChange = { resetToken = it },
                            label = { Text("Reset Token (optional to complete reset)") },
                            singleLine = true
                        )
                    }
                    if (mode == "login" || mode == "register" || (mode == "forgot" && resetToken.isNotBlank())) {
                        OutlinedTextField(
                            value = password,
                            onValueChange = { password = it },
                            label = { Text(if (mode == "forgot") "New Password (10+ chars)" else "Password") },
                            visualTransformation = PasswordVisualTransformation(),
                            singleLine = true
                        )
                    }
                    if (!msg.isNullOrBlank()) {
                        Text(msg!!, color = QuickConnectOrange, fontSize = 12.sp)
                    }
                }
            }
        },
        confirmButton = {
            if (signedInEmail != null) {
                Button(
                    onClick = { scope.launch { onLogout() } },
                    colors = ButtonDefaults.buttonColors(containerColor = QuickConnectOrange)
                ) { Text("Sign Out") }
            } else {
                Button(
                    enabled = !busy,
                    colors = ButtonDefaults.buttonColors(containerColor = QuickConnectOrange),
                    onClick = {
                        scope.launch {
                            busy = true
                            msg = null
                            runCatching {
                                when (mode) {
                                    "login" -> onLogin(email, password)
                                    "register" -> onRegister(email, password, displayName)
                                    "forgot" -> {
                                        if (resetToken.isNotBlank()) {
                                            onResetPassword(resetToken, password)
                                            mode = "login"
                                            msg = "Password updated. Sign in now."
                                        } else {
                                            msg = onForgotPassword(email)
                                        }
                                    }
                                }
                            }.onFailure { msg = it.message ?: "Request failed" }
                            busy = false
                        }
                    }
                ) {
                    Text(if (busy) "Working..." else "Continue")
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Close", color = Color(0xFF0F172A)) }
        }
    )
}

@Composable
private fun UpgradePlansDialog(
    catalog: BillingCatalogResponse?,
    onDismiss: () -> Unit,
    onSubmitManualPayment: suspend (SubscriptionPlanDto, PaymentMethodDto, String, String) -> Unit
) {
    val scope = rememberCoroutineScope()
    val plans = catalog?.plans.orEmpty()
    val methods = catalog?.paymentMethods.orEmpty()
    var pickedPlan by remember { mutableStateOf(plans.firstOrNull { it.priceXaf > 0 }) }
    var pickedMethod by remember { mutableStateOf(methods.firstOrNull()) }
    var txRef by remember { mutableStateOf("") }
    var sender by remember { mutableStateOf("") }
    var errorText by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = CharcoalSurface,
        title = { Text("VPN Plans & Manual Payment", fontWeight = FontWeight.Bold) },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (plans.isEmpty()) {
                    Text("Loading plans from quickconnectcm.online...", fontSize = 13.sp)
                } else {
                    plans.forEach { p ->
                        val selected = pickedPlan?.id == p.id
                        Surface(
                            color = if (selected) QuickConnectOrange.copy(alpha = 0.2f) else ObsidianBackground,
                            shape = MaterialTheme.shapes.small,
                            onClick = { pickedPlan = p },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(10.dp)) {
                                Text("${p.name} · ${p.priceXaf} ${p.currency}", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                Text("${p.dataQuotaGb} GB · ${p.durationDays} days · ${p.maxDevices} devices", fontSize = 11.sp, color = Color.Gray)
                            }
                        }
                    }

                    if (pickedPlan != null && methods.isNotEmpty()) {
                        HorizontalDivider()
                        Text("Payment Method", fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                        methods.forEach { m ->
                            val sel = pickedMethod?.id == m.id
                            TextButton(onClick = { pickedMethod = m }) {
                                Text(
                                    "${if (sel) "● " else "○ "}${m.name} (${m.registeredNumber})",
                                    color = if (sel) QuickConnectOrange else Color(0xFF0F172A),
                                    fontSize = 12.sp
                                )
                            }
                        }
                        pickedMethod?.let { m ->
                            if (m.instructions.isNotBlank()) {
                                Text(m.instructions, fontSize = 11.sp, color = Color(0xFF475569))
                            }
                        }
                        OutlinedTextField(
                            value = txRef,
                            onValueChange = { txRef = it },
                            label = { Text("Transaction Reference / ID") },
                            singleLine = true
                        )
                        OutlinedTextField(
                            value = sender,
                            onValueChange = { sender = it },
                            label = { Text("Sender Phone Number") },
                            singleLine = true
                        )
                    }
                    if (!errorText.isNullOrBlank()) {
                        Text(errorText!!, color = QuickConnectOrange, fontSize = 12.sp)
                    }
                }
            }
        },
        confirmButton = {
            if (pickedPlan != null && pickedMethod != null) {
                Button(
                    enabled = !busy && txRef.isNotBlank(),
                    colors = ButtonDefaults.buttonColors(containerColor = QuickConnectOrange),
                    onClick = {
                        scope.launch {
                            busy = true
                            errorText = null
                            runCatching {
                                onSubmitManualPayment(pickedPlan!!, pickedMethod!!, txRef, sender)
                            }.onFailure { errorText = it.message ?: "Payment submission failed" }
                            busy = false
                        }
                    }
                ) { Text(if (busy) "Submitting..." else "Submit Payment Proof") }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Close", color = Color(0xFF0F172A)) }
        }
    )
}
