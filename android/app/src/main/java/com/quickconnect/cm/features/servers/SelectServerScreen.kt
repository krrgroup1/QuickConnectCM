package com.quickconnect.cm.features.servers

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.quickconnect.cm.core.network.ServerItemDto
import com.quickconnect.cm.ui.theme.QcBackgroundWhite
import com.quickconnect.cm.ui.theme.QcBlue
import com.quickconnect.cm.ui.theme.QcBorderSoft
import com.quickconnect.cm.ui.theme.QcGreen
import com.quickconnect.cm.ui.theme.QcRed
import com.quickconnect.cm.ui.theme.QcSurfaceSubtle
import com.quickconnect.cm.ui.theme.QcTextMuted
import com.quickconnect.cm.ui.theme.QcTextPrimary

@Composable
fun SelectServerScreen(
    servers: List<ServerItemDto>,
    latenciesMs: Map<String, Int>,
    onSelectServer: (ServerItemDto) -> Unit,
    onBack: () -> Unit
) {
    var query by remember { mutableStateOf("") }
    var tierFilter by remember { mutableStateOf("all") }

    val onlineServers = remember(servers) { servers.filter { it.status == "online" } }
    val filtered = remember(onlineServers, query, tierFilter) {
        onlineServers.filter { srv ->
            val matchesQuery = query.isBlank() ||
                srv.name.contains(query, ignoreCase = true) ||
                srv.country.contains(query, ignoreCase = true) ||
                srv.city.contains(query, ignoreCase = true)
            val matchesTier = tierFilter == "all" || srv.tier == tierFilter
            matchesQuery && matchesTier
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(QcBackgroundWhite)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            TextButton(onClick = onBack) {
                Text("CLOSE", color = QcGreen, fontWeight = FontWeight.Bold)
            }
            Text("QC VPN Servers", fontWeight = FontWeight.Bold, fontSize = 16.sp, color = QcTextPrimary)
            Spacer(modifier = Modifier.width(64.dp))
        }

        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("Search Network/Country", color = QcTextMuted) },
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = QcBlue,
                unfocusedBorderColor = QcBorderSoft,
                focusedTextColor = QcTextPrimary,
                unfocusedTextColor = QcTextPrimary
            ),
            modifier = Modifier.fillMaxWidth()
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("all" to "All", "free" to "Free", "premium" to "Premium").forEach { (key, label) ->
                FilterChip(
                    selected = tierFilter == key,
                    onClick = { tierFilter = key },
                    label = { Text(label) }
                )
            }
        }

        // Auto Select Server (lowest real measured latency among online VPS nodes)
        val autoBest = onlineServers.minByOrNull { latenciesMs[it.id]?.takeIf { p -> p > 0 } ?: Int.MAX_VALUE }
        if (autoBest != null) {
            Surface(
                color = QcSurfaceSubtle,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.dp, QcBlue.copy(alpha = 0.45f)),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onSelectServer(autoBest) }
            ) {
                Row(
                    modifier = Modifier.padding(14.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    QcMiniBadge()
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Auto Select Server", fontWeight = FontWeight.Bold, color = QcTextPrimary, fontSize = 14.sp)
                        Text("QC VPN · Lowest measured latency", color = QcBlue, fontSize = 11.sp)
                    }
                    Text("AUTO", color = QcBlue, fontWeight = FontWeight.Bold, fontSize = 11.sp)
                }
            }
        }

        if (filtered.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(
                    "No online WireGuard servers registered yet. Deploy and verify a real Linux VPS node in Super Admin -> Server Fleet.",
                    color = QcTextMuted,
                    fontSize = 13.sp
                )
            }
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(filtered, key = { it.id }) { srv ->
                    val measuredPing = latenciesMs[srv.id]
                    Surface(
                        color = QcBackgroundWhite,
                        shape = RoundedCornerShape(14.dp),
                        border = BorderStroke(1.dp, QcBorderSoft),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onSelectServer(srv) }
                    ) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            QcMiniBadge()
                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(2.dp)
                            ) {
                                Text(
                                    "${srv.country} — ${srv.name}",
                                    fontWeight = FontWeight.Bold,
                                    color = QcTextPrimary,
                                    fontSize = 14.sp
                                )
                                Text(
                                    "QC VPN · ${srv.city} · ${srv.bandwidthPolicyMbps} Mbps",
                                    color = QcBlue,
                                    fontSize = 11.sp
                                )
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Text(
                                    text = srv.tier.uppercase(),
                                    color = QcRed,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 11.sp
                                )
                                Text(
                                    text = when {
                                        measuredPing == null -> "Checking"
                                        measuredPing < 0 -> "Timeout"
                                        else -> "$measuredPing ms"
                                    },
                                    color = if (measuredPing != null && measuredPing > 0) QcGreen else QcTextMuted,
                                    fontSize = 11.sp
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun QcMiniBadge() {
    Box(
        modifier = Modifier
            .size(34.dp)
            .clip(CircleShape)
            .background(Brush.linearGradient(listOf(Color(0xFF0EA5E9), Color(0xFF16A34A), Color(0xFFF97316)))),
        contentAlignment = Alignment.Center
    ) {
        Box(
            modifier = Modifier
                .size(28.dp)
                .clip(CircleShape)
                .background(Color(0xFF0B1320)),
            contentAlignment = Alignment.Center
        ) {
            Text("QC", color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 10.sp)
        }
    }
}
