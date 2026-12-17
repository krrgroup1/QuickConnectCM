package com.quickconnect.cm

import android.app.Application
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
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

    private val vpnConsentLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        notificationManager.ensureChannels()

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
                    val latencies = remember { mutableStateMapOf<String, Int>() }
                    var trialStatus by remember { mutableStateOf<TrialStatusDto?>(null) }
                    var billingMe by remember { mutableStateOf<BillingMeResponse?>(null) }
                    var catalog by remember { mutableStateOf<BillingCatalogResponse?>(null) }
                    var accessToken by remember { mutableStateOf<String?>(null) }
                    var signedInEmail by remember { mutableStateOf<String?>(null) }
                    var statusBanner by remember { mutableStateOf<String?>(null) }

                    var showAuthDialog by remember { mutableStateOf(false) }
                    var showPlansDialog by remember { mutableStateOf(false) }

                    suspend fun refreshUserWorkspace(token: String) {
                        val bearer = "Bearer $token"
                        runCatching { apiService.getServers(bearer) }.onSuccess { resp ->
                            servers.clear()
                            servers.addAll(resp.servers)
                            if (selectedServer == null) {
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

                    LaunchedEffect(Unit) {
                        networkMonitor.start()
                        tunnelController.refreshRemoteVpnPolicies()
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
                                trialStatus = trialStatus,
                                billingMe = billingMe,
                                usageSummary = cachedUsage ?: billingMe?.usageSummary,
                                signedInEmail = signedInEmail,
                                statusBanner = statusBanner,
                                onToggleConnect = {
                                    if (accessToken.isNullOrBlank()) {
                                        showAuthDialog = true
                                        return@HomeScreen
                                    }
                                    val consentIntent = VpnService.prepare(this@MainActivity)
                                    if (consentIntent != null) {
                                        vpnConsentLauncher.launch(consentIntent)
                                    } else {
                                        scope.launch {
                                            if (telemetry.state == VpnConnectionState.CONNECTED) {
                                                tunnelController.disconnectAndRevoke(accessToken)
                                                statusBanner = null
                                            } else {
                                                val srv = selectedServer ?: servers.firstOrNull { it.status == "online" }
                                                if (srv == null) {
                                                    statusBanner = "No online WireGuard server available right now."
                                                } else {
                                                    statusBanner = null
                                                    runCatching {
                                                        tunnelController.connectToServer(
                                                            bearerToken = accessToken!!,
                                                            server = srv,
                                                            fallbackServers = servers.toList()
                                                        )
                                                    }.onFailure { err ->
                                                        statusBanner = err.message ?: "Unable to connect VPN"
                                                    }
                                                }
                                            }
                                        }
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
                                            statusBanner = "DNS & tunnel diagnostics submitted to QuickConnect CM."
                                        }.onFailure { statusBanner = "Diagnostics check failed: ${it.message}" }
                                    }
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
                                        userNotes = "Submitted from QuickConnect CM Android client"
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
                    "register" -> "Create QuickConnect Account"
                    "forgot" -> "Reset Password"
                    else -> "Sign In to QuickConnect CM"
                },
                fontWeight = FontWeight.Bold
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (signedInEmail != null) {
                    Text("Signed in as $signedInEmail", color = Color.White, fontSize = 14.sp)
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
            TextButton(onClick = onDismiss) { Text("Close", color = Color.White) }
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
                                    color = if (sel) QuickConnectOrange else Color.White,
                                    fontSize = 12.sp
                                )
                            }
                        }
                        pickedMethod?.let { m ->
                            if (m.instructions.isNotBlank()) {
                                Text(m.instructions, fontSize = 11.sp, color = Color.LightGray)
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
            TextButton(onClick = onDismiss) { Text("Close", color = Color.White) }
        }
    )
}
