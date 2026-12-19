package com.quickconnect.cm.vpn

import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.content.ContextCompat
import com.quickconnect.cm.BuildConfig
import com.quickconnect.cm.core.network.DeviceRegisterRequest
import com.quickconnect.cm.core.network.DnsSettingsDto
import com.quickconnect.cm.core.network.PeerAllocationRequest
import com.quickconnect.cm.core.network.PeerAllocationResponse
import com.quickconnect.cm.core.network.QuickConnectApiService
import com.quickconnect.cm.core.network.ServerItemDto
import com.quickconnect.cm.core.network.UsageReportRequest
import com.quickconnect.cm.core.network.UsageSummaryDto
import com.quickconnect.cm.core.security.KeystoreCryptoManager
import com.quickconnect.cm.services.LowDataMonitor
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withTimeout
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class TunnelController @Inject constructor(
    @ApplicationContext private val context: Context,
    private val apiService: QuickConnectApiService,
    private val wireGuardManager: WireGuardManager,
    private val carrierOptimizer: CarrierOptimizer,
    private val dnsManager: DnsManager,
    private val cryptoManager: KeystoreCryptoManager,
    private val lowDataMonitor: LowDataMonitor
) {
    private val _activeAllocation = MutableStateFlow<PeerAllocationResponse?>(null)
    val activeAllocation: StateFlow<PeerAllocationResponse?> = _activeAllocation.asStateFlow()

    private val _usageSummary = MutableStateFlow<UsageSummaryDto?>(null)
    val usageSummary: StateFlow<UsageSummaryDto?> = _usageSummary.asStateFlow()

    @Volatile
    private var lastSyncedBytesTotal: Long = -1L

    @Volatile
    private var activeBearerToken: String? = null

    @Volatile
    private var remoteDnsSettings: DnsSettingsDto? = null

    @Volatile
    private var lastDataSaverEnabled: Boolean = true

    @Volatile
    private var lastBlockAdsTrackers: Boolean = true

    @Volatile
    private var lastExcludedPackages: Set<String> = emptySet()

    @Volatile
    private var lastKeepaliveOverride: Int? = null

    @Volatile
    private var lastMtuOverride: Int? = null

    suspend fun refreshRemoteVpnPolicies() {
        runCatching { apiService.getAppConfig() }.onSuccess { cfg ->
            carrierOptimizer.applyRemoteSettings(cfg.vpnSettings)
            remoteDnsSettings = cfg.dnsSettings
        }
    }

    private fun resolveTunnelDns(
        dataSaverEnabled: Boolean,
        blockAdsTrackers: Boolean,
        dnsPreset: DnsProviderPreset
    ): List<String> {
        val remote = remoteDnsSettings
        if (dataSaverEnabled && blockAdsTrackers) {
            val remoteAdblock = remote?.let {
                listOf(it.adblockDnsPrimary, it.adblockDnsSecondary).filter { ip -> ip.isNotBlank() }
            }?.takeIf { it.isNotEmpty() }
            return remoteAdblock ?: dnsManager.getSelectedDnsServers(DnsProviderPreset.ADGUARD_DATA_SAVER)
        }
        return remote?.let {
            listOf(it.primaryDns, it.secondaryDns).filter { ip -> ip.isNotBlank() }
        }?.takeIf { it.isNotEmpty() } ?: dnsManager.getSelectedDnsServers(dnsPreset)
    }

    suspend fun connectToServer(
        bearerToken: String,
        server: ServerItemDto,
        fallbackServers: List<ServerItemDto> = emptyList(),
        dnsPreset: DnsProviderPreset = DnsProviderPreset.HYBRID,
        dataSaverEnabled: Boolean = true,
        blockAdsTrackers: Boolean = true,
        excludedPackages: Set<String> = emptySet(),
        keepaliveOverrideSeconds: Int? = null,
        mtuOverride: Int? = null
    ): PeerAllocationResponse {
        activeBearerToken = bearerToken
        lastDataSaverEnabled = dataSaverEnabled
        lastBlockAdsTrackers = blockAdsTrackers
        lastExcludedPackages = excludedPackages
        lastKeepaliveOverride = keepaliveOverrideSeconds?.coerceIn(0, 300)
        lastMtuOverride = mtuOverride?.coerceIn(1180, 1420)
        refreshRemoteVpnPolicies()
        val cfg = carrierOptimizer.currentSettings()

        val candidates = buildList {
            add(server)
            if (cfg.autoFailoverEnabled) {
                fallbackServers.filter { it.id != server.id && it.status == "online" }.forEach { add(it) }
            }
        }

        var lastError: Throwable? = null
        for (candidate in candidates) {
            try {
                if (cfg.udpConnectivityCheck) {
                    val udpOk = carrierOptimizer.checkUdpSocketReachability(
                        host = candidate.endpointHost,
                        port = candidate.udpPort,
                        timeoutMs = cfg.healthCheckTimeoutMs
                    )
                    if (!udpOk && candidates.size > 1) {
                        continue
                    }
                }

                val deviceFingerprint = cryptoManager.getOrCreateDeviceFingerprint()
                val profile = carrierOptimizer.detectCurrentProfile()

                // Ensure device is registered in Neon PostgreSQL (accounts signed in via /auth/login
                // may not have an entry in user_devices yet, which would cause POST /peer to return 403).
                runCatching {
                    apiService.registerDevice(
                        bearer = "Bearer $bearerToken",
                        request = DeviceRegisterRequest(
                            deviceFingerprint = deviceFingerprint,
                            deviceModel = "${Build.MANUFACTURER} ${Build.MODEL}".take(80),
                            androidSdk = Build.VERSION.SDK_INT.coerceIn(24, 40),
                            appVersion = BuildConfig.VERSION_NAME,
                            lastCarrier = profile.carrierName.take(64)
                        )
                    )
                }

                val clientPubKey = wireGuardManager.getPublicKeyBase64()

                val allocation = withTimeout(cfg.connectionTimeoutMs.toLong().coerceAtLeast(5000L)) {
                    apiService.allocatePeer(
                        bearer = "Bearer $bearerToken",
                        request = PeerAllocationRequest(
                            serverId = candidate.id,
                            deviceFingerprint = deviceFingerprint,
                            clientPublicKey = clientPubKey,
                            dataSaverEnabled = dataSaverEnabled
                        )
                    )
                }
                _activeAllocation.value = allocation
                lastSyncedBytesTotal = -1L

                val configuredDns = resolveTunnelDns(dataSaverEnabled, blockAdsTrackers, dnsPreset)
                val effectiveMtu = when {
                    mtuOverride != null -> mtuOverride.coerceIn(1180, 1420)
                    dataSaverEnabled -> cfg.saverMtu.coerceIn(1180, 1420)
                    else -> profile.recommendedMtu
                }
                val effectiveKeepalive = when {
                    keepaliveOverrideSeconds != null -> keepaliveOverrideSeconds.coerceIn(0, 300)
                    dataSaverEnabled -> cfg.saverKeepaliveSeconds.coerceIn(0, 300)
                    else -> profile.recommendedKeepaliveSec.coerceAtLeast(25)
                }

                // Start the real GoBackend WireGuard TUN interface FIRST so we never leave the
                // foreground notification service stuck if GoBackend throws.
                wireGuardManager.connect(
                    serverName = allocation.server.name,
                    assignedIpCidr = "${allocation.assignedIp}/32",
                    dnsServers = configuredDns,
                    mtu = effectiveMtu,
                    serverPublicKey = allocation.server.publicKey,
                    endpointHost = allocation.server.endpointHost,
                    endpointPort = allocation.server.udpPort,
                    keepaliveSeconds = effectiveKeepalive,
                    excludedPackages = excludedPackages
                )

                ContextCompat.startForegroundService(
                    context,
                    Intent(context, QuickConnectVpnService::class.java)
                )

                // Wait briefly for a real WireGuard Curve25519 + ChaCha20 handshake from the VPS.
                val deadlineMs = System.currentTimeMillis() + cfg.handshakeTimeoutMs.coerceIn(4000, 15000)
                while (System.currentTimeMillis() < deadlineMs) {
                    runCatching { wireGuardManager.refreshStatistics() }
                    if (wireGuardManager.telemetry.value.isTunnelVerified) {
                        break
                    }
                    delay(500L)
                }

                if (!wireGuardManager.telemetry.value.isTunnelVerified) {
                    val hint = if (!allocation.vpsAgentSynced) {
                        allocation.vpsAgentMessage
                            ?: "VPS agent has not synced this peer yet — verify vps-agent on your Linux node."
                    } else {
                        "Tunnel interface is UP, awaiting WireGuard handshake from ${allocation.server.endpointHost}:${allocation.server.udpPort} (UDP)."
                    }
                    wireGuardManager.updateStatusDetail(hint)
                } else {
                    runCatching { apiService.checkPublicIp().observedIp }
                        .onSuccess { ip -> wireGuardManager.updatePublicExitIp(ip) }
                }

                syncUsageCheckpoint()
                return allocation
            } catch (t: Throwable) {
                lastError = t
                runCatching { wireGuardManager.disconnect() }
                if (!cfg.autoFailoverEnabled) break
            }
        }

        runCatching {
            context.startService(
                Intent(context, QuickConnectVpnService::class.java).apply {
                    action = QuickConnectVpnService.ACTION_STOP_SELF
                }
            )
        }
        val err = lastError ?: IllegalStateException("Unable to establish WireGuard connection")
        wireGuardManager.markQuotaOrAuthFailure(err.message ?: "Connection failed")
        throw err
    }

    suspend fun handleNetworkHandover(profile: NetworkProfile) {
        val cfg = carrierOptimizer.currentSettings()
        if (!cfg.networkChangeDetection) return

        val currentState = wireGuardManager.telemetry.value.state
        val allocation = _activeAllocation.value ?: return
        if (currentState != VpnConnectionState.CONNECTED && currentState != VpnConnectionState.RECONNECTING) {
            return
        }

        val maxAttempts = cfg.maxReconnectAttempts.coerceIn(1, 10)
        var attempt = 0
        while (attempt < maxAttempts) {
            try {
                val configuredDns = resolveTunnelDns(
                    dataSaverEnabled = lastDataSaverEnabled,
                    blockAdsTrackers = lastBlockAdsTrackers,
                    dnsPreset = DnsProviderPreset.HYBRID
                )
                val effectiveMtu = when {
                    lastMtuOverride != null -> lastMtuOverride!!
                    lastDataSaverEnabled -> cfg.saverMtu.coerceIn(1180, 1420)
                    else -> profile.recommendedMtu
                }
                val effectiveKeepalive = when {
                    lastKeepaliveOverride != null -> lastKeepaliveOverride!!
                    lastDataSaverEnabled -> cfg.saverKeepaliveSeconds.coerceIn(0, 300)
                    else -> profile.recommendedKeepaliveSec.coerceAtLeast(25)
                }

                wireGuardManager.connect(
                    serverName = allocation.server.name,
                    assignedIpCidr = "${allocation.assignedIp}/32",
                    dnsServers = configuredDns,
                    mtu = effectiveMtu,
                    serverPublicKey = allocation.server.publicKey,
                    endpointHost = allocation.server.endpointHost,
                    endpointPort = allocation.server.udpPort,
                    keepaliveSeconds = effectiveKeepalive,
                    excludedPackages = lastExcludedPackages
                )
                return
            } catch (_: Throwable) {
                attempt += 1
                delay(carrierOptimizer.computeRetryBackoffMs(attempt))
            }
        }
    }

    suspend fun syncUsageCheckpoint() {
        val bearer = activeBearerToken ?: cryptoManager.getAccessToken() ?: return
        val allocation = _activeAllocation.value
        val stats = wireGuardManager.telemetry.value
        val total = stats.bytesRx + stats.bytesTx
        lowDataMonitor.updateTunnelBytes(stats.bytesRx, stats.bytesTx)

        if (allocation != null && total > lastSyncedBytesTotal) {
            lastSyncedBytesTotal = total
            runCatching {
                apiService.reportUsage(
                    bearer = "Bearer $bearer",
                    request = UsageReportRequest(
                        peerId = allocation.peerId,
                        rawRxBytes = stats.bytesRx,
                        rawTxBytes = stats.bytesTx,
                        idempotencyKey = "android-${allocation.peerId}-$total"
                    )
                )
            }.onSuccess { resp ->
                resp.summary?.let { summary ->
                    _usageSummary.value = summary
                    if (summary.quotaExceeded && summary.quotaEnforcementMode == "hard_cap" && !summary.unlimitedData) {
                        wireGuardManager.markQuotaOrAuthFailure(
                            "VPN data allowance reached (${String.format("%.2f", summary.usedGb)} / ${String.format("%.1f", summary.allowanceGb)} GB). Renew or add an Extra Data pack."
                        )
                        disconnectAndRevoke(bearer)
                    }
                }
            }
        } else {
            runCatching { apiService.getUsageSummary("Bearer $bearer") }
                .onSuccess { _usageSummary.value = it.summary }
        }
    }

    fun updateCachedUsageSummary(summary: UsageSummaryDto?) {
        _usageSummary.value = summary
    }

    suspend fun disconnectAndRevoke(bearerToken: String?, skipServiceStop: Boolean = false) {
        val resolvedToken = bearerToken ?: activeBearerToken ?: cryptoManager.getAccessToken()
        val allocation = _activeAllocation.value
        try {
            syncUsageCheckpoint()
            wireGuardManager.disconnect()
            if (!skipServiceStop) {
                runCatching {
                    context.startService(
                        Intent(context, QuickConnectVpnService::class.java).apply {
                            action = QuickConnectVpnService.ACTION_STOP_SELF
                        }
                    )
                }
            }
        } finally {
            if (allocation != null && !resolvedToken.isNullOrBlank()) {
                runCatching {
                    apiService.revokePeer("Bearer $resolvedToken", allocation.peerId)
                }
            }
            val stats = wireGuardManager.telemetry.value
            lowDataMonitor.updateTunnelBytes(stats.bytesRx, stats.bytesTx)
            _activeAllocation.value = null
            lastSyncedBytesTotal = -1L
        }
    }
}
