package com.quickconnect.cm.vpn

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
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
    val downloadBps: Long = 0L,
    val uploadBps: Long = 0L,
    val latestHandshakeMs: Long = 0L,
    val connectedSinceMs: Long = 0L,
    val isTunnelVerified: Boolean = false,
    val hasActiveAndroidVpnTransport: Boolean = false,
    val connectionStatusDetail: String = "Tunnel idle",
    val lastError: String? = null
)

@Singleton
class WireGuardManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val cryptoManager: KeystoreCryptoManager
) {
    private val backend: GoBackend by lazy { GoBackend(context) }
    private val connectivityManager =
        context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private val _telemetry = MutableStateFlow(TunnelTelemetry())
    val telemetry: StateFlow<TunnelTelemetry> = _telemetry.asStateFlow()

    private var lastSampleTimeMs: Long = 0L
    private var lastSampleRxBytes: Long = 0L
    private var lastSampleTxBytes: Long = 0L

    private val activeTunnel = object : Tunnel {
        override fun getName(): String = "quickconnect_cm_wg0"
        override fun onStateChange(newState: Tunnel.State) {
            val mapped = when (newState) {
                Tunnel.State.UP -> VpnConnectionState.CONNECTED
                Tunnel.State.DOWN -> VpnConnectionState.DISCONNECTED
                Tunnel.State.TOGGLE -> VpnConnectionState.RECONNECTING
            }
            val current = _telemetry.value
            val vpnTransportPresent = hasVpnTransport()
            _telemetry.value = current.copy(
                state = mapped,
                hasActiveAndroidVpnTransport = vpnTransportPresent,
                isTunnelVerified = mapped == VpnConnectionState.CONNECTED &&
                    vpnTransportPresent &&
                    isHandshakeFresh(current.latestHandshakeMs),
                connectedSinceMs = if (mapped == VpnConnectionState.CONNECTED) {
                    if (current.connectedSinceMs > 0L) current.connectedSinceMs else System.currentTimeMillis()
                } else 0L
            )
        }
    }

    private fun hasVpnTransport(): Boolean {
        val active = connectivityManager.activeNetwork ?: return false
        val caps = connectivityManager.getNetworkCapabilities(active) ?: return false
        return caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
    }

    private fun isHandshakeFresh(latestHandshakeMs: Long): Boolean {
        if (latestHandshakeMs <= 0L) return false
        val ageMs = System.currentTimeMillis() - latestHandshakeMs
        return ageMs in -5_000L..180_000L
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
        lastSampleTimeMs = 0L
        lastSampleRxBytes = 0L
        lastSampleTxBytes = 0L
        _telemetry.value = TunnelTelemetry(
            state = VpnConnectionState.CONNECTING,
            serverName = serverName,
            connectionStatusDetail = "Provisioning WireGuard interface ($endpointHost:$endpointPort)...",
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
            excludedPackages.forEach { pkg ->
                runCatching { ifaceBuilder.excludeApplication(pkg) }
            }
            includedPackages.forEach { pkg ->
                runCatching { ifaceBuilder.includeApplication(pkg) }
            }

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
            val now = System.currentTimeMillis()
            val vpnTransportPresent = hasVpnTransport()
            _telemetry.value = _telemetry.value.copy(
                state = VpnConnectionState.CONNECTED,
                connectedSinceMs = now,
                hasActiveAndroidVpnTransport = vpnTransportPresent,
                isTunnelVerified = false,
                connectionStatusDetail = "Interface UP · awaiting WireGuard cryptographic handshake"
            )
            refreshStatistics()
        } catch (t: Throwable) {
            _telemetry.value = _telemetry.value.copy(
                state = VpnConnectionState.CONNECTION_FAILED,
                isTunnelVerified = false,
                hasActiveAndroidVpnTransport = false,
                connectionStatusDetail = "Tunnel error",
                lastError = t.message ?: "WireGuard tunnel start failed"
            )
            throw t
        }
    }

    suspend fun disconnect() = withContext(Dispatchers.IO) {
        _telemetry.value = _telemetry.value.copy(
            state = VpnConnectionState.DISCONNECTING,
            isTunnelVerified = false,
            connectionStatusDetail = "Disconnecting WireGuard tunnel..."
        )
        try {
            backend.setState(activeTunnel, Tunnel.State.DOWN, null)
        } finally {
            lastSampleTimeMs = 0L
            lastSampleRxBytes = 0L
            lastSampleTxBytes = 0L
            _telemetry.value = TunnelTelemetry(
                state = VpnConnectionState.DISCONNECTED,
                connectionStatusDetail = "Disconnected"
            )
        }
    }

    fun markQuotaOrAuthFailure(reason: String) {
        _telemetry.value = _telemetry.value.copy(
            state = VpnConnectionState.CONNECTION_FAILED,
            isTunnelVerified = false,
            connectionStatusDetail = reason,
            lastError = reason
        )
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

        val now = System.currentTimeMillis()
        var dlBps = 0L
        var ulBps = 0L
        if (lastSampleTimeMs > 0L && now > lastSampleTimeMs) {
            val elapsedMs = now - lastSampleTimeMs
            val deltaRx = (rx - lastSampleRxBytes).coerceAtLeast(0L)
            val deltaTx = (tx - lastSampleTxBytes).coerceAtLeast(0L)
            dlBps = (deltaRx * 1000L) / elapsedMs
            ulBps = (deltaTx * 1000L) / elapsedMs
        }
        lastSampleTimeMs = now
        lastSampleRxBytes = rx
        lastSampleTxBytes = tx

        val vpnTransportPresent = hasVpnTransport()
        val handshakeOk = isHandshakeFresh(latestHandshake)
        // Strict verification: only mark verified when Android reports TRANSPORT_VPN
        // AND WireGuard GoBackend completed a fresh cryptographic handshake.
        val verified = vpnTransportPresent && handshakeOk

        val detail = when {
            verified -> "WireGuard ChaCha20 tunnel verified (TRANSPORT_VPN + Handshake OK)"
            vpnTransportPresent -> "VPN interface active · completing cryptographic handshake..."
            else -> "Waiting for Android TRANSPORT_VPN route binding..."
        }

        _telemetry.value = _telemetry.value.copy(
            bytesRx = rx,
            bytesTx = tx,
            downloadBps = dlBps,
            uploadBps = ulBps,
            latestHandshakeMs = latestHandshake,
            hasActiveAndroidVpnTransport = vpnTransportPresent,
            isTunnelVerified = verified,
            connectionStatusDetail = detail
        )
        stats
    }

    fun updatePublicExitIp(ip: String?) {
        val current = _telemetry.value
        val vpnTransportPresent = hasVpnTransport()
        val handshakeOk = isHandshakeFresh(current.latestHandshakeMs)
        val verified = current.state == VpnConnectionState.CONNECTED &&
            vpnTransportPresent &&
            handshakeOk
        _telemetry.value = current.copy(
            publicExitIp = ip,
            hasActiveAndroidVpnTransport = vpnTransportPresent,
            isTunnelVerified = verified,
            connectionStatusDetail = if (verified) {
                "WireGuard ChaCha20 tunnel verified (${ip ?: "active"})"
            } else {
                current.connectionStatusDetail
            }
        )
    }

    fun updateStatusDetail(detail: String) {
        _telemetry.value = _telemetry.value.copy(connectionStatusDetail = detail)
    }
}
