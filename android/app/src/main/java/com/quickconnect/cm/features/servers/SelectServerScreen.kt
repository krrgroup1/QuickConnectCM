package com.quickconnect.cm.features.servers

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.quickconnect.cm.core.network.ServerItemDto
import com.quickconnect.cm.ui.theme.CharcoalBorder
import com.quickconnect.cm.ui.theme.CharcoalSurface
import com.quickconnect.cm.ui.theme.MutedGrey
import com.quickconnect.cm.ui.theme.QuickConnectOrange

@Composable
fun SelectServerScreen(
    servers: List<ServerItemDto>,
    latenciesMs: Map<String, Int>,
    onSelectServer: (ServerItemDto) -> Unit,
    onBack: () -> Unit
) {
    var query by remember { mutableStateOf("") }
    var tierFilter by remember { mutableStateOf("all") }

    val filtered = remember(servers, query, tierFilter) {
        servers.filter { srv ->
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
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            TextButton(onClick = onBack) {
                Text("Back", color = QuickConnectOrange)
            }
            Text("Operational WireGuard Nodes", fontWeight = FontWeight.Bold, fontSize = 16.sp)
            Spacer(modifier = Modifier.width(48.dp))
        }

        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("Search country or city") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("all" to "All", "free" to "Free Web", "premium" to "Premium Video & Web").forEach { (key, label) ->
                FilterChip(
                    selected = tierFilter == key,
                    onClick = { tierFilter = key },
                    label = { Text(label) }
                )
            }
        }

        if (filtered.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(
                    "No verified WireGuard servers available for this filter.",
                    color = MutedGrey
                )
            }
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(filtered, key = { it.id }) { srv ->
                    val measuredPing = latenciesMs[srv.id]
                    Surface(
                        color = CharcoalSurface,
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, CharcoalBorder),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onSelectServer(srv) }
                    ) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text("${srv.country} — ${srv.city}", fontWeight = FontWeight.SemiBold)
                                Text(
                                    "${srv.tier.uppercase()} · ${srv.bandwidthPolicyMbps} Mbps cap · ${srv.countryCode}",
                                    color = MutedGrey,
                                    fontSize = 12.sp
                                )
                            }
                            Text(
                                text = when {
                                    measuredPing == null -> "Checking"
                                    measuredPing < 0 -> "Timeout"
                                    else -> "$measuredPing ms"
                                },
                                color = if (measuredPing != null && measuredPing > 0) QuickConnectOrange else MutedGrey,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 13.sp
                            )
                        }
                    }
                }
            }
        }
    }
}
