package com.quickconnect.cm.vpn

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import com.quickconnect.cm.core.network.PeerAllocationRequest
import com.quickconnect.cm.core.network.PeerAllocationResponse
import com.quickconnect.cm.core.network.QuickConnectApiService
import com.quickconnect.cm.core.network.ServerItemDto
import com.quickconnect.cm.core.security.KeystoreCryptoManager
import com.quickconnect.cm.services.LowDataMonitor
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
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

    suspend fun connectToServer(
        bearerToken: String,
        server: ServerItemDto,
        dnsPreset: DnsProviderPreset = DnsProviderPreset.HYBRID
    ): PeerAllocationResponse {
        val deviceFingerprint = cryptoManager.getOrCreateDeviceFingerprint()
        val clientPubKey = wireGuardManager.getPublicKeyBase64()

        val allocation = apiService.allocatePeer(
            bearer = "Bearer $bearerToken",
            request = PeerAllocationRequest(
                serverId = server.id,
                deviceFingerprint = deviceFingerprint,
                clientPublicKey = clientPubKey
            )
        )
        _activeAllocation.value = allocation

        val profile = carrierOptimizer.detectCurrentProfile()
        val dnsServers = dnsManager.getSelectedDnsServers(dnsPreset)

        ContextCompat.startForegroundService(
            context,
            Intent(context, QuickConnectVpnService::class.java)
        )

        wireGuardManager.connect(
            serverName = allocation.server.name,
            assignedIpCidr = "${allocation.assignedIp}/32",
            dnsServers = dnsServers,
            mtu = profile.recommendedMtu,
            serverPublicKey = allocation.server.publicKey,
            endpointHost = allocation.server.endpointHost,
            endpointPort = allocation.server.udpPort,
            keepaliveSeconds = profile.recommendedKeepaliveSec.coerceAtLeast(25)
        )

        runCatching { apiService.checkPublicIp().observedIp }
            .onSuccess { ip -> wireGuardManager.updatePublicExitIp(ip) }

        return allocation
    }

    suspend fun handleNetworkHandover(profile: NetworkProfile) {
        val currentState = wireGuardManager.telemetry.value.state
        val allocation = _activeAllocation.value ?: return
        if (currentState != VpnConnectionState.CONNECTED && currentState != VpnConnectionState.RECONNECTING) {
            return
        }
        var attempt = 0
        while (attempt < 3) {
            try {
                wireGuardManager.connect(
                    serverName = allocation.server.name,
                    assignedIpCidr = "${allocation.assignedIp}/32",
                    dnsServers = dnsManager.getSelectedDnsServers(DnsProviderPreset.HYBRID),
                    mtu = profile.recommendedMtu,
                    serverPublicKey = allocation.server.publicKey,
                    endpointHost = allocation.server.endpointHost,
                    endpointPort = allocation.server.udpPort,
                    keepaliveSeconds = profile.recommendedKeepaliveSec.coerceAtLeast(25)
                )
                return
            } catch (_: Throwable) {
                attempt += 1
                delay(carrierOptimizer.computeRetryBackoffMs(attempt))
            }
        }
    }

    suspend fun disconnectAndRevoke(bearerToken: String?) {
        val allocation = _activeAllocation.value
        try {
            wireGuardManager.disconnect()
            context.startService(
                Intent(context, QuickConnectVpnService::class.java).apply {
                    action = QuickConnectVpnService.ACTION_DISCONNECT
                }
            )
        } finally {
            if (allocation != null && !bearerToken.isNullOrBlank()) {
                runCatching {
                    apiService.revokePeer("Bearer $bearerToken", allocation.peerId)
                }
            }
            val stats = wireGuardManager.telemetry.value
            lowDataMonitor.updateTunnelBytes(stats.bytesRx, stats.bytesTx)
            _activeAllocation.value = null
        }
    }
}
