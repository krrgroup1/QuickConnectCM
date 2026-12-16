package com.quickconnect.cm.vpn

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Coordinates Android ConnectivityManager handover callbacks with TunnelController
 * so MTN Cameroon, Orange Cameroon, and Wi-Fi transitions re-establish the WireGuard
 * socket cleanly without silent disconnects.
 */
@Singleton
class NetworkMonitor @Inject constructor(
    private val carrierOptimizer: CarrierOptimizer,
    private val tunnelController: TunnelController
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    val networkProfile: StateFlow<NetworkProfile> = carrierOptimizer.networkProfile

    fun start() {
        carrierOptimizer.startMonitoring { updatedProfile ->
            if (updatedProfile.isValidatedInternet) {
                scope.launch {
                    tunnelController.handleNetworkHandover(updatedProfile)
                }
            }
        }
    }

    fun stop() {
        carrierOptimizer.stopMonitoring()
    }
}
