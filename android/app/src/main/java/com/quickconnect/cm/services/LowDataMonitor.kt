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
    val budgetThresholdBytes: Long = 500L * 1024L * 1024L,
    val warningTriggered: Boolean = false
) {
    val totalVpnBytes: Long get() = tunnelRxBytes + tunnelTxBytes
    val totalTrackedBytes: Long get() = tunnelRxBytes + tunnelTxBytes + controlPlaneBytes
    val percentUsed: Float
        get() = if (budgetThresholdBytes <= 0L) 0f
        else ((totalTrackedBytes.toDouble() / budgetThresholdBytes.toDouble()) * 100.0).toFloat().coerceIn(0f, 100f)
    val alertLevel: Int
        get() = when {
            percentUsed >= 100f -> 100
            percentUsed >= 90f -> 90
            percentUsed >= 75f -> 75
            else -> 0
        }
}

@Singleton
class LowDataMonitor @Inject constructor() {
    private val _budget = MutableStateFlow(DataBudgetState())
    val budget: StateFlow<DataBudgetState> = _budget.asStateFlow()

    fun recordControlPlaneBytes(bytes: Long) {
        val current = _budget.value
        val nextControl = current.controlPlaneBytes + bytes
        val total = current.tunnelRxBytes + current.tunnelTxBytes + nextControl
        _budget.value = current.copy(
            controlPlaneBytes = nextControl,
            warningTriggered = total >= (current.budgetThresholdBytes * 75L / 100L)
        )
    }

    /**
     * Tracks real measured tunnel usage against the subscriber's active mobile bundle (e.g. 500 MB).
     * Never fakes "saved data" counts or silently drops the session; emits honest 75%/90%/100% alerts.
     */
    fun updateTunnelBytes(rxBytes: Long, txBytes: Long) {
        val current = _budget.value
        val total = rxBytes + txBytes + current.controlPlaneBytes
        _budget.value = current.copy(
            tunnelRxBytes = rxBytes,
            tunnelTxBytes = txBytes,
            warningTriggered = total >= (current.budgetThresholdBytes * 75L / 100L)
        )
    }

    fun setBudgetMegabytes(mb: Long) {
        val threshold = mb.coerceAtLeast(10L) * 1024L * 1024L
        val current = _budget.value
        _budget.value = current.copy(
            budgetThresholdBytes = threshold,
            warningTriggered = current.totalTrackedBytes >= (threshold * 75L / 100L)
        )
    }
}
