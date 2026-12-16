package com.quickconnect.cm.services

import com.quickconnect.cm.core.network.PaymentDto
import com.quickconnect.cm.core.network.PaymentInitiateRequest
import com.quickconnect.cm.core.network.QuickConnectApiService
import com.quickconnect.cm.core.network.SubscriptionPlanDto
import com.quickconnect.cm.core.network.UserSubscriptionResponse
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class SubscriptionManager @Inject constructor(
    private val apiService: QuickConnectApiService
) {
    suspend fun fetchAvailablePlans(): List<SubscriptionPlanDto> {
        return apiService.getSubscriptionPlans().plans
    }

    suspend fun fetchUserEntitlement(bearerToken: String): UserSubscriptionResponse {
        return apiService.getUserSubscription("Bearer $bearerToken")
    }

    /**
     * Initiates a payment transaction with the backend. Entitlements activate exclusively
     * after verified payment-provider webhooks update Neon Cloud PostgreSQL.
     */
    suspend fun initiatePayment(
        bearerToken: String,
        planId: String,
        providerId: String
    ): PaymentDto {
        return apiService.initiatePayment(
            bearer = "Bearer $bearerToken",
            request = PaymentInitiateRequest(planId = planId, providerId = providerId)
        ).payment
    }

    suspend fun checkPaymentStatus(bearerToken: String, paymentId: String): PaymentDto {
        return apiService.getPaymentStatus("Bearer $bearerToken", paymentId).payment
    }
}
