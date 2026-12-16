package com.quickconnect.cm.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val ObsidianBackground = Color(0xFF0B0D10)
val CharcoalSurface = Color(0xFF14181F)
val CharcoalBorder = Color(0xFF252C37)
val QuickConnectOrange = Color(0xFFF97316)
val ConnectedGreen = Color(0xFF16A34A)
val ErrorCrimson = Color(0xFFDC2626)
val MutedGrey = Color(0xFF94A3B8)

private val QuickConnectColorScheme = darkColorScheme(
    primary = QuickConnectOrange,
    onPrimary = Color.White,
    background = ObsidianBackground,
    onBackground = Color.White,
    surface = CharcoalSurface,
    onSurface = Color.White,
    surfaceVariant = Color(0xFF1B212B),
    onSurfaceVariant = MutedGrey,
    error = ErrorCrimson
)

@Composable
fun QuickConnectTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = QuickConnectColorScheme,
        content = content
    )
}
