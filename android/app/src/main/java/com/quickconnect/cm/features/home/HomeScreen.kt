package com.quickconnect.cm.features.home

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.quickconnect.cm.BuildConfig
import com.quickconnect.cm.core.network.BillingMeResponse
import com.quickconnect.cm.core.network.CarrierSettingDto
import com.quickconnect.cm.core.network.ServerItemDto
import com.quickconnect.cm.core.network.TrialStatusDto
import com.quickconnect.cm.core.network.UsageSummaryDto
import com.quickconnect.cm.services.DataBudgetState
import com.quickconnect.cm.ui.theme.*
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
    carriers: List<CarrierSettingDto>,
    selectedCarrier: CarrierSettingDto?,
    observedIp: String?,
    primaryDns: String,
    secondaryDns: String,
    adblockDnsPrimary: String,
    dataSaverEnabled: Boolean,
    blockAdsTrackers: Boolean,
    saverKeepaliveSeconds: Int,
    saverMtu: Int,
    dataBudget: DataBudgetState,
    selectedBundleMb: Long,
    installedApps: List<Pair<String, String>>,
    excludedPackages: Set<String>,
    deviceFingerprint: String?,
    trialStatus: TrialStatusDto?,
    billingMe: BillingMeResponse?,
    usageSummary: UsageSummaryDto?,
    signedInEmail: String?,
    statusBanner: String?,
    onSelectCarrier: (CarrierSettingDto) -> Unit,
    onSelectBundleMb: (Long) -> Unit,
    onApply500MbPreset: () -> Unit,
    onToggleDataSaver: (Boolean) -> Unit,
    onToggleBlockAds: (Boolean) -> Unit,
    onToggleExcludedPackage: (String) -> Unit,
    onToggleConnect: () -> Unit,
    onOpenServers: () -> Unit,
    onRunSpeedTest: () -> Unit,
    onOpenWifiSecurity: () -> Unit,
    onRefreshIpCheck: () -> Unit,
    onRefreshConfig: () -> Unit,
    onShareApp: () -> Unit,
    onActivateTrial: () -> Unit,
    onOpenUpgrade: () -> Unit,
    onOpenAccount: () -> Unit
) {
    val scroll = rememberScrollState()

    var drawerOpen by remember { mutableStateOf(false) }
    var showNetworkModal by remember { mutableStateOf(false) }
    var showNoticeModal by remember { mutableStateOf(false) }
    var showDeviceModal by remember { mutableStateOf(false) }
    var showSplitModal by remember { mutableStateOf(false) }
    var carrierQuery by remember { mutableStateOf("") }
    var appQuery by remember { mutableStateOf("") }

    // Real measured throughput samples from WireGuardManager telemetry
    val speedSamples = remember { mutableStateListOf<Float>() }
    LaunchedEffect(telemetry.downloadBps, telemetry.uploadBps, telemetry.state) {
        while (true) {
            val kbps = ((telemetry.downloadBps + telemetry.uploadBps) * 8f) / 1000f
            speedSamples.add(kbps.coerceAtLeast(0f))
            if (speedSamples.size > 24) {
                speedSamples.removeAt(0)
            }
            delay(1000L)
        }
    }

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

    val buttonOuterColor by animateColorAsState(
        targetValue = when {
            isVerifiedConnected -> QcGreenRing
            telemetry.state == VpnConnectionState.CONNECTION_FAILED -> QcRed
            isConnectingOrSyncing -> QcAmber
            else -> QcBlue
        },
        label = "power_ring_color"
    )

    val statusText = when {
        isVerifiedConnected -> "Connected"
        telemetry.state == VpnConnectionState.CONNECTED -> "Verifying..."
        telemetry.state == VpnConnectionState.CONNECTING -> "Connecting..."
        telemetry.state == VpnConnectionState.RECONNECTING -> "Reconnecting..."
        telemetry.state == VpnConnectionState.DISCONNECTING -> "Stopping..."
        telemetry.state == VpnConnectionState.CONNECTION_FAILED -> "Failed"
        else -> "Disconnected"
    }

    val statusColor = when {
        isVerifiedConnected -> QcGreen
        isConnectingOrSyncing -> QcAmber
        else -> QcRed
    }

    val statusSubtitle = when {
        isVerifiedConnected -> "Your connection is secured"
        telemetry.lastError != null -> telemetry.lastError ?: "Connection failed"
        signedInEmail == null -> "Sign in to connect"
        else -> "No active tunnel"
    }

    val powerButtonLabel = when {
        isVerifiedConnected || isConnectingOrSyncing -> "STOP"
        else -> "START"
    }

    val activeMtu = if (dataSaverEnabled) saverMtu else (selectedCarrier?.recommendedMtu ?: networkProfile.recommendedMtu)
    val activeKeepalive = if (dataSaverEnabled) saverKeepaliveSeconds else (selectedCarrier?.keepaliveSeconds ?: networkProfile.recommendedKeepaliveSec)

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(QcBackgroundWhite)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(scroll)
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Top bar: Hamburger | Circular QC VPN Emblem | Live Throughput Spike Chart + Bell
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                IconButton(onClick = { drawerOpen = true }) {
                    Icon(
                        imageVector = Icons.Rounded.Menu,
                        contentDescription = "Open menu",
                        tint = QcTextPrimary,
                        modifier = Modifier.size(30.dp)
                    )
                }

                // Centered Circular QC VPN Brand Crest
                Box(
                    modifier = Modifier
                        .size(72.dp)
                        .shadow(4.dp, CircleShape)
                        .clip(CircleShape)
                        .background(
                            Brush.linearGradient(
                                listOf(Color(0xFF0EA5E9), Color(0xFF16A34A), Color(0xFFF97316))
                            )
                        )
                        .padding(4.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .clip(CircleShape)
                            .background(Color(0xFF0B1320)),
                        contentAlignment = Alignment.Center
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(
                                text = "QC",
                                color = Color.White,
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 22.sp,
                                lineHeight = 22.sp
                            )
                            Text(
                                text = "VPN",
                                color = QcGreenRing,
                                fontWeight = FontWeight.Bold,
                                fontSize = 10.sp,
                                letterSpacing = 1.5.sp
                            )
                        }
                    }
                }

                Row(verticalAlignment = Alignment.CenterVertically) {
                    LiveTrafficSpikeGraph(
                        samples = speedSamples,
                        modifier = Modifier
                            .width(68.dp)
                            .height(44.dp)
                    )
                    IconButton(onClick = { showNoticeModal = true }) {
                        Icon(
                            imageVector = Icons.Rounded.Notifications,
                            contentDescription = "Notices",
                            tint = QcTextPrimary,
                            modifier = Modifier.size(26.dp)
                        )
                    }
                }
            }

            // Local / Observed IP Pill Bar (real network / API IP)
            Surface(
                color = QcBackgroundWhite,
                shape = RoundedCornerShape(50),
                border = BorderStroke(1.dp, QcBorderDark),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(onClick = onRefreshIpCheck)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Wifi,
                        contentDescription = null,
                        tint = QcTextPrimary,
                        modifier = Modifier.size(18.dp)
                    )
                    Text(
                        text = "Local IP: ${telemetry.publicExitIp ?: observedIp ?: "Tap to check"} · ${networkProfile.transportType}",
                        color = QcTextPrimary,
                        fontSize = 12.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Icon(
                        imageVector = Icons.Rounded.Refresh,
                        contentDescription = "Refresh IP",
                        tint = QcTextMuted,
                        modifier = Modifier.size(16.dp)
                    )
                }
            }

            // Received | Shield Status | Sent Row (real WireGuard counters)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                TrafficStatBox(
                    icon = Icons.Rounded.CloudDownload,
                    iconTint = QcGreen,
                    iconBg = Color(0xFFDCFCE7),
                    value = formatBytes(telemetry.bytesRx),
                    label = "Received",
                    modifier = Modifier.weight(1f)
                )

                Column(
                    modifier = Modifier.weight(1.05f),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Icon(
                        imageVector = Icons.Rounded.VerifiedUser,
                        contentDescription = statusText,
                        tint = if (isVerifiedConnected) QcGreen else Color(0xFF94A3B8),
                        modifier = Modifier.size(30.dp)
                    )
                    Text(
                        text = statusText,
                        color = statusColor,
                        fontWeight = FontWeight.Bold,
                        fontSize = 15.sp
                    )
                    Text(
                        text = statusSubtitle,
                        color = QcTextMuted,
                        fontSize = 10.sp,
                        textAlign = TextAlign.Center,
                        maxLines = 2
                    )
                }

                TrafficStatBox(
                    icon = Icons.Rounded.CloudUpload,
                    iconTint = QcBlue,
                    iconBg = Color(0xFFDBEAFE),
                    value = formatBytes(telemetry.bytesTx),
                    label = "Sent",
                    modifier = Modifier.weight(1f)
                )
            }

            // 3-Cell Strip: Build Version | Duration | Config Version
            Surface(
                color = QcBackgroundWhite,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.dp, QcBorderDark),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(IntrinsicSize.Min)
                        .padding(vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    MetaCell("Build Version", BuildConfig.VERSION_NAME, Modifier.weight(1f))
                    VerticalDivider(color = QcBorderDark, thickness = 1.dp)
                    MetaCell("Duration", formatDuration(elapsedSeconds), Modifier.weight(1f))
                    VerticalDivider(color = QcBorderDark, thickness = 1.dp)
                    MetaCell("Config Version", "MTU $activeMtu", Modifier.weight(1f))
                }
            }

            // NETWORK Selector Card with floating green label
            Box(modifier = Modifier.fillMaxWidth()) {
                Surface(
                    color = QcBackgroundWhite,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.2.dp, QcGreen),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 8.dp)
                        .clickable {
                            carrierQuery = ""
                            showNetworkModal = true
                        }
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        QcMiniCrest()
                        Column(
                            modifier = Modifier.weight(1f),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text(
                                text = selectedCarrier?.carrierName ?: networkProfile.carrierName,
                                fontWeight = FontWeight.Bold,
                                color = QcTextPrimary,
                                fontSize = 14.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = "WireGuard · MTU $activeMtu · Keepalive ${if (activeKeepalive == 0) "Off" else "${activeKeepalive}s"}",
                                color = QcRed,
                                fontSize = 11.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Box(
                            modifier = Modifier
                                .size(28.dp)
                                .clip(RoundedCornerShape(6.dp))
                                .background(QcGreen),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Rounded.Add, contentDescription = "Pick network", tint = Color.White, modifier = Modifier.size(18.dp))
                        }
                    }
                }
                Text(
                    text = "NETWORK",
                    color = Color.White,
                    fontWeight = FontWeight.Bold,
                    fontSize = 10.sp,
                    modifier = Modifier
                        .padding(start = 16.dp)
                        .clip(RoundedCornerShape(4.dp))
                        .background(QcGreen)
                        .padding(horizontal = 8.dp, vertical = 2.dp)
                )
            }

            // SERVER Selector Card with floating blue label
            Box(modifier = Modifier.fillMaxWidth()) {
                Surface(
                    color = QcBackgroundWhite,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.2.dp, QcBlue),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 8.dp)
                        .clickable(onClick = onOpenServers)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        QcMiniCrest()
                        Column(
                            modifier = Modifier.weight(1f),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text(
                                text = selectedServer?.name ?: "Auto Select Server",
                                fontWeight = FontWeight.Bold,
                                color = QcTextPrimary,
                                fontSize = 14.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = selectedServer?.let { "${it.country} · ${it.city}" } ?: "QC VPN · Tap to select server",
                                color = QcRed,
                                fontSize = 11.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Text(
                            text = selectedServer?.tier?.uppercase() ?: "AUTO",
                            color = QcRed,
                            fontWeight = FontWeight.Bold,
                            fontSize = 11.sp
                        )
                    }
                }
                Text(
                    text = "SERVER",
                    color = Color.White,
                    fontWeight = FontWeight.Bold,
                    fontSize = 10.sp,
                    modifier = Modifier
                        .padding(start = 16.dp)
                        .clip(RoundedCornerShape(4.dp))
                        .background(QcBlue)
                        .padding(horizontal = 8.dp, vertical = 2.dp)
                )
            }

            // DNS Ad/Tracker Filter Toggle Row
            Surface(
                color = QcBackgroundWhite,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.dp, QcBorderDark),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onToggleBlockAds(!blockAdsTrackers) }
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        modifier = Modifier.weight(1f),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Icon(Icons.Rounded.Security, contentDescription = null, tint = QcGreen, modifier = Modifier.size(22.dp))
                        Column {
                            Text(
                                text = if (blockAdsTrackers && dataSaverEnabled) {
                                    "DNS Ad-Block ($adblockDnsPrimary)"
                                } else {
                                    "DNS ($primaryDns · Standard)"
                                },
                                color = QcTextPrimary,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 13.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = if (blockAdsTrackers) "Blocks ads, trackers & telemetry domains" else "Fallback: $secondaryDns",
                                color = QcTextMuted,
                                fontSize = 10.sp
                            )
                        }
                    }
                    Switch(
                        checked = blockAdsTrackers,
                        onCheckedChange = onToggleBlockAds,
                        colors = SwitchDefaults.colors(
                            checkedTrackColor = QcGreen,
                            checkedThumbColor = Color.White
                        )
                    )
                }
            }

            // Real Data Saver Mode Toggle Row
            Surface(
                color = if (dataSaverEnabled) Color(0xFFF0FDF4) else QcBackgroundWhite,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.dp, if (dataSaverEnabled) QcGreen else QcBorderDark),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onToggleDataSaver(!dataSaverEnabled) }
            ) {
                Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(
                            modifier = Modifier.weight(1f),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Icon(Icons.Rounded.DataSaverOn, contentDescription = null, tint = if (dataSaverEnabled) QcGreen else QcTextMuted, modifier = Modifier.size(22.dp))
                            Column {
                                Text(
                                    text = if (dataSaverEnabled) "Data Saver Mode: ON" else "Data Saver Mode: OFF",
                                    color = QcTextPrimary,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp
                                )
                                Text(
                                    text = "MTU $saverMtu · Keepalive ${if (saverKeepaliveSeconds == 0) "Off" else "${saverKeepaliveSeconds}s"} · ${excludedPackages.size} bypassed",
                                    color = QcTextMuted,
                                    fontSize = 10.sp,
                                    fontFamily = FontFamily.Monospace
                                )
                            }
                        }
                        Switch(
                            checked = dataSaverEnabled,
                            onCheckedChange = onToggleDataSaver,
                            colors = SwitchDefaults.colors(
                                checkedTrackColor = QcGreen,
                                checkedThumbColor = Color.White
                            )
                        )
                    }
                    Text(
                        text = "Reduces avoidable ad/tracker & idle keepalive traffic. Cannot bypass mobile carrier data billing.",
                        color = QcTextMuted,
                        fontSize = 10.sp,
                        lineHeight = 13.sp
                    )
                }
            }

            // Honest Mobile Bundle Guard (real measured bytes vs active carrier bundle)
            Surface(
                color = QcBackgroundWhite,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(
                    1.dp,
                    when {
                        dataBudget.alertLevel >= 90 -> QcRed
                        dataBudget.alertLevel >= 75 -> QcAmber
                        else -> QcBorderDark
                    }
                ),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Mobile Bundle Guard ($selectedBundleMb MB)",
                                color = QcTextPrimary,
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp
                            )
                            val usedMb = dataBudget.totalTrackedBytes.toDouble() / (1024.0 * 1024.0)
                            Text(
                                text = String.format(Locale.US, "%.2f MB / %d MB measured (%.0f%%)", usedMb, selectedBundleMb, dataBudget.percentUsed),
                                color = when {
                                    dataBudget.alertLevel >= 90 -> QcRed
                                    dataBudget.alertLevel >= 75 -> QcAmber
                                    else -> QcTextMuted
                                },
                                fontSize = 10.sp,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                        Surface(
                            color = Color(0xFF0B1320),
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier.clickable(onClick = onApply500MbPreset)
                        ) {
                            Text(
                                text = "500 MB Preset",
                                color = Color.White,
                                fontWeight = FontWeight.Bold,
                                fontSize = 10.sp,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                            )
                        }
                    }

                    LinearProgressIndicator(
                        progress = { (dataBudget.percentUsed / 100f).coerceIn(0f, 1f) },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(6.dp)
                            .clip(RoundedCornerShape(3.dp)),
                        color = when {
                            dataBudget.alertLevel >= 90 -> QcRed
                            dataBudget.alertLevel >= 75 -> QcAmber
                            else -> QcGreen
                        },
                        trackColor = Color(0xFFE2E8F0)
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        listOf(100L to "100 MB", 500L to "500 MB", 1024L to "1 GB", 2048L to "2 GB").forEach { (mb, label) ->
                            val selected = selectedBundleMb == mb
                            Surface(
                                color = if (selected) QcGreen else Color(0xFFF1F5F9),
                                shape = RoundedCornerShape(6.dp),
                                modifier = Modifier
                                    .weight(1f)
                                    .clickable { onSelectBundleMb(mb) }
                            ) {
                                Text(
                                    text = label,
                                    color = if (selected) Color.White else QcTextPrimary,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    textAlign = TextAlign.Center,
                                    modifier = Modifier.padding(vertical = 5.dp)
                                )
                            }
                        }
                    }

                    if (dataBudget.alertLevel >= 75) {
                        val alertCopy = when {
                            dataBudget.alertLevel >= 100 -> "Bundle limit reached (100%). Switch to Wi-Fi or top up to avoid extra charges."
                            dataBudget.alertLevel >= 90 -> "Bundle warning (90% used). Heavy media apps should be paused or excluded."
                            else -> "Heads up: 75% of your tracked $selectedBundleMb MB bundle is used."
                        }
                        Text(
                            text = alertCopy,
                            color = if (dataBudget.alertLevel >= 90) QcRed else QcAmber,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.SemiBold,
                            lineHeight = 13.sp
                        )
                    }
                }
            }

            // Large Centered Circular START / STOP Power Button
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 6.dp, bottom = 4.dp),
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .size(144.dp)
                        .shadow(10.dp, CircleShape)
                        .clip(CircleShape)
                        .background(buttonOuterColor)
                        .padding(10.dp)
                        .clip(CircleShape)
                        .background(
                            Brush.verticalGradient(
                                listOf(buttonOuterColor.copy(alpha = 0.85f), buttonOuterColor)
                            )
                        )
                        .border(3.dp, Color.White.copy(alpha = 0.45f), CircleShape)
                        .clickable(onClick = onToggleConnect),
                    contentAlignment = Alignment.Center
                ) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.PowerSettingsNew,
                            contentDescription = powerButtonLabel,
                            tint = Color.White,
                            modifier = Modifier.size(40.dp)
                        )
                        Text(
                            text = powerButtonLabel,
                            color = Color.White,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 14.sp,
                            letterSpacing = 1.sp
                        )
                    }
                }
            }

            if (!statusBanner.isNullOrBlank()) {
                Surface(
                    color = QcSurfaceSubtle,
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, QcBlue.copy(alpha = 0.4f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = statusBanner,
                        color = QcTextPrimary,
                        fontSize = 12.sp,
                        modifier = Modifier.padding(10.dp)
                    )
                }
            }

            // Compact Real 500 GB / Trial / Plan Strip (preserves all billing & trial functionality)
            if (usageSummary != null) {
                val pct = (usageSummary.percentUsed / 100.0).toFloat().coerceIn(0f, 1f)
                Surface(
                    color = QcSurfaceSubtle,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, QcBorderSoft),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text("QC VPN Service Allowance", fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = QcTextPrimary)
                            Text(
                                text = if (usageSummary.unlimitedData) "UNLIMITED"
                                else String.format(Locale.US, "%.2f / %.0f GB", usageSummary.remainingGb, usageSummary.allowanceGb),
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.Bold,
                                color = if (usageSummary.quotaExceeded) QcRed else QcGreen
                            )
                        }
                        if (!usageSummary.unlimitedData) {
                            LinearProgressIndicator(
                                progress = { pct },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(6.dp)
                                    .clip(RoundedCornerShape(3.dp)),
                                color = if (pct >= 0.9f) QcRed else QcGreen,
                                trackColor = Color(0xFFE2E8F0)
                            )
                        }
                        billingMe?.entitlement?.expiresAt?.let { exp ->
                            Text("Expires: ${exp.take(10)}", color = QcTextMuted, fontSize = 11.sp)
                        }
                    }
                }
            }

            if (signedInEmail != null && trialStatus == null && billingMe?.activeSubscription == null && billingMe?.entitlement?.status != "enabled") {
                Surface(
                    color = Color(0xFFEFF6FF),
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, QcBlue.copy(alpha = 0.4f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("7-Day Free Trial Available", fontWeight = FontWeight.Bold, fontSize = 12.sp, color = QcBlue)
                            Text("Unlock real WireGuard servers or 500 GB plans.", fontSize = 11.sp, color = QcTextMuted)
                        }
                        Button(
                            onClick = onActivateTrial,
                            colors = ButtonDefaults.buttonColors(containerColor = QcGreen)
                        ) {
                            Text("Start Trial", fontSize = 11.sp)
                        }
                    }
                }
            }
        }

        // Slide-out Navigation Drawer (matching reference screenshot)
        if (drawerOpen) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.45f))
                    .clickable { drawerOpen = false }
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxHeight()
                        .fillMaxWidth(0.72f)
                        .background(QcTextPrimary)
                        .clickable(enabled = false) {}
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(QcBackgroundWhite)
                            .padding(horizontal = 16.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            QcMiniCrest()
                            Text("QC VPN", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = QcTextPrimary)
                        }
                        IconButton(onClick = { drawerOpen = false }) {
                            Icon(Icons.Rounded.Close, contentDescription = "Close", tint = QcTextPrimary)
                        }
                    }
                    DrawerActionRow("UPDATE", Icons.Rounded.CloudSync, QcGreen) {
                        drawerOpen = false
                        onRefreshConfig()
                    }
                    DrawerActionRow("PLANS & 500 GB", Icons.Rounded.CreditCard, Color(0xFF475569)) {
                        drawerOpen = false
                        onOpenUpgrade()
                    }
                    DrawerActionRow("VPN SHARE", Icons.Rounded.Group, QcAmber) {
                        drawerOpen = false
                        onShareApp()
                    }
                    DrawerActionRow("SPLIT TUNNELING", Icons.Rounded.Build, Color(0xFF7F1D1D)) {
                        drawerOpen = false
                        showSplitModal = true
                    }
                    DrawerActionRow("SPEED CHECK", Icons.Rounded.Speed, QcBlueDark) {
                        drawerOpen = false
                        onRunSpeedTest()
                    }
                    DrawerActionRow("IP & DNS CHECK", Icons.Rounded.Radar, Color(0xFF0369A1)) {
                        drawerOpen = false
                        onOpenWifiSecurity()
                    }
                    DrawerActionRow("DEVICE ID (HWID)", Icons.Rounded.Fingerprint, Color(0xFF15803D)) {
                        drawerOpen = false
                        showDeviceModal = true
                    }
                    DrawerActionRow(
                        if (signedInEmail != null) "ACCOUNT / EXIT" else "SIGN IN",
                        Icons.Rounded.ExitToApp,
                        QcRed
                    ) {
                        drawerOpen = false
                        onOpenAccount()
                    }
                    Spacer(modifier = Modifier.weight(1f))
                    Column(modifier = Modifier.padding(16.dp)) {
                        Text(signedInEmail ?: "Not signed in", color = Color.White, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text("quickconnectcm.online", color = Color.White.copy(alpha = 0.65f), fontSize = 11.sp)
                    }
                }
            }
        }

        // Searchable NETWORK / Carrier Modal (real Neon carrier_settings only)
        if (showNetworkModal) {
            val filtered = carriers.filter {
                carrierQuery.isBlank() ||
                    it.carrierName.contains(carrierQuery, ignoreCase = true) ||
                    (it.mccMnc ?: "").contains(carrierQuery, ignoreCase = true)
            }
            Dialog(onDismissRequest = { showNetworkModal = false }) {
                Surface(
                    shape = RoundedCornerShape(18.dp),
                    color = QcBackgroundWhite,
                    modifier = Modifier.fillMaxWidth().heightIn(max = 520.dp)
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(
                            value = carrierQuery,
                            onValueChange = { carrierQuery = it },
                            placeholder = { Text("Search Network/Country", color = QcTextMuted) },
                            leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        )
                        if (filtered.isEmpty()) {
                            Text(
                                "No carrier profiles match. Only verified carrier profiles configured in Neon PostgreSQL appear here.",
                                color = QcTextMuted,
                                fontSize = 12.sp,
                                modifier = Modifier.padding(12.dp)
                            )
                        } else {
                            LazyColumn(modifier = Modifier.weight(1f, fill = false)) {
                                items(filtered, key = { it.id }) { carrier ->
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable {
                                                onSelectCarrier(carrier)
                                                showNetworkModal = false
                                            }
                                            .padding(vertical = 10.dp, horizontal = 6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                                    ) {
                                        QcMiniCrest()
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(carrier.carrierName, fontWeight = FontWeight.Bold, color = QcTextPrimary, fontSize = 14.sp)
                                            Text(
                                                "QC VPN · MTU ${carrier.recommendedMtu} · Keepalive ${carrier.keepaliveSeconds}s",
                                                color = QcBlue,
                                                fontSize = 11.sp
                                            )
                                        }
                                        if (selectedCarrier?.id == carrier.id) {
                                            Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = QcGreen)
                                        }
                                    }
                                    HorizontalDivider(color = Color(0xFFF1F5F9))
                                }
                            }
                        }
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                            TextButton(onClick = { showNetworkModal = false }) {
                                Text("CLOSE", color = QcGreen, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }
        }

        // Official Notice! Dialog
        if (showNoticeModal) {
            Dialog(onDismissRequest = { showNoticeModal = false }) {
                Surface(shape = RoundedCornerShape(14.dp), color = QcNoticeBlue) {
                    Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            QcMiniCrest()
                            Text("Notice!", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                        }
                        Text("What's New?", color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                        Text(
                            "✓ Official QC VPN WireGuard Client\n\nNever download QC VPN from unofficial Telegram channels or third-party websites. Only install from Google Play Store, Apple App Store, or quickconnectcm.online.",
                            color = Color.White.copy(alpha = 0.95f),
                            fontSize = 13.sp,
                            lineHeight = 19.sp
                        )
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                            TextButton(onClick = { showNoticeModal = false }) {
                                Text("OKAY", color = Color.White, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }
        }

        if (showDeviceModal) {
            AlertDialog(
                onDismissRequest = { showDeviceModal = false },
                containerColor = QcBackgroundWhite,
                title = { Text("Device ID (HWID)", fontWeight = FontWeight.Bold, color = QcTextPrimary) },
                text = {
                    Text(
                        text = deviceFingerprint ?: "Registered on first sign-in.",
                        fontFamily = FontFamily.Monospace,
                        fontSize = 12.sp,
                        color = QcTextPrimary
                    )
                },
                confirmButton = {
                    TextButton(onClick = { showDeviceModal = false }) {
                        Text("CLOSE", color = QcGreen, fontWeight = FontWeight.Bold)
                    }
                }
            )
        }

        if (showSplitModal) {
            val filteredApps = installedApps.filter { (pkg, label) ->
                appQuery.isBlank() ||
                    label.contains(appQuery, ignoreCase = true) ||
                    pkg.contains(appQuery, ignoreCase = true)
            }
            Dialog(onDismissRequest = { showSplitModal = false }) {
                Surface(
                    shape = RoundedCornerShape(18.dp),
                    color = QcBackgroundWhite,
                    modifier = Modifier.fillMaxWidth().heightIn(max = 520.dp)
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            "Split Tunneling (Bypass Apps)",
                            fontWeight = FontWeight.Bold,
                            fontSize = 15.sp,
                            color = QcTextPrimary
                        )
                        Text(
                            "Checked apps bypass the WireGuard tunnel directly via Android VpnService.Builder.excludeApplication. Reconnect to apply changes.",
                            fontSize = 11.sp,
                            color = QcTextMuted,
                            lineHeight = 15.sp
                        )
                        OutlinedTextField(
                            value = appQuery,
                            onValueChange = { appQuery = it },
                            placeholder = { Text("Filter apps...", color = QcTextMuted) },
                            leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        )
                        if (filteredApps.isEmpty()) {
                            Text(
                                "No matching apps found on device.",
                                fontSize = 12.sp,
                                color = QcTextMuted,
                                modifier = Modifier.padding(12.dp)
                            )
                        } else {
                            LazyColumn(modifier = Modifier.weight(1f, fill = false)) {
                                items(filteredApps, key = { it.first }) { (pkg, label) ->
                                    val checked = excludedPackages.contains(pkg)
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable { onToggleExcludedPackage(pkg) }
                                            .padding(vertical = 6.dp, horizontal = 4.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Checkbox(
                                            checked = checked,
                                            onCheckedChange = { onToggleExcludedPackage(pkg) },
                                            colors = CheckboxDefaults.colors(checkedColor = QcGreen)
                                        )
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(label, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = QcTextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Text(pkg, fontSize = 10.sp, color = QcTextMuted, fontFamily = FontFamily.Monospace, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        }
                                    }
                                    HorizontalDivider(color = Color(0xFFF1F5F9))
                                }
                            }
                        }
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                            TextButton(onClick = { showSplitModal = false }) {
                                Text("DONE", color = QcGreen, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LiveTrafficSpikeGraph(samples: List<Float>, modifier: Modifier = Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        drawLine(Color(0xFFCBD5E1), Offset(0f, h - 1f), Offset(w, h - 1f), strokeWidth = 2f)
        if (samples.isEmpty()) return@Canvas
        val maxVal = (samples.maxOrNull() ?: 1f).coerceAtLeast(10f)
        val step = w / 24f
        samples.forEachIndexed { idx, v ->
            val ratio = (v / maxVal).coerceIn(0f, 1f)
            val barH = (ratio * (h - 4f)).coerceAtLeast(if (v > 0f) 4f else 1f)
            val x = w - (samples.size - idx) * step
            drawLine(
                color = if (idx % 2 == 0) Color(0xFF7C3AED) else Color(0xFFDC2626),
                start = Offset(x, h - 1f),
                end = Offset(x, h - 1f - barH),
                strokeWidth = (step * 0.65f).coerceAtLeast(2f)
            )
        }
    }
}

@Composable
private fun TrafficStatBox(
    icon: ImageVector,
    iconTint: Color,
    iconBg: Color,
    value: String,
    label: String,
    modifier: Modifier = Modifier
) {
    Surface(
        color = QcBackgroundWhite,
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(1.dp, QcBorderDark),
        modifier = modifier
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Box(
                    modifier = Modifier.size(22.dp).clip(CircleShape).background(iconBg),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(icon, contentDescription = null, tint = iconTint, modifier = Modifier.size(14.dp))
                }
                Text(value, fontWeight = FontWeight.Bold, fontSize = 11.sp, color = QcTextPrimary, fontFamily = FontFamily.Monospace)
            }
            Text(label, fontSize = 10.sp, color = QcTextMuted)
        }
    }
}

@Composable
private fun MetaCell(label: String, value: String, modifier: Modifier = Modifier) {
    Column(modifier = modifier.padding(horizontal = 4.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(label, fontSize = 10.sp, color = QcTextMuted)
        Text(value, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = QcTextPrimary, fontFamily = FontFamily.Monospace)
    }
}

@Composable
private fun QcMiniCrest() {
    Box(
        modifier = Modifier
            .size(34.dp)
            .clip(CircleShape)
            .background(Brush.linearGradient(listOf(Color(0xFF0EA5E9), Color(0xFF16A34A), Color(0xFFF97316)))),
        contentAlignment = Alignment.Center
    ) {
        Box(
            modifier = Modifier.size(28.dp).clip(CircleShape).background(Color(0xFF0B1320)),
            contentAlignment = Alignment.Center
        ) {
            Text("QC", color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 10.sp)
        }
    }
}

@Composable
private fun DrawerActionRow(label: String, icon: ImageVector, bgColor: Color, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(bgColor)
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(label, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp, letterSpacing = 0.8.sp)
        Icon(icon, contentDescription = null, tint = Color.White, modifier = Modifier.size(20.dp))
    }
}

private fun formatDuration(totalSec: Long): String {
    val h = totalSec / 3600
    val m = (totalSec % 3600) / 60
    val s = totalSec % 60
    return String.format(Locale.US, "%02d:%02d:%02d", h, m, s)
}

private fun formatBytes(bytes: Long): String {
    return when {
        bytes >= 1024L * 1024L * 1024L -> String.format(Locale.US, "%.2f GB", bytes / (1024.0 * 1024.0 * 1024.0))
        bytes >= 1024L * 1024L -> String.format(Locale.US, "%.2f MB", bytes / (1024.0 * 1024.0))
        bytes >= 1024L -> String.format(Locale.US, "%.1f KB", bytes / 1024.0)
        else -> "0 B"
    }
}
