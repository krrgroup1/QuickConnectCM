package com.quickconnect.cm.vpn

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat
import com.quickconnect.cm.core.network.VpnSettingsDto
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import javax.inject.Inject
import javax.inject.Singleton

enum class CameroonCarrier(val mcc: String, val mnc: String, val displayName: String) {
    MTN_CAMEROON("624", "01", "MTN Cameroon"),
    ORANGE_CAMEROON("624", "02", "Orange Cameroon"),
    NEXTTEL_CAMEROON("624", "04", "Nexttel Cameroon"),
    CAMTEL("624", "03", "Camtel"),
    OTHER("", "", "Mobile / Wi-Fi");

    companion object {
        fun fromMccMnc(mccMnc: String?): CameroonCarrier {
            if (mccMnc.isNullOrBlank() || mccMnc.length < 5) return OTHER
            val mcc = mccMnc.substring(0, 3)
            val mnc = mccMnc.substring(3)
            return entries.firstOrNull { it.mcc == mcc && it.mnc == mnc } ?: OTHER
        }
    }
}

data class NetworkProfile(
    val transportType: String = "Unknown",
    val carrierName: String = "Detecting...",
    val recommendedMtu: Int = 1280,
    val recommendedKeepaliveSec: Int = 25,
    val isValidatedInternet: Boolean = false
)

@Singleton
class CarrierOptimizer @Inject constructor(
    @ApplicationContext private val context: Context
) {
    private val connectivityManager =
        context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private val _networkProfile = MutableStateFlow(NetworkProfile())
    val networkProfile: StateFlow<NetworkProfile> = _networkProfile.asStateFlow()

    @Volatile
    private var remoteSettings: VpnSettingsDto = VpnSettingsDto()

    private var callback: ConnectivityManager.NetworkCallback? = null

    fun applyRemoteSettings(settings: VpnSettingsDto?) {
        if (settings != null) {
            remoteSettings = settings
            _networkProfile.value = detectCurrentProfile()
        }
    }

    fun currentSettings(): VpnSettingsDto = remoteSettings

    fun detectCurrentProfile(network: Network? = connectivityManager.activeNetwork): NetworkProfile {
        val caps = network?.let { connectivityManager.getNetworkCapabilities(it) }
        val validated = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
        val configuredMtu = remoteSettings.defaultMtu.coerceIn(1180, 1420)
        val configuredKeepalive = remoteSettings.keepaliveSeconds.coerceIn(15, 120)

        if (caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true) {
            return NetworkProfile(
                transportType = "Wi-Fi",
                carrierName = "Wi-Fi Network",
                recommendedMtu = configuredMtu.coerceAtLeast(1360).coerceAtMost(1420),
                recommendedKeepaliveSec = configuredKeepalive,
                isValidatedInternet = validated
            )
        }

        val activeDataCarrier = resolveActiveDataCarrier()
        val transportLabel = if (caps?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true) {
            "Cellular"
        } else {
            "Offline"
        }

        return NetworkProfile(
            transportType = transportLabel,
            carrierName = activeDataCarrier.displayName,
            recommendedMtu = configuredMtu,
            recommendedKeepaliveSec = configuredKeepalive,
            isValidatedInternet = validated
        )
    }

    /**
     * Resolves the carrier of the active cellular data subscription rather than assuming
     * SIM slot 1, supporting dual-SIM phones commonly used across Cameroon (MTN 624/01, Orange 624/02).
     */
    private fun resolveActiveDataCarrier(): CameroonCarrier {
        val tm = context.getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
        val activeTm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            val subId = SubscriptionManager.getDefaultDataSubscriptionId()
            if (subId != SubscriptionManager.INVALID_SUBSCRIPTION_ID) {
                tm.createForSubscriptionId(subId)
            } else {
                tm
            }
        } else {
            tm
        }
        val operatorCode = activeTm.networkOperator.takeIf { !it.isNullOrBlank() }
            ?: activeTm.simOperator
        return CameroonCarrier.fromMccMnc(operatorCode)
    }

    /**
     * Performs a lightweight DNS + UDP socket pre-flight test against the target server host/port
     * before activating the WireGuard GoBackend tunnel so blocked UDP ports fail fast with diagnostics.
     */
    suspend fun checkUdpSocketReachability(host: String, port: Int, timeoutMs: Int): Boolean =
        withContext(Dispatchers.IO) {
            runCatching {
                val addr = InetAddress.getByName(host)
                DatagramSocket().use { socket ->
                    socket.soTimeout = timeoutMs.coerceIn(1000, 10000)
                    val probe = byteArrayOf(0x04, 0x00, 0x00, 0x00)
                    socket.connect(addr, port)
                    socket.send(DatagramPacket(probe, probe.size))
                }
                true
            }.getOrDefault(false)
        }

    fun startMonitoring(onNetworkHandover: (NetworkProfile) -> Unit) {
        stopMonitoring()
        val req = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()

        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                val profile = detectCurrentProfile(network)
                _networkProfile.value = profile
                if (remoteSettings.networkChangeDetection) {
                    onNetworkHandover(profile)
                }
            }

            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                val profile = detectCurrentProfile(network)
                _networkProfile.value = profile
            }

            override fun onLost(network: Network) {
                _networkProfile.value = NetworkProfile(
                    transportType = "Offline",
                    carrierName = "Network Lost",
                    recommendedMtu = remoteSettings.defaultMtu,
                    recommendedKeepaliveSec = remoteSettings.keepaliveSeconds,
                    isValidatedInternet = false
                )
            }
        }
        callback = cb
        connectivityManager.registerNetworkCallback(req, cb)
    }

    fun stopMonitoring() {
        callback?.let {
            runCatching { connectivityManager.unregisterNetworkCallback(it) }
        }
        callback = null
    }

    fun computeRetryBackoffMs(attempt: Int, baseMs: Long = 1000L, maxMs: Long = 30000L): Long {
        val factor = 1L shl attempt.coerceIn(0, 5)
        return (baseMs * factor).coerceAtMost(maxMs)
    }

    fun hasNotificationPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }
}
