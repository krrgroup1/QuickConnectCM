package com.quickconnect.cm.features.home

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.LockOpen
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.VpnKey
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.quickconnect.cm.core.network.BillingMeResponse
import com.quickconnect.cm.core.network.ServerItemDto
import com.quickconnect.cm.core.network.TrialStatusDto
import com.quickconnect.cm.core.network.UsageSummaryDto
import com.quickconnect.cm.ui.theme.CharcoalBorder
import com.quickconnect.cm.ui.theme.CharcoalSurface
import com.quickconnect.cm.ui.theme.ConnectedGreen
import com.quickconnect.cm.ui.theme.ErrorCrimson
import com.quickconnect.cm.ui.theme.MutedGrey
import com.quickconnect.cm.ui.theme.QuickConnectOrange
import com.quickconnect.cm.vpn.NetworkProfile
import com.quickconnect.cm.vpn.TunnelTelemetry
import com.quickconnect.cm.vpn.VpnConnectionState
import kotlinx.coroutines.delay
import java.util.Locale

@Composable
fun HomeScreen(
    telemetry: TunnelTelemetry,
    networkProfile: NetworkProfile,
    selectedServer: ServerItemDto?,
    trialStatus: TrialStatusDto?,
    billingMe: BillingMeResponse?,
    usageSummary: UsageSummaryDto?,
    signedInEmail: String?,
    statusBanner: String?,
    onToggleConnect: () -> Unit,
    onOpenServers: () -> Unit,
    onRunSpeedTest: () -> Unit,
    onOpenWifiSecurity: () -> Unit,
    onActivateTrial: () -> Unit,
    onOpenUpgrade: () -> Unit,
    onOpenAccount: () -> Unit
) {
    val scroll = rememberScrollState()

    var elapsedSeconds by remember { mutableLongStateOf(0L) }
    LaunchedEffect(telemetry.state, telemetry.connectedSinceMs) {
        if (telemetry.state == VpnConnectionState.CONNECTED && telemetry.connectedSinceMs > 0L) {
            while (true) {
                elapsedSeconds = ((System.currentTimeMillis() - telemetry.connectedSinceMs) / 1000L).coerceAtLeast(0L)
                delay(1000L)
            }
        } else {
            elapsedSeconds = 0L
        }
    }

    val isVerifiedConnected = telemetry.state == VpnConnectionState.CONNECTED && telemetry.isTunnelVerified
    val isConnectingOrSyncing = telemetry.state == VpnConnectionState.CONNECTING ||
        telemetry.state == VpnConnectionState.RECONNECTING ||
        (telemetry.state == VpnConnectionState.CONNECTED && !telemetry.isTunnelVerified)

    val ringPulse = rememberInfiniteTransition(label = "vpn_pulse")
    val pulseScale by ringPulse.animateFloat(
        initialValue = 1f,
        targetValue = if (isConnectingOrSyncing || isVerifiedConnected) 1.07f else 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = if (isConnectingOrSyncing) 700 else 1800),
            repeatMode = RepeatMode.Reverse
        ),
        label = "pulse_scale"
    )

    val indicatorColor by animateColorAsState(
        targetValue = when {
            isVerifiedConnected -> ConnectedGreen
            telemetry.state == VpnConnectionState.CONNECTION_FAILED -> ErrorCrimson
            isConnectingOrSyncing -> QuickConnectOrange
            else -> Color(0xFF1F2733)
        },
        label = "padlock_color"
    )

    val stateLabel = when {
        isVerifiedConnected -> "PROTECTED · TAP TO STOP"
        telemetry.state == VpnConnectionState.CONNECTED -> "VERIFYING HANDSHAKE..."
        telemetry.state == VpnConnectionState.CONNECTING -> "CONNECTING..."
        telemetry.state == VpnConnectionState.RECONNECTING -> "RECONNECTING..."
        telemetry.state == VpnConnectionState.DISCONNECTING -> "DISCONNECTING..."
        telemetry.state == VpnConnectionState.CONNECTION_FAILED -> "FAILED · RETRY"
        else -> if (signedInEmail == null) "SIGN IN TO CONNECT" else "TAP TO CONNECT"
    }

    val entitlementStatus = billingMe?.entitlement?.status?.uppercase()
        ?: if (signedInEmail == null) "SIGNED OUT" else "CHECKING..."

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(scroll)
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        // Header with Account Status Pill
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Icons.Rounded.Shield, contentDescription = null, tint = QuickConnectOrange)
                Column {
                    Text(
                        text = "QuickConnect CM",
                        style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold)
                    )
                    Text(
                        text = signedInEmail ?: "Tap account to sign in",
                        color = MutedGrey,
                        fontSize = 11.sp
                    )
                }
            }
            Surface(
                color = CharcoalSurface,
                shape = RoundedCornerShape(8.dp),
                border = BorderStroke(1.dp, CharcoalBorder),
                modifier = Modifier.clickable(onClick = onOpenAccount)
            ) {
                Text(
                    text = if (signedInEmail == null) "SIGN IN" else entitlementStatus,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.SemiBold,
                    color = if (entitlementStatus == "ENABLED") ConnectedGreen else QuickConnectOrange
                )
            }
        }

        if (!statusBanner.isNullOrBlank()) {
            Surface(
                color = CharcoalSurface,
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, QuickConnectOrange.copy(alpha = 0.6f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = statusBanner,
                    modifier = Modifier.padding(12.dp),
                    fontSize = 12.sp,
                    color = Color.White
                )
            }
        }

        // Prominent Animated Padlock & Key Security Verification Hero
        Surface(
            color = CharcoalSurface,
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, if (isVerifiedConnected) ConnectedGreen.copy(alpha = 0.6f) else CharcoalBorder),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 22.dp, horizontal = 16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(164.dp)
                        .scale(if (isConnectingOrSyncing || isVerifiedConnected) pulseScale else 1f)
                        .clip(CircleShape)
                        .background(indicatorColor)
                        .clickable(onClick = onToggleConnect),
                    contentAlignment = Alignment.Center
                ) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Icon(
                                imageVector = when {
                                    isVerifiedConnected -> Icons.Rounded.Lock
                                    isConnectingOrSyncing -> Icons.Rounded.VpnKey
                                    else -> Icons.Rounded.LockOpen
                                },
                                contentDescription = "VPN Lock Status",
                                tint = Color.White,
                                modifier = Modifier.size(36.dp)
                            )
                            if (isVerifiedConnected) {
                                Icon(
                                    imageVector = Icons.Rounded.VpnKey,
                                    contentDescription = "WireGuard Key Active",
                                    tint = Color.White.copy(alpha = 0.9f),
                                    modifier = Modifier.size(22.dp)
                                )
                            }
                        }
                        Text(
                            text = stateLabel,
                            color = Color.White,
                            fontWeight = FontWeight.Bold,
                            fontSize = 11.sp
                        )
                        if (elapsedSeconds > 0L) {
                            Text(
                                text = formatDuration(elapsedSeconds),
                                color = Color.White.copy(alpha = 0.9f),
                                fontFamily = FontFamily.Monospace,
                                fontSize = 12.sp
                            )
                        }
                    }
                }

                Text(
                    text = telemetry.lastError ?: telemetry.connectionStatusDetail,
                    color = if (telemetry.lastError != null) ErrorCrimson else if (isVerifiedConnected) ConnectedGreen else MutedGrey,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium
                )
            }
        }

        // Measured 500 GB / Subscription Data Allowance Progress Card
        if (usageSummary != null) {
            val pct = (usageSummary.percentUsed / 100.0).toFloat().coerceIn(0f, 1f)
            Surface(
                color = CharcoalSurface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, CharcoalBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("VPN Service Data Allowance", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                        Text(
                            text = if (usageSummary.unlimitedData) {
                                "UNLIMITED"
                            } else {
                                String.format(Locale.US, "%.2f / %.0f GB", usageSummary.remainingGb, usageSummary.allowanceGb)
                            },
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp,
                            color = if (usageSummary.quotaExceeded) ErrorCrimson else QuickConnectOrange
                        )
                    }
                    if (!usageSummary.unlimitedData) {
                        LinearProgressIndicator(
                            progress = { pct },
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(8.dp)
                                .clip(RoundedCornerShape(4.dp)),
                            color = when {
                                pct >= 0.95f -> ErrorCrimson
                                pct >= 0.75f -> QuickConnectOrange
                                else -> ConnectedGreen
                            },
                            trackColor = Color(0xFF0B0D10)
                        )
                    }
                    Text(
                        text = if (usageSummary.throttled) {
                            "Fair-use speed limit active (${usageSummary.throttleLimitMbps} Mbps). Add-on packs restore full speed."
                        } else {
                            "VPN tunnel allowance metered on gateway. MTN/Orange mobile connectivity is still required unless carrier-sponsored."
                        },
                        color = MutedGrey,
                        fontSize = 11.sp
                    )
                    billingMe?.entitlement?.expiresAt?.let { exp ->
                        Text(
                            text = "Access expires: ${exp.take(10)}",
                            color = MutedGrey,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 11.sp
                        )
                    }
                }
            }
        }

        // Trial or Subscription Upgrade Card
        if (signedInEmail != null) {
            if (trialStatus == null && billingMe?.activeSubscription == null) {
                Surface(
                    color = CharcoalSurface,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, QuickConnectOrange.copy(alpha = 0.5f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("7-DAY FREE TRIAL AVAILABLE", fontWeight = FontWeight.Bold, color = QuickConnectOrange, fontSize = 12.sp)
                        Text("Activate your 7-day trial or choose a 500 GB monthly plan with MTN MoMo / Orange Money.", fontSize = 13.sp)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = onActivateTrial,
                                colors = ButtonDefaults.buttonColors(containerColor = QuickConnectOrange)
                            ) {
                                Text("Start 7-Day Trial", fontSize = 12.sp)
                            }
                            OutlinedButton(onClick = onOpenUpgrade) {
                                Text("View Plans", fontSize = 12.sp, color = Color.White)
                            }
                        }
                    }
                }
            } else if (trialStatus?.status == "active" && trialStatus.active) {
                Surface(
                    color = CharcoalSurface,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, QuickConnectOrange.copy(alpha = 0.5f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("FREE TRIAL ACTIVE", fontWeight = FontWeight.Bold, color = QuickConnectOrange, fontSize = 12.sp)
                        Text("You have ${trialStatus.daysRemaining} days left before automatic expiration.", fontSize = 13.sp)
                        TextButton(onClick = onOpenUpgrade, contentPadding = PaddingValues(0.dp)) {
                            Text("UPGRADE TO 500 GB PLAN", color = QuickConnectOrange, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            } else if (billingMe?.activeSubscription != null) {
                val sub = billingMe.activeSubscription
                Surface(
                    color = CharcoalSurface,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, ConnectedGreen.copy(alpha = 0.4f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text(sub.planName, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            Text("Active · Expires ${sub.expiresAt.take(10)}", color = MutedGrey, fontSize = 12.sp)
                        }
                        TextButton(onClick = onOpenUpgrade) {
                            Text("MANAGE", color = QuickConnectOrange, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }

        // Real-Time Tunnel Telemetry Card
        Surface(
            color = CharcoalSurface,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, CharcoalBorder),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Live WireGuard Telemetry", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                TelemetryRow("Server", selectedServer?.let { "${it.country} - ${it.city}" } ?: "No endpoint selected")
                TelemetryRow("Exit IP", telemetry.publicExitIp ?: "Not connected")
                TelemetryRow("Carrier / Link", "${networkProfile.carrierName} (${networkProfile.transportType})")
                TelemetryRow("MTU / Keepalive", "${networkProfile.recommendedMtu} B / ${networkProfile.recommendedKeepaliveSec}s")
                TelemetryRow("Live Speed (↓ / ↑)", "${formatBps(telemetry.downloadBps)} / ${formatBps(telemetry.uploadBps)}")
                TelemetryRow("Session Traffic", "${formatBytes(telemetry.bytesRx)} ↓ / ${formatBytes(telemetry.bytesTx)} ↑")
            }
        }

        // Server Selector Card
        Surface(
            color = CharcoalSurface,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, CharcoalBorder),
            modifier = Modifier
                .fillMaxWidth()
                .clickable(onClick = onOpenServers)
        ) {
            Row(
                modifier = Modifier.padding(16.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        text = selectedServer?.name ?: "Select WireGuard Server",
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        text = selectedServer?.let { "${it.tier.uppercase()} · ${it.endpointHost}:${it.udpPort}" }
                            ?: "Tap to load online WireGuard servers",
                        color = MutedGrey,
                        fontSize = 12.sp
                    )
                }
                Text("Change", color = QuickConnectOrange, fontWeight = FontWeight.SemiBold)
            }
        }

        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            ActionCard(
                title = "SPEED TEST",
                subtitle = "THROUGHPUT CHECK",
                modifier = Modifier.weight(1f),
                onClick = onRunSpeedTest
            )
            ActionCard(
                title = "DNS & LEAK CHECK",
                subtitle = "VERIFY TUNNEL",
                modifier = Modifier.weight(1f),
                onClick = onOpenWifiSecurity
            )
        }
    }
}

private fun formatDuration(totalSec: Long): String {
    val h = totalSec / 3600
    val m = (totalSec % 3600) / 60
    val s = totalSec % 60
    return String.format(Locale.US, "%02d:%02d:%02d", h, m, s)
}

private fun formatBps(bytesPerSec: Long): String {
    val bits = bytesPerSec * 8.0
    return when {
        bits >= 1_000_000.0 -> String.format(Locale.US, "%.2f Mbps", bits / 1_000_000.0)
        bits >= 1_000.0 -> String.format(Locale.US, "%.0f Kbps", bits / 1_000.0)
        else -> "0 Kbps"
    }
}

private fun formatBytes(bytes: Long): String {
    return when {
        bytes >= 1024L * 1024L * 1024L -> String.format(Locale.US, "%.2f GB", bytes / (1024.0 * 1024.0 * 1024.0))
        bytes >= 1024L * 1024L -> String.format(Locale.US, "%.1f MB", bytes / (1024.0 * 1024.0))
        else -> "${bytes / 1024L} KB"
    }
}

@Composable
private fun TelemetryRow(label: String, value: String) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, color = MutedGrey, fontSize = 12.sp)
        Text(value, fontSize = 12.sp, fontWeight = FontWeight.Medium, fontFamily = FontFamily.Monospace)
    }
}

@Composable
private fun ActionCard(
    title: String,
    subtitle: String,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    Surface(
        color = CharcoalSurface,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, CharcoalBorder),
        modifier = modifier.clickable(onClick = onClick)
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(title, fontWeight = FontWeight.Bold, fontSize = 13.sp)
            Text(subtitle, color = MutedGrey, fontSize = 11.sp)
        }
    }
}
