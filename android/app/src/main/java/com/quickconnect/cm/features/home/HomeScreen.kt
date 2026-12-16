package com.quickconnect.cm.features.home

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.quickconnect.cm.core.network.ServerItemDto
import com.quickconnect.cm.core.network.TrialStatusDto
import com.quickconnect.cm.ui.theme.CharcoalBorder
import com.quickconnect.cm.ui.theme.CharcoalSurface
import com.quickconnect.cm.ui.theme.ConnectedGreen
import com.quickconnect.cm.ui.theme.ErrorCrimson
import com.quickconnect.cm.ui.theme.MutedGrey
import com.quickconnect.cm.ui.theme.QuickConnectOrange
import com.quickconnect.cm.vpn.NetworkProfile
import com.quickconnect.cm.vpn.TunnelTelemetry
import com.quickconnect.cm.vpn.VpnConnectionState

@Composable
fun HomeScreen(
    telemetry: TunnelTelemetry,
    networkProfile: NetworkProfile,
    selectedServer: ServerItemDto?,
    trialStatus: TrialStatusDto?,
    onToggleConnect: () -> Unit,
    onOpenServers: () -> Unit,
    onRunSpeedTest: () -> Unit,
    onOpenWifiSecurity: () -> Unit,
    onOpenUpgrade: () -> Unit
) {
    val scroll = rememberScrollState()
    val stateLabel = when (telemetry.state) {
        VpnConnectionState.DISCONNECTED -> "TAP TO CONNECT"
        VpnConnectionState.CONNECTING -> "CONNECTING"
        VpnConnectionState.CONNECTED -> "CONNECTED"
        VpnConnectionState.RECONNECTING -> "RECONNECTING"
        VpnConnectionState.DISCONNECTING -> "DISCONNECTING"
        VpnConnectionState.CONNECTION_FAILED -> "CONNECTION FAILED"
    }
    val buttonColor = when (telemetry.state) {
        VpnConnectionState.CONNECTED -> ConnectedGreen
        VpnConnectionState.CONNECTION_FAILED -> ErrorCrimson
        else -> QuickConnectOrange
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(scroll)
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "QuickConnect CM",
                style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold)
            )
            Box(
                modifier = Modifier
                    .size(36.dp)
                    .clip(CircleShape)
                    .background(CharcoalSurface),
                contentAlignment = Alignment.Center
            ) {
                Text("K", fontWeight = FontWeight.Bold, color = QuickConnectOrange)
            }
        }

        if (trialStatus?.status == "active" && trialStatus.active) {
            Surface(
                color = CharcoalSurface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, QuickConnectOrange.copy(alpha = 0.5f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("PREMIUM TRIAL ACTIVE", fontWeight = FontWeight.Bold, color = QuickConnectOrange, fontSize = 12.sp)
                    Text("You have ${trialStatus.daysRemaining} days left on your premium trial.", fontSize = 14.sp)
                    TextButton(onClick = onOpenUpgrade, contentPadding = PaddingValues(0.dp)) {
                        Text("UPGRADE", color = QuickConnectOrange, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 12.dp),
            contentAlignment = Alignment.Center
        ) {
            Box(
                modifier = Modifier
                    .size(168.dp)
                    .clip(CircleShape)
                    .background(buttonColor)
                    .clickable(onClick = onToggleConnect),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = stateLabel,
                    color = Color.White,
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp
                )
            }
        }

        Surface(
            color = CharcoalSurface,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, CharcoalBorder),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Connection Telemetry", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                TelemetryRow("Server", selectedServer?.let { "${it.country} - ${it.city}" } ?: "No operational endpoint selected")
                TelemetryRow("Exit IP", telemetry.publicExitIp ?: "Not connected")
                TelemetryRow("Network", networkProfile.transportType)
                TelemetryRow("Carrier", networkProfile.carrierName)
                TelemetryRow("MTU / Keepalive", "${networkProfile.recommendedMtu} B / ${networkProfile.recommendedKeepaliveSec}s")
                TelemetryRow("Uploaded / Downloaded", "${telemetry.bytesTx / 1024} KB / ${telemetry.bytesRx / 1024} KB")
            }
        }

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
                        text = selectedServer?.name ?: "Select Operational Server",
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        text = selectedServer?.let { "${it.tier.uppercase()} · ${it.endpointHost}:${it.udpPort}" }
                            ?: "Tap to view verified WireGuard endpoints",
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
                subtitle = "TAP TO RUN (~1 MB)",
                modifier = Modifier.weight(1f),
                onClick = onRunSpeedTest
            )
            ActionCard(
                title = "WI-FI SECURITY",
                subtitle = "DNS & LEAK CHECK",
                modifier = Modifier.weight(1f),
                onClick = onOpenWifiSecurity
            )
        }

        Surface(
            color = CharcoalSurface,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, CharcoalBorder),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(14.dp)) {
                Text("PRIVATE LINE — ENCRYPTED CHAT & CALL", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                Text(
                    "Unavailable: Encrypted messaging and calling service is not yet provisioned.",
                    color = MutedGrey,
                    fontSize = 12.sp
                )
            }
        }
    }
}

@Composable
private fun TelemetryRow(label: String, value: String) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, color = MutedGrey, fontSize = 13.sp)
        Text(value, fontSize = 13.sp, fontWeight = FontWeight.Medium)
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
