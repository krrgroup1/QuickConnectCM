package com.quickconnect.cm.vpn

import android.content.Context
import com.quickconnect.cm.core.security.KeystoreCryptoManager
import com.wireguard.android.backend.GoBackend
import com.wireguard.android.backend.Statistics
import com.wireguard.android.backend.Tunnel
import com.wireguard.config.Config
import com.wireguard.config.InetEndpoint
import com.wireguard.config.InetNetwork
import com.wireguard.config.Interface
import com.wireguard.config.Peer
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import java.net.InetAddress
import javax.inject.Inject
import javax.inject.Singleton

enum class VpnConnectionState {
    DISCONNECTED,
    CONNECTING,
    CONNECTED,
    RECONNECTING,
    DISCONNECTING,
    CONNECTION_FAILED
}

data class TunnelTelemetry(
    val state: VpnConnectionState = VpnConnectionState.DISCONNECTED,
    val serverName: String? = null,
    val publicExitIp: String? = null,
    val bytesRx: Long = 0L,
    val bytesTx: Long = 0L,
    val latestHandshakeMs: Long = 0L,
    val lastError: String? = null
)

@Singleton
class WireGuardManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val cryptoManager: KeystoreCryptoManager
) {
    private val backend: GoBackend by lazy { GoBackend(context) }

    private val _telemetry = MutableStateFlow(TunnelTelemetry())
    val telemetry: StateFlow<TunnelTelemetry> = _telemetry.asStateFlow()

    private val activeTunnel = object : Tunnel {
        override fun getName(): String = "quickconnect_cm_wg0"
        override fun onStateChange(newState: Tunnel.State) {
            val mapped = when (newState) {
                Tunnel.State.UP -> VpnConnectionState.CONNECTED
                Tunnel.State.DOWN -> VpnConnectionState.DISCONNECTED
                Tunnel.State.TOGGLE -> VpnConnectionState.RECONNECTING
            }
            _telemetry.value = _telemetry.value.copy(state = mapped)
        }
    }

    suspend fun getPublicKeyBase64(): String = withContext(Dispatchers.IO) {
        cryptoManager.getOrCreateWireGuardKeyPair().publicKey.toBase64()
    }

    suspend fun connect(
        serverName: String,
        assignedIpCidr: String,
        dnsServers: List<String>,
        mtu: Int,
        serverPublicKey: String,
        endpointHost: String,
        endpointPort: Int,
        keepaliveSeconds: Int,
        excludedPackages: Set<String> = emptySet(),
        includedPackages: Set<String> = emptySet()
    ) = withContext(Dispatchers.IO) {
        _telemetry.value = _telemetry.value.copy(
            state = VpnConnectionState.CONNECTING,
            serverName = serverName,
            lastError = null
        )
        try {
            val keyPair = cryptoManager.getOrCreateWireGuardKeyPair()
            val ifaceBuilder = Interface.Builder()
                .setKeyPair(keyPair)
                .addAddress(InetNetwork.parse(assignedIpCidr))
                .setMtu(mtu)

            dnsServers.forEach { dns ->
                ifaceBuilder.addDnsServer(InetAddress.getByName(dns))
            }
            excludedPackages.forEach { pkg -> ifaceBuilder.excludeApplication(pkg) }
            includedPackages.forEach { pkg -> ifaceBuilder.includeApplication(pkg) }

            val peerBuilder = Peer.Builder()
                .parsePublicKey(serverPublicKey)
                .setEndpoint(InetEndpoint.parse("$endpointHost:$endpointPort"))
                .addAllowedIp(InetNetwork.parse("0.0.0.0/0"))
                .addAllowedIp(InetNetwork.parse("::/0"))

            if (keepaliveSeconds > 0) {
                peerBuilder.setPersistentKeepalive(keepaliveSeconds)
            }

            val config = Config.Builder()
                .setInterface(ifaceBuilder.build())
                .addPeer(peerBuilder.build())
                .build()

            backend.setState(activeTunnel, Tunnel.State.UP, config)
            _telemetry.value = _telemetry.value.copy(state = VpnConnectionState.CONNECTED)
        } catch (t: Throwable) {
            _telemetry.value = _telemetry.value.copy(
                state = VpnConnectionState.CONNECTION_FAILED,
                lastError = t.message ?: "WireGuard tunnel start failed"
            )
            throw t
        }
    }

    suspend fun disconnect() = withContext(Dispatchers.IO) {
        _telemetry.value = _telemetry.value.copy(state = VpnConnectionState.DISCONNECTING)
        try {
            backend.setState(activeTunnel, Tunnel.State.DOWN, null)
        } finally {
            _telemetry.value = TunnelTelemetry(state = VpnConnectionState.DISCONNECTED)
        }
    }

    suspend fun refreshStatistics(): Statistics? = withContext(Dispatchers.IO) {
        if (_telemetry.value.state != VpnConnectionState.CONNECTED) return@withContext null
        val stats = backend.getStatistics(activeTunnel)
        var rx = 0L
        var tx = 0L
        var latestHandshake = 0L
        for (peerKey in stats.peers()) {
            val peerStats = stats.peer(peerKey) ?: continue
            rx += peerStats.rxBytes
            tx += peerStats.txBytes
            if (peerStats.latestHandshakeEpochMillis > latestHandshake) {
                latestHandshake = peerStats.latestHandshakeEpochMillis
            }
        }
        _telemetry.value = _telemetry.value.copy(
            bytesRx = rx,
            bytesTx = tx,
            latestHandshakeMs = latestHandshake
        )
        stats
    }

    fun updatePublicExitIp(ip: String?) {
        _telemetry.value = _telemetry.value.copy(publicExitIp = ip)
    }
}
