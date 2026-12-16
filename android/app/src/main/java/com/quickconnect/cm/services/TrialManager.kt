package com.quickconnect.cm.services

import com.quickconnect.cm.core.network.QuickConnectApiService
import com.quickconnect.cm.core.network.TrialStatusDto
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class TrialManager @Inject constructor(
    private val apiService: QuickConnectApiService
) {
    /**
     * Queries backend-authoritative 14-day trial state. Local clock is never trusted for expiry.
     */
    suspend fun fetchTrialStatus(bearerToken: String): TrialStatusDto? {
        return apiService.getTrialStatus("Bearer $bearerToken").trial
    }

    suspend fun activateTrial(bearerToken: String, deviceFingerprint: String): TrialStatusDto? {
        return apiService.activateTrial(
            "Bearer $bearerToken",
            mapOf("deviceFingerprint" to deviceFingerprint)
        ).trial
    }
}
