package com.quickconnect.cm.services

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import javax.inject.Inject
import javax.inject.Singleton

data class SpeedTestResult(
    val downloadMbps: Double,
    val uploadMbps: Double,
    val pingMs: Long,
    val jitterMs: Long,
    val bytesConsumed: Long,
    val durationMs: Long
)

@Singleton
class SpeedTestManager @Inject constructor(
    private val okHttpClient: OkHttpClient
) {
    /**
     * Runs a low-data speed test bounded by maxBytes (default 512 KB download + 512 KB upload = ~1 MB).
     */
    suspend fun runTest(
        baseUrl: String,
        downloadBytes: Int = 512 * 1024,
        uploadBytes: Int = 512 * 1024
    ): SpeedTestResult = withContext(Dispatchers.IO) {
        val rootOrigin = baseUrl.trimEnd('/').removeSuffix("/api")
        val pings = mutableListOf<Long>()
        repeat(3) {
            val t0 = System.nanoTime()
            val req = Request.Builder().url("$rootOrigin/api/health").get().build()
            okHttpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) error("Health endpoint returned ${resp.code}")
            }
            pings += (System.nanoTime() - t0) / 1_000_000L
        }
        val avgPing = pings.average().toLong()
        val jitter = if (pings.size >= 2) (pings.max() - pings.min()) else 0L

        val totalStart = System.nanoTime()
        val dlStart = System.nanoTime()
        val dlReq = Request.Builder()
            .url("$baseUrl/api/v1/speedtest/download?bytes=$downloadBytes")
            .get()
            .build()
        val downloaded = okHttpClient.newCall(dlReq).execute().use { resp ->
            resp.body?.bytes()?.size ?: 0
        }
        val dlSec = ((System.nanoTime() - dlStart) / 1_000_000_000.0).coerceAtLeast(0.001)
        val dlMbps = (downloaded * 8.0) / (dlSec * 1_000_000.0)

        val ulStart = System.nanoTime()
        val payload = ByteArray(uploadBytes)
        val ulReq = Request.Builder()
            .url("$baseUrl/api/v1/speedtest/upload")
            .post(payload.toRequestBody("application/octet-stream".toMediaType()))
            .build()
        okHttpClient.newCall(ulReq).execute().close()
        val ulSec = ((System.nanoTime() - ulStart) / 1_000_000_000.0).coerceAtLeast(0.001)
        val ulMbps = (uploadBytes * 8.0) / (ulSec * 1_000_000.0)

        val totalDurationMs = (System.nanoTime() - totalStart) / 1_000_000L
        SpeedTestResult(
            downloadMbps = dlMbps,
            uploadMbps = ulMbps,
            pingMs = avgPing,
            jitterMs = jitter,
            bytesConsumed = (downloaded + uploadBytes).toLong(),
            durationMs = totalDurationMs
        )
    }
}
