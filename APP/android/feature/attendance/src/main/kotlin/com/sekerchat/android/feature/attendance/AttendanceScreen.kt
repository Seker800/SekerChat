package com.sekerchat.android.feature.attendance

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.ui.EmptyBox
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.formatMinutes

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AttendanceScreen(
    container: AppContainer,
    onOpenTeamReport: () -> Unit = {},
    viewModel: AttendanceViewModel = viewModel(factory = attendanceViewModelFactory(container)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val today = state.today

    Scaffold(topBar = { TopAppBar(title = { Text("打卡") }) }) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            if (state.error != null) InlineNotice(state.error.orEmpty(), isError = true)

            PullToRefreshBox(
                isRefreshing = state.loading,
                onRefresh = viewModel::refresh,
                modifier = Modifier.fillMaxSize(),
            ) {
                if (state.loading && today == null) {
                    LoadingBox()
                } else {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(16.dp)) {
                                    Text(
                                        text = statusLabel(today?.status),
                                        style = MaterialTheme.typography.titleMedium,
                                    )
                                    Spacer(Modifier.height(4.dp))
                                    Text(
                                        text = today?.workDate.orEmpty(),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                    Spacer(Modifier.height(12.dp))
                                    Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                                        Stat("签到", shortTime(today?.checkInAt))
                                        Stat("签退", shortTime(today?.checkOutAt))
                                        Stat("在岗", formatMinutes(today?.checkInMinutes ?: 0))
                                    }
                                    Spacer(Modifier.height(16.dp))
                                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                        Button(
                                            onClick = viewModel::checkIn,
                                            enabled = !state.busy && today?.status != "CHECKED_IN" && today?.status != "CHECKED_OUT",
                                            modifier = Modifier.weight(1f),
                                        ) { Text("签到") }
                                        OutlinedButton(
                                            onClick = viewModel::checkOut,
                                            enabled = !state.busy && today?.status == "CHECKED_IN",
                                            modifier = Modifier.weight(1f),
                                        ) { Text("签退") }
                                    }

                                    Spacer(Modifier.height(8.dp))
                                    OutlinedButton(
                                        onClick = onOpenTeamReport,
                                        modifier = Modifier.fillMaxWidth(),
                                    ) { Text("团队考勤统计") }
                                }
                            }
                        }

                        val summary = state.panel?.summary
                        if (summary != null) {
                            item {
                                Card(modifier = Modifier.fillMaxWidth()) {
                                    Column(modifier = Modifier.padding(16.dp)) {
                                        Text("本月", style = MaterialTheme.typography.titleSmall)
                                        Spacer(Modifier.height(8.dp))
                                        Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                                            Stat("签到天数", "${summary.checkedInDays} 天")
                                            Stat("完成天数", "${summary.completedDays} 天")
                                            Stat("连续", "${summary.consecutiveCheckInDays} 天")
                                        }
                                    }
                                }
                            }
                        }

                        val records = state.panel?.recentRecords.orEmpty()
                        if (records.isNotEmpty()) {
                            item {
                                Text("最近记录", style = MaterialTheme.typography.titleSmall)
                            }
                            items(records, key = { it.workDate }) { record ->
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(record.workDate, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                                    Text(
                                        text = statusLabel(record.status),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                HorizontalDivider(thickness = 0.5.dp)
                            }
                        }

                        if (state.monthly.isNotEmpty()) {
                            item { Text("月报", style = MaterialTheme.typography.titleSmall) }
                            items(state.monthly, key = { it.month }) { report ->
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(report.month, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                                    Text(
                                        text = "${report.dayCount} 天",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                        }

                        if (today == null && records.isEmpty()) {
                            item { EmptyBox("还没有打卡记录。") }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Stat(label: String, value: String) {
    Column {
        Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodyMedium)
    }
}

private fun statusLabel(status: String?): String = when (status) {
    "CHECKED_IN" -> "已签到"
    "CHECKED_OUT" -> "已签退"
    "NOT_CHECKED_IN" -> "未签到"
    else -> "今天还没有记录"
}

private fun shortTime(raw: String?): String {
    val parsed = com.sekerchat.android.core.ui.parseIso(raw) ?: return "—"
    return java.time.format.DateTimeFormatter.ofPattern("HH:mm")
        .format(parsed.atZone(java.time.ZoneId.systemDefault()))
}
