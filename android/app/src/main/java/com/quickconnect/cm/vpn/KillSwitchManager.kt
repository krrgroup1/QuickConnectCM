package com.quickconnect.cm.vpn

import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Manages QuickConnect CM's kill-switch policy.
 * On Android, true system-wide traffic blocking outside the tunnel is enforced
 * by Android's Always-On VPN + "Block connections without VPN" setting, paired
 * with WireGuard AllowedIPs = 0.0.0.0/0, ::/0.
 */
@Singleton
class KillSwitchManager @Inject constructor(
    @ApplicationContext private val context: Context
) {
    fun openSystemVpnSettings(): Intent {
        val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            Intent(Settings.ACTION_VPN_SETTINGS)
        } else {
            Intent(Settings.ACTION_SETTINGS)
        }
        return intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }

    fun getKillSwitchGuidance(): String {
        return "To block all non-VPN traffic on Android, open System VPN Settings, select QuickConnect CM, and enable both 'Always-on VPN' and 'Block connections without VPN'."
    }
}
