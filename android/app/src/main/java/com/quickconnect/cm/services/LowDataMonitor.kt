package com.quickconnect.cm.services

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import javax.inject.Inject
import javax.inject.Singleton

data class DataBudgetState(
    val controlPlaneBytes: Long = 0L,
    val tunnelRxBytes: Long = 0L,
    val tunnelTxBytes: Long = 0L,
    val budgetThresholdBytes: Long = 50L * 1024L * 1024L,
    val warningTriggered: Boolean = false
) {
    val totalVpnBytes: Long get() = tunnelRxBytes + tunnelTxBytes
}

@Singleton
class LowDataMonitor @Inject constructor() {
    private val _budget = MutableStateFlow(DataBudgetState())
    val budget: StateFlow<DataBudgetState> = _budget.asStateFlow()

    fun recordControlPlaneBytes(bytes: Long) {
        val current = _budget.value
        _budget.value = current.copy(controlPlaneBytes = current.controlPlaneBytes + bytes)
    }

    /**
     * Tracks tunnel usage against the configurable 50 MB mobile budget.
     * Never silently terminates an active VPN session when threshold is exceeded; emits a warning state instead.
     */
    fun updateTunnelBytes(rxBytes: Long, txBytes: Long) {
        val current = _budget.value
        val total = rxBytes + txBytes + current.controlPlaneBytes
        _budget.value = current.copy(
            tunnelRxBytes = rxBytes,
            tunnelTxBytes = txBytes,
            warningTriggered = total >= current.budgetThresholdBytes
        )
    }

    fun setBudgetMegabytes(mb: Long) {
        _budget.value = _budget.value.copy(
            budgetThresholdBytes = mb.coerceAtLeast(1L) * 1024L * 1024L
        )
    }
}
