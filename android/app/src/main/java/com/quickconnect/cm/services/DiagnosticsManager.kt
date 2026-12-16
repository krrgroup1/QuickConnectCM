package com.quickconnect.cm.services

import com.quickconnect.cm.core.network.DiagnosticsRequest
import com.quickconnect.cm.core.network.QuickConnectApiService
import com.quickconnect.cm.vpn.CarrierOptimizer
import com.quickconnect.cm.vpn.DnsManager
import com.quickconnect.cm.vpn.VpnConnectionState
import com.quickconnect.cm.vpn.WireGuardManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import javax.inject.Inject
import javax.inject.Singleton

data class LocalDiagnosticSnapshot(
    val carrier: String,
    val transport: String,
    val dnsLeakDetected: Boolean,
    val handshakeOk: Boolean,
    val observedIp: String?
)

@Singleton
class DiagnosticsManager @Inject constructor(
    private val apiService: QuickConnectApiService,
    private val dnsManager: DnsManager,
    private val carrierOptimizer: CarrierOptimizer,
    private val wireGuardManager: WireGuardManager
) {
    suspend fun runAndReport(
        bearerToken: String?,
        serverId: String?,
        latencyMs: Int
    ): LocalDiagnosticSnapshot = withContext(Dispatchers.IO) {
        val profile = carrierOptimizer.detectCurrentProfile()
        val dnsCheck = dnsManager.verifyResolution()
        val telemetry = wireGuardManager.telemetry.value
        val handshakeOk = telemetry.state == VpnConnectionState.CONNECTED && telemetry.latestHandshakeMs > 0L
        val observedIp = runCatching { apiService.checkPublicIp().observedIp }.getOrNull()

        val networkType = when (profile.transportType) {
            "Wi-Fi" -> "WIFI"
            "Cellular" -> "4G_LTE"
            else -> "UNKNOWN"
        }

        if (!bearerToken.isNullOrBlank()) {
            runCatching {
                apiService.submitDiagnostics(
                    bearer = "Bearer $bearerToken",
                    request = DiagnosticsRequest(
                        serverId = serverId,
                        carrier = profile.carrierName,
                        networkType = networkType,
                        dnsLeakDetected = dnsCheck.leakDetected,
                        ipv6LeakDetected = false,
                        handshakeOk = handshakeOk,
                        latencyMs = latencyMs,
                        summary = "Carrier=${profile.carrierName}, Transport=${profile.transportType}, DNS=${dnsCheck.resolvedIps.joinToString()}"
                    )
                )
            }
        }

        LocalDiagnosticSnapshot(
            carrier = profile.carrierName,
            transport = profile.transportType,
            dnsLeakDetected = dnsCheck.leakDetected,
            handshakeOk = handshakeOk,
            observedIp = observedIp
        )
    }
}
