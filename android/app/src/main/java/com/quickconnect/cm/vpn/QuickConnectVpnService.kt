package com.quickconnect.cm.vpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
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
import kotlinx.coroutines.flow.collectLatest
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
    @Volatile private var isStoppingFromService = false

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startForegroundWithType(buildNotification("Initializing encrypted tunnel..."))

        carrierOptimizer.startMonitoring { profile ->
            val current = wireGuardManager.telemetry.value
            if (current.state == VpnConnectionState.CONNECTED && current.isTunnelVerified) {
                val srv = current.serverName ?: "QC VPN"
                updateNotification("Secured · $srv (${profile.carrierName})")
            }
        }

        scope.launch {
            wireGuardManager.telemetry.collectLatest { telemetry ->
                val text = when {
                    telemetry.state == VpnConnectionState.CONNECTED && telemetry.isTunnelVerified -> {
                        val srv = telemetry.serverName ?: "QC VPN"
                        val rxMb = telemetry.bytesRx.toDouble() / (1024.0 * 1024.0)
                        val txMb = telemetry.bytesTx.toDouble() / (1024.0 * 1024.0)
                        String.format("Secured · %s · ↓ %.1f MB ↑ %.1f MB", srv, rxMb, txMb)
                    }
                    telemetry.state == VpnConnectionState.CONNECTED -> {
                        "Completing WireGuard handshake (${telemetry.serverName ?: "node"})..."
                    }
                    telemetry.state == VpnConnectionState.CONNECTING -> {
                        "Connecting to ${telemetry.serverName ?: "QC VPN"}..."
                    }
                    telemetry.state == VpnConnectionState.RECONNECTING -> {
                        "Reconnecting encrypted tunnel..."
                    }
                    telemetry.state == VpnConnectionState.DISCONNECTING -> {
                        "Disconnecting..."
                    }
                    telemetry.state == VpnConnectionState.CONNECTION_FAILED -> {
                        telemetry.lastError ?: "Connection failed"
                    }
                    else -> "Tunnel idle"
                }
                updateNotification(text)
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

    private fun startForegroundWithType(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                notificationId,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(notificationId, notification)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_DISCONNECT -> {
                if (!isStoppingFromService) {
                    isStoppingFromService = true
                    scope.launch {
                        runCatching { tunnelController.disconnectAndRevoke(bearerToken = null, skipServiceStop = true) }
                        stopForeground(STOP_FOREGROUND_REMOVE)
                        stopSelf()
                    }
                }
                return START_NOT_STICKY
            }
            ACTION_STOP_SELF -> {
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
        }
        isStoppingFromService = false
        return START_STICKY
    }

    override fun onRevoke() {
        if (!isStoppingFromService) {
            isStoppingFromService = true
            scope.launch {
                runCatching { tunnelController.disconnectAndRevoke(bearerToken = null, skipServiceStop = true) }
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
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
                "QC VPN Tunnel",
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
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_IMMUTABLE
        )
        val disconnectIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, QuickConnectVpnService::class.java).apply { action = ACTION_DISCONNECT },
            PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, channelId)
            .setContentTitle("QC VPN")
            .setContentText(statusText)
            .setSmallIcon(android.R.drawable.ic_lock_lock)
            .setContentIntent(openIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(0, "Disconnect", disconnectIntent)
            .build()
    }

    companion object {
        const val ACTION_DISCONNECT = "com.quickconnect.cm.ACTION_DISCONNECT"
        const val ACTION_STOP_SELF = "com.quickconnect.cm.ACTION_STOP_SELF"
    }
}

class BootReconnectReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
            val prefs = context.getSharedPreferences("qc_vpn_prefs", Context.MODE_PRIVATE)
            val reconnectEnabled = prefs.getBoolean("reconnect_on_boot", false)
            if (reconnectEnabled && VpnService.prepare(context) == null) {
                val launchIntent = Intent(context, MainActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    putExtra("qc_auto_reconnect", true)
                }
                runCatching { context.startActivity(launchIntent) }
            }
        }
    }
}
