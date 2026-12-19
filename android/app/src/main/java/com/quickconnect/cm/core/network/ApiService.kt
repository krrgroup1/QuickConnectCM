package com.quickconnect.cm.core.network

import kotlinx.serialization.Serializable
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Path

@Serializable
data class RegisterRequest(
    val email: String,
    val password: String,
    val displayName: String,
    val deviceFingerprint: String,
    val deviceModel: String,
    val androidSdk: Int,
    val appVersion: String
)

@Serializable
data class LoginRequest(
    val email: String,
    val password: String,
    val deviceFingerprint: String? = null
)

@Serializable
data class RefreshRequest(val refreshToken: String)

@Serializable
data class ForgotPasswordRequest(val email: String)

@Serializable
data class ResetPasswordRequest(val token: String, val newPassword: String)

@Serializable
data class AuthResponse(
    val userId: String? = null,
    val email: String? = null,
    val role: String? = null,
    val accessToken: String,
    val refreshToken: String
)

@Serializable
data class GenericOkResponse(val ok: Boolean = true, val message: String? = null)

@Serializable
data class UserProfileDto(
    val id: String,
    val email: String,
    val role: String,
    val accountStatus: String,
    val emailVerified: Boolean,
    val displayName: String? = null,
    val carrierHint: String? = null,
    val preferredLanguage: String? = null
)

@Serializable
data class UserProfileResponse(val profile: UserProfileDto? = null)

@Serializable
data class DeviceRegisterRequest(
    val deviceFingerprint: String,
    val deviceModel: String,
    val androidSdk: Int,
    val appVersion: String,
    val lastCarrier: String? = null
)

@Serializable
data class DeviceDto(
    val id: String,
    val deviceFingerprint: String,
    val deviceModel: String,
    val androidSdk: Int,
    val appVersion: String,
    val lastCarrier: String? = null
)

@Serializable
data class DeviceResponse(val device: DeviceDto)

@Serializable
data class DevicesListResponse(val devices: List<DeviceDto>)

@Serializable
data class PeerAllocationRequest(
    val serverId: String,
    val deviceFingerprint: String,
    val clientPublicKey: String,
    val dataSaverEnabled: Boolean = true
)

@Serializable
data class PeerServerInfo(
    val id: String,
    val name: String,
    val tier: String,
    val endpointHost: String,
    val udpPort: Int,
    val publicKey: String
)

@Serializable
data class PeerAllocationResponse(
    val peerId: String,
    val assignedIp: String,
    val vpsAgentSynced: Boolean = false,
    val vpsAgentMessage: String? = null,
    val dataSaverApplied: Boolean = false,
    val adblockDnsApplied: Boolean = false,
    val server: PeerServerInfo,
    val tunnelConfig: String
)

@Serializable
data class ServerItemDto(
    val id: String,
    val name: String,
    val tier: String,
    val endpointHost: String,
    val udpPort: Int,
    val publicKey: String,
    val capacity: Int,
    val bandwidthPolicyMbps: Int,
    val status: String,
    val country: String,
    val countryCode: String,
    val city: String
)

@Serializable
data class ServersResponse(val servers: List<ServerItemDto>)

@Serializable
data class SingleServerResponse(val server: ServerItemDto)

@Serializable
data class ServerHealthDto(
    val id: String,
    val serverId: String,
    val reachable: Boolean,
    val latencyMs: Int,
    val probeMessage: String? = null,
    val checkedAt: String
)

@Serializable
data class ServerHealthResponse(val healthChecks: List<ServerHealthDto>)

@Serializable
data class TrialStatusDto(
    val id: String? = null,
    val status: String,
    val activatedAt: String? = null,
    val expiresAt: String,
    val daysRemaining: Int = 14,
    val active: Boolean = true
)

@Serializable
data class TrialStatusResponse(val trial: TrialStatusDto? = null)

@Serializable
data class SubscriptionPlanDto(
    val id: String,
    val code: String,
    val name: String,
    val priceXaf: Int,
    val currency: String,
    val durationDays: Int,
    val dataQuotaGb: Int,
    val maxDevices: Int,
    val bandwidthLimitMbps: Int,
    val priorityRouting: Boolean = false,
    val active: Boolean = true
)

@Serializable
data class PlansResponse(val plans: List<SubscriptionPlanDto>)

@Serializable
data class ActiveSubscriptionDto(
    val id: String,
    val status: String,
    val startsAt: String,
    val expiresAt: String,
    val planCode: String,
    val planName: String
)

@Serializable
data class UserSubscriptionResponse(
    val activeSubscription: ActiveSubscriptionDto? = null,
    val trial: TrialStatusDto? = null
)

@Serializable
data class PaymentInitiateRequest(val planId: String, val providerId: String)

@Serializable
data class PaymentDto(
    val id: String,
    val planId: String,
    val providerId: String,
    val amount: Int,
    val currency: String,
    val status: String,
    val providerReference: String
)

@Serializable
data class PaymentResponse(val payment: PaymentDto, val message: String? = null)

@Serializable
data class DiagnosticsRequest(
    val serverId: String? = null,
    val carrier: String,
    val networkType: String,
    val dnsLeakDetected: Boolean,
    val ipv6LeakDetected: Boolean,
    val handshakeOk: Boolean,
    val latencyMs: Int,
    val summary: String
)

@Serializable
data class DiagnosticReceiptDto(val id: String, val status: String)

@Serializable
data class DiagnosticsResponse(val diagnostic: DiagnosticReceiptDto)

@Serializable
data class AppSettingsDto(
    val apiBaseUrl: String,
    val trialDurationDays: Int,
    val minTrialEligibilityMb: Int,
    val dataWarningThresholdMb: Int,
    val maintenanceMode: Boolean,
    val minAndroidVersion: String
)

@Serializable
data class VpnSettingsDto(
    val defaultMtu: Int = 1280,
    val keepaliveSeconds: Int = 25,
    val handshakeTimeoutMs: Int = 10000,
    val healthCheckTimeoutMs: Int = 3000,
    val maxRetries: Int = 3,
    val allowAltUdp443: Boolean = false,
    val endpointSelectionPolicy: String = "lowest_latency",
    val autoFailoverEnabled: Boolean = true,
    val connectionTimeoutMs: Int = 12000,
    val maxReconnectAttempts: Int = 5,
    val networkChangeDetection: Boolean = true,
    val udpConnectivityCheck: Boolean = true,
    val dataSaverDefaultEnabled: Boolean = true,
    val saverKeepaliveSeconds: Int = 60,
    val saverMtu: Int = 1280
)

@Serializable
data class DnsSettingsDto(
    val primaryDns: String = "1.1.1.1",
    val secondaryDns: String = "9.9.9.9",
    val dohEnabled: Boolean = true,
    val blockAdsTrackersEnabled: Boolean = true,
    val adblockDnsPrimary: String = "94.140.14.14",
    val adblockDnsSecondary: String = "94.140.15.15"
)

@Serializable
data class CarrierSettingDto(
    val id: String,
    val carrierName: String,
    val mccMnc: String? = null,
    val recommendedMtu: Int = 1280,
    val keepaliveSeconds: Int = 25,
    val apnHint: String? = null,
    val enabled: Boolean = true
)

@Serializable
data class AppConfigResponse(
    val appSettings: AppSettingsDto? = null,
    val vpnSettings: VpnSettingsDto? = null,
    val dnsSettings: DnsSettingsDto? = null,
    val carriers: List<CarrierSettingDto> = emptyList()
)

@Serializable
data class IpCheckResponse(val observedIp: String, val timestamp: String)

@Serializable
data class UsageSummaryDto(
    val allowanceGb: Double = 0.0,
    val bonusDataGb: Double = 0.0,
    val rolloverGb: Double = 0.0,
    val usedBytesTotal: Long = 0L,
    val usedBytesUpload: Long = 0L,
    val usedBytesDownload: Long = 0L,
    val usedMb: Double = 0.0,
    val usedGb: Double = 0.0,
    val remainingGb: Double = 0.0,
    val percentUsed: Double = 0.0,
    val unlimitedData: Boolean = false,
    val throttled: Boolean = false,
    val throttleLimitMbps: Int = 0,
    val quotaEnforcementMode: String = "hard_cap",
    val quotaExceeded: Boolean = false,
    val lastSyncedAt: String? = null
)

@Serializable
data class UsageSummaryResponse(
    val summary: UsageSummaryDto,
    val addons: List<DataAddonDto> = emptyList()
)

@Serializable
data class UsageReportRequest(
    val peerId: String,
    val rawRxBytes: Long? = null,
    val rawTxBytes: Long? = null,
    val idempotencyKey: String? = null
)

@Serializable
data class UsageReportResponse(
    val ok: Boolean = true,
    val deltaTotalBytes: Long = 0L,
    val summary: UsageSummaryDto? = null
)

@Serializable
data class DataAddonDto(
    val id: String,
    val code: String,
    val name: String,
    val description: String = "",
    val extraDataGb: Int,
    val priceXaf: Int,
    val validityDays: Int = 30
)

@Serializable
data class PaymentMethodDto(
    val id: String,
    val name: String,
    val providerCode: String,
    val accountHolderName: String = "",
    val registeredNumber: String = "",
    val instructions: String = "",
    val referenceRequirements: String = "",
    val enabled: Boolean = true
)

@Serializable
data class BillingCatalogResponse(
    val plans: List<SubscriptionPlanDto> = emptyList(),
    val paymentMethods: List<PaymentMethodDto> = emptyList()
)

@Serializable
data class VpnEntitlementDto(
    val status: String = "disabled",
    val sourceType: String = "none",
    val bandwidthLimitMbps: Int = 0,
    val dataQuotaGb: Int = 0,
    val maxDevices: Int = 1,
    val maxConnections: Int = 1,
    val unlimitedData: Boolean = false,
    val throttled: Boolean = false,
    val throttleLimitMbps: Int = 0,
    val expiresAt: String? = null
)

@Serializable
data class BillingMeResponse(
    val entitlement: VpnEntitlementDto? = null,
    val activeSubscription: ActiveSubscriptionDto? = null,
    val trial: TrialStatusDto? = null,
    val usageSummary: UsageSummaryDto? = null,
    val addons: List<DataAddonDto> = emptyList()
)

@Serializable
data class ManualPaymentSubmitRequest(
    val planId: String,
    val paymentMethodId: String,
    val amount: Int,
    val currency: String = "XAF",
    val transactionReference: String,
    val senderNumber: String = "",
    val paymentDate: String,
    val userNotes: String = ""
)

@Serializable
data class AddonTopUpRequest(
    val transactionReference: String,
    val notes: String = ""
)

interface QuickConnectApiService {
    @POST("/api/v1/auth/register")
    suspend fun register(@Body request: RegisterRequest): AuthResponse

    @POST("/api/v1/auth/login")
    suspend fun login(@Body request: LoginRequest): AuthResponse

    @POST("/api/v1/auth/refresh")
    suspend fun refreshToken(@Body request: RefreshRequest): AuthResponse

    @POST("/api/v1/auth/logout")
    suspend fun logout(@Header("Authorization") bearer: String): GenericOkResponse

    @POST("/api/v1/auth/forgot-password")
    suspend fun forgotPassword(@Body request: ForgotPasswordRequest): GenericOkResponse

    @POST("/api/v1/auth/reset-password")
    suspend fun resetPassword(@Body request: ResetPasswordRequest): GenericOkResponse

    @GET("/api/v1/user/profile")
    suspend fun getUserProfile(@Header("Authorization") bearer: String): UserProfileResponse

    @GET("/api/v1/user/subscription")
    suspend fun getUserSubscription(@Header("Authorization") bearer: String): UserSubscriptionResponse

    @GET("/api/v1/billing/catalog")
    suspend fun getBillingCatalog(): BillingCatalogResponse

    @GET("/api/v1/billing/me")
    suspend fun getBillingMe(@Header("Authorization") bearer: String): BillingMeResponse

    @POST("/api/v1/billing/payments/manual")
    suspend fun submitManualPayment(
        @Header("Authorization") bearer: String,
        @Body request: ManualPaymentSubmitRequest
    ): GenericOkResponse

    @GET("/api/v1/usage/summary")
    suspend fun getUsageSummary(@Header("Authorization") bearer: String): UsageSummaryResponse

    @POST("/api/v1/usage/report")
    suspend fun reportUsage(
        @Header("Authorization") bearer: String,
        @Body request: UsageReportRequest
    ): UsageReportResponse

    @POST("/api/v1/billing/addons/{addonId}/request")
    suspend fun requestAddonTopUp(
        @Header("Authorization") bearer: String,
        @Path("addonId") addonId: String,
        @Body request: AddonTopUpRequest
    ): GenericOkResponse

    @POST("/api/v1/devices/register")
    suspend fun registerDevice(
        @Header("Authorization") bearer: String,
        @Body request: DeviceRegisterRequest
    ): DeviceResponse

    @GET("/api/v1/devices")
    suspend fun getDevices(@Header("Authorization") bearer: String): DevicesListResponse

    @DELETE("/api/v1/devices/{deviceId}")
    suspend fun revokeDevice(
        @Header("Authorization") bearer: String,
        @Path("deviceId") deviceId: String
    ): GenericOkResponse

    @GET("/api/v1/servers")
    suspend fun getServers(@Header("Authorization") bearer: String): ServersResponse

    @GET("/api/v1/servers/{serverId}")
    suspend fun getServer(
        @Header("Authorization") bearer: String,
        @Path("serverId") serverId: String
    ): SingleServerResponse

    @GET("/api/v1/servers/health")
    suspend fun getServersHealth(): ServerHealthResponse

    @POST("/api/v1/peer")
    suspend fun allocatePeer(
        @Header("Authorization") bearer: String,
        @Body request: PeerAllocationRequest
    ): PeerAllocationResponse

    @DELETE("/api/v1/peer/{peerId}")
    suspend fun revokePeer(
        @Header("Authorization") bearer: String,
        @Path("peerId") peerId: String
    ): GenericOkResponse

    @GET("/api/v1/trial/status")
    suspend fun getTrialStatus(@Header("Authorization") bearer: String): TrialStatusResponse

    @POST("/api/v1/trial/activate")
    suspend fun activateTrial(
        @Header("Authorization") bearer: String,
        @Body body: Map<String, String>
    ): TrialStatusResponse

    @GET("/api/v1/subscriptions/plans")
    suspend fun getSubscriptionPlans(): PlansResponse

    @POST("/api/v1/payments/initiate")
    suspend fun initiatePayment(
        @Header("Authorization") bearer: String,
        @Body request: PaymentInitiateRequest
    ): PaymentResponse

    @GET("/api/v1/payments/{paymentId}")
    suspend fun getPaymentStatus(
        @Header("Authorization") bearer: String,
        @Path("paymentId") paymentId: String
    ): PaymentResponse

    @POST("/api/v1/diagnostics")
    suspend fun submitDiagnostics(
        @Header("Authorization") bearer: String,
        @Body request: DiagnosticsRequest
    ): DiagnosticsResponse

    @GET("/api/v1/app/config")
    suspend fun getAppConfig(): AppConfigResponse

    @GET("/api/v1/ip-check")
    suspend fun checkPublicIp(): IpCheckResponse
}
