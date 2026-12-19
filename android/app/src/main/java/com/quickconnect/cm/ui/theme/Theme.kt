package com.quickconnect.cm.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// Primary QC VPN crisp light device palette
val QcBackgroundWhite = Color(0xFFFFFFFF)
val QcSurfaceCard = Color(0xFFFFFFFF)
val QcSurfaceSubtle = Color(0xFFF8FAFC)
val QcBorderDark = Color(0xFF1E293B)
val QcBorderSoft = Color(0xFFCBD5E1)
val QcTextPrimary = Color(0xFF0F172A)
val QcTextMuted = Color(0xFF64748B)
val QcBlue = Color(0xFF1D4ED8)
val QcBlueDark = Color(0xFF1E3A8A)
val QcGreen = Color(0xFF16A34A)
val QcGreenRing = Color(0xFF22C55E)
val QcAmber = Color(0xFFF59E0B)
val QcRed = Color(0xFFDC2626)
val QcNoticeBlue = Color(0xFF5E83A8)

// Compatibility aliases retained for existing Android screens/dialogs
val ObsidianBackground = QcBackgroundWhite
val CharcoalSurface = QcSurfaceSubtle
val CharcoalBorder = QcBorderSoft
val QuickConnectOrange = QcBlue
val ConnectedGreen = QcGreen
val ErrorCrimson = QcRed
val MutedGrey = QcTextMuted

private val QcVpnColorScheme = lightColorScheme(
    primary = QcBlue,
    onPrimary = Color.White,
    secondary = QcGreen,
    onSecondary = Color.White,
    background = QcBackgroundWhite,
    onBackground = QcTextPrimary,
    surface = QcSurfaceCard,
    onSurface = QcTextPrimary,
    surfaceVariant = QcSurfaceSubtle,
    onSurfaceVariant = QcTextMuted,
    error = QcRed
)

@Composable
fun QuickConnectTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = QcVpnColorScheme,
        content = content
    )
}
