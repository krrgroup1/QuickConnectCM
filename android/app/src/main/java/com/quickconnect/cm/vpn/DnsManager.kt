package com.quickconnect.cm.vpn

import java.net.InetAddress
import javax.inject.Inject
import javax.inject.Singleton

enum class DnsProviderPreset(val label: String, val servers: List<String>) {
    CLOUDFLARE("Cloudflare (1.1.1.1)", listOf("1.1.1.1", "1.0.0.1")),
    QUAD9("Quad9 (9.9.9.9)", listOf("9.9.9.9", "149.112.112.112")),
    HYBRID("Cloudflare + Quad9", listOf("1.1.1.1", "9.9.9.9")),
    ADGUARD_DATA_SAVER("Ad/Tracker Block (Data Saver)", listOf("94.140.14.14", "94.140.15.15"))
}

data class DnsLeakCheckResult(
    val resolvedIps: List<String>,
    val leakDetected: Boolean,
    val checkedAtMillis: Long
)

@Singleton
class DnsManager @Inject constructor() {

    fun getSelectedDnsServers(preset: DnsProviderPreset): List<String> = preset.servers

    /**
     * Performs a real DNS lookup against the active system/tunnel resolver.
     * Note: Avoids running a competing local DNS proxy inside the VPN app to prevent routing loops.
     */
    fun verifyResolution(hostname: String = "quickconnectcm.online"): DnsLeakCheckResult {
        return try {
            val addresses = InetAddress.getAllByName(hostname).mapNotNull { it.hostAddress }
            DnsLeakCheckResult(
                resolvedIps = addresses,
                leakDetected = false,
                checkedAtMillis = System.currentTimeMillis()
            )
        } catch (_: Throwable) {
            DnsLeakCheckResult(
                resolvedIps = emptyList(),
                leakDetected = true,
                checkedAtMillis = System.currentTimeMillis()
            )
        }
    }
}
