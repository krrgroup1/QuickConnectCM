package com.quickconnect.cm

import android.app.Application
import android.net.VpnService
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.jakewharton.retrofit2.converter.kotlinx.serialization.asConverterFactory
import com.quickconnect.cm.core.network.QuickConnectApiService
import com.quickconnect.cm.core.network.ServerItemDto
import com.quickconnect.cm.core.network.TrialStatusDto
import com.quickconnect.cm.features.home.HomeScreen
import com.quickconnect.cm.features.servers.SelectServerScreen
import com.quickconnect.cm.services.DiagnosticsManager
import com.quickconnect.cm.services.NotificationManager
import com.quickconnect.cm.services.SpeedTestManager
import com.quickconnect.cm.services.SubscriptionManager
import com.quickconnect.cm.ui.theme.ObsidianBackground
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
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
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

    @Inject lateinit var wireGuardManager: WireGuardManager
    @Inject lateinit var tunnelController: TunnelController
    @Inject lateinit var networkMonitor: NetworkMonitor
    @Inject lateinit var speedTestManager: SpeedTestManager
    @Inject lateinit var diagnosticsManager: DiagnosticsManager
    @Inject lateinit var subscriptionManager: SubscriptionManager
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
                    val scope = rememberCoroutineScope()

                    var selectedServer by remember { mutableStateOf<ServerItemDto?>(null) }
                    val servers = remember { mutableStateListOf<ServerItemDto>() }
                    val latencies = remember { mutableStateMapOf<String, Int>() }
                    var trialStatus by remember { mutableStateOf<TrialStatusDto?>(null) }
                    var accessToken by remember { mutableStateOf<String?>(null) }

                    LaunchedEffect(Unit) {
                        networkMonitor.start()
                    }

                    NavHost(navController = navController, startDestination = "home") {
                        composable("home") {
                            HomeScreen(
                                telemetry = telemetry,
                                networkProfile = networkProfile,
                                selectedServer = selectedServer,
                                trialStatus = trialStatus,
                                onToggleConnect = {
                                    val consentIntent = VpnService.prepare(this@MainActivity)
                                    if (consentIntent != null) {
                                        vpnConsentLauncher.launch(consentIntent)
                                    } else {
                                        scope.launch {
                                            if (telemetry.state == VpnConnectionState.CONNECTED) {
                                                tunnelController.disconnectAndRevoke(accessToken)
                                            } else if (selectedServer != null && !accessToken.isNullOrBlank()) {
                                                runCatching {
                                                    tunnelController.connectToServer(accessToken!!, selectedServer!!)
                                                }
                                            }
                                        }
                                    }
                                },
                                onOpenServers = { navController.navigate("servers") },
                                onRunSpeedTest = {
                                    scope.launch {
                                        runCatching { speedTestManager.runTest(BuildConfig.API_BASE_URL) }
                                    }
                                },
                                onOpenWifiSecurity = {
                                    scope.launch {
                                        diagnosticsManager.runAndReport(
                                            bearerToken = accessToken,
                                            serverId = selectedServer?.id,
                                            latencyMs = latencies[selectedServer?.id] ?: -1
                                        )
                                    }
                                },
                                onOpenUpgrade = {
                                    scope.launch {
                                        runCatching { subscriptionManager.fetchAvailablePlans() }
                                    }
                                }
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
                }
            }
        }
    }

    override fun onDestroy() {
        networkMonitor.stop()
        super.onDestroy()
    }
}
