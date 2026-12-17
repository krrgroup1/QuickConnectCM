package com.quickconnect.cm.vpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.VpnService
import android.os.Build
import androidx.core.app.NotificationCompat
import com.quickconnect.cm.MainActivity
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import javax.inject.Inject

@AndroidEntryPoint
class QuickConnectVpnService : VpnService() {

    @Inject lateinit var wireGuardManager: WireGuardManager
    @Inject lateinit var carrierOptimizer: CarrierOptimizer
    @Inject lateinit var tunnelController: TunnelController

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val channelId = "quickconnect_vpn_status"
    private val notificationId = 1001

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startForeground(notificationId, buildNotification("Initializing encrypted tunnel..."))

        carrierOptimizer.startMonitoring { profile ->
            val currentState = wireGuardManager.telemetry.value.state
            if (currentState == VpnConnectionState.CONNECTED || currentState == VpnConnectionState.RECONNECTING) {
                updateNotification("Connected via ${profile.carrierName} (${profile.transportType})")
            }
        }

        scope.launch(Dispatchers.IO) {
            var tick = 0
            while (isActive) {
                delay(5000)
                runCatching { wireGuardManager.refreshStatistics() }
                tick += 1
                if (tick % 3 == 0) {
                    runCatching { tunnelController.syncUsageCheckpoint() }
                }
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_DISCONNECT) {
            scope.launch {
                runCatching { wireGuardManager.disconnect() }
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
            return START_NOT_STICKY
        }
        return START_STICKY
    }

    override fun onRevoke() {
        scope.launch {
            runCatching { wireGuardManager.disconnect() }
            stopSelf()
        }
        super.onRevoke()
    }

    override fun onDestroy() {
        carrierOptimizer.stopMonitoring()
        scope.cancel()
        super.onDestroy()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                channelId,
                "QuickConnect CM VPN Tunnel",
                NotificationManager.IMPORTANCE_LOW
            )
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    private fun updateNotification(statusText: String) {
        if (!carrierOptimizer.hasNotificationPermission()) return
        val nm = getSystemService(NotificationManager::class.java)
        nm.notify(notificationId, buildNotification(statusText))
    }

    private fun buildNotification(statusText: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE
        )
        val disconnectIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, QuickConnectVpnService::class.java).apply { action = ACTION_DISCONNECT },
            PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, channelId)
            .setContentTitle("QuickConnect CM")
            .setContentText(statusText)
            .setSmallIcon(android.R.drawable.ic_lock_lock)
            .setContentIntent(openIntent)
            .setOngoing(true)
            .addAction(0, "Disconnect", disconnectIntent)
            .build()
    }

    companion object {
        const val ACTION_DISCONNECT = "com.quickconnect.cm.ACTION_DISCONNECT"
    }
}

class BootReconnectReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
            // Reconnect only occurs when user enabled reconnect-on-boot AND Android VpnService.prepare(context) == null
            if (VpnService.prepare(context) == null) {
                // Deferred WorkManager job can inspect user preference and restore tunnel if enabled
            }
        }
    }
}
