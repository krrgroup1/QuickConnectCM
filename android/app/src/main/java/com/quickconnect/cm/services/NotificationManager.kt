package com.quickconnect.cm.services

import android.app.NotificationChannel
import android.app.NotificationManager as AndroidNotificationManager
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat
import com.quickconnect.cm.vpn.CarrierOptimizer
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class NotificationManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val carrierOptimizer: CarrierOptimizer
) {
    private val alertChannelId = "quickconnect_alerts"

    fun ensureChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(AndroidNotificationManager::class.java)
            val alertChannel = NotificationChannel(
                alertChannelId,
                "QuickConnect CM Alerts",
                AndroidNotificationManager.IMPORTANCE_DEFAULT
            )
            manager.createNotificationChannel(alertChannel)
        }
    }

    fun notifyDataThresholdWarning(usedMb: Long, thresholdMb: Long) {
        if (!carrierOptimizer.hasNotificationPermission()) return
        ensureChannels()
        val manager = context.getSystemService(AndroidNotificationManager::class.java)
        val notification = NotificationCompat.Builder(context, alertChannelId)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("QuickConnect CM Data Budget Notice")
            .setContentText("Session usage reached $usedMb MB (threshold $thresholdMb MB). Tunnel stays active.")
            .setAutoCancel(true)
            .build()
        manager.notify(2002, notification)
    }
}
