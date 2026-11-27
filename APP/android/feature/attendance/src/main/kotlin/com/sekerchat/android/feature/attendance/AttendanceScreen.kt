package com.sekerchat.android.feature.attendance

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.model.CheckInPanel
import com.sekerchat.android.core.model.CheckInToday
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.formatMessageTime

/**
 * 打卡首页，结构与网页版的「今日概览 + 汇总矩阵 + 最近记录」保持一致：
 * 先回答"我今天签了没"，再给今天/月平均/总平均的在线与打卡时长。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AttendanceScreen(
    container: AppContainer,
    onOpenTeamReport: () -> Unit = {},
    viewModel: AttendanceViewModel = viewModel(factory = attendanceViewModelFactory(container)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val today = state.today
    val panel = state.panel

    Scaffold(
        topBar = { com.sekerchat.android.core.ui.CompactTabHeader(title = "打卡") },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            state.error?.let { InlineNotice(it, isError = true) }

            TodayOverviewCard(
                today = today,
                busy = state.busy,
                onCheckIn = viewModel::checkIn,
                onCheckOut = viewModel::checkOut,
            )

            SummaryMatrixCard(panel = panel, today = today)

            RecentRecordsCard(panel = panel)

            if (com.sekerchat.android.core.ui.AppFeatures.ATTENDANCE_REPORT) {
                OutlinedButton(
                    onClick = onOpenTeamReport,
                    modifier = Modifier.fillMaxWidth(),
                ) { Text("团队考勤统计") }
            }

            if (state.monthly.isNotEmpty()) {
                AttendanceCardBox {
                    run {
                        Text("月度报表", style = MaterialTheme.typography.titleSmall)
                        state.monthly.take(6).forEach { report ->
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(top = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = report.month,
                                    style = MaterialTheme.typography.bodyMedium,
                                    modifier = Modifier.weight(1f),
                                )
                                Text(
                                    text = "出勤 ${report.dayCount} 天",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(8.dp))
        }
    }
}

private val AttendanceOnline = Color(0xFF77D5A5)
private val AttendanceCheckIn = Color(0xFF9BB8ED)
private val AttendanceAccent = Color(0xFF5264D9)
private val AttendanceBorder = Color(0x17FFFFFF)
private val AttendanceCard = Color(0xFF202226)

/** Card chrome shared by the attendance board, mirroring the web dashboard. */
@Composable
private fun AttendanceCardBox(content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(AttendanceCard)
            .border(1.dp, AttendanceBorder, RoundedCornerShape(14.dp))
            .padding(16.dp),
        content = content,
    )
}

@Composable
private fun TodayOverviewCard(
    today: CheckInToday?,
    busy: Boolean,
    onCheckIn: () -> Unit,
    onCheckOut: () -> Unit,
) {
    val status = today?.status ?: "NOT_CHECKED_IN"
    val statusLabel = when (status) {
        "CHECKED_IN" -> "已签到"
        "CHECKED_OUT" -> "已签退"
        else -> "未签到"
    }
    val canCheckIn = status == "NOT_CHECKED_IN"

    AttendanceCardBox {
        run {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "今日概览",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(6.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(8.dp)
                                .clip(CircleShape)
                                .background(
                                    if (status == "NOT_CHECKED_IN") {
                                        MaterialTheme.colorScheme.onSurfaceVariant
                                    } else {
                                        AttendanceOnline
                                    },
                                ),
                        )
                        Spacer(Modifier.size(8.dp))
                        Text(
                            text = statusLabel,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                }
                Button(
                    onClick = if (canCheckIn) onCheckIn else onCheckOut,
                    enabled = !busy && status != "CHECKED_OUT",
                    shape = RoundedCornerShape(50),
                    colors = androidx.compose.material3.ButtonDefaults.buttonColors(
                        containerColor = AttendanceAccent,
                    ),
                ) { Text(if (canCheckIn) "签到" else "签退") }
            }

            Spacer(Modifier.height(16.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                MetricColumn("签到", shortClock(today?.checkInAt))
                MetricColumn("签退", shortClock(today?.checkOutAt))
                MetricColumn("在线", formatDuration((today?.onlineMinutes ?: 0).toDouble()))
            }
        }
    }
}

@Composable
private fun SummaryMatrixCard(panel: CheckInPanel?, today: CheckInToday?) {
    val averages = panel?.averages
    val rows = listOf(
        "在线" to listOf(
            formatDuration((today?.onlineMinutes ?: 0).toDouble()),
            formatDuration(averages?.online?.monthAverageMinutes ?: 0.0),
            formatDuration(averages?.online?.totalAverageMinutes ?: 0.0),
        ),
        "打卡" to listOf(
            formatDuration((today?.checkInMinutes ?: 0).toDouble()),
            formatDuration(averages?.checkIn?.monthAverageMinutes ?: 0.0),
            formatDuration(averages?.checkIn?.totalAverageMinutes ?: 0.0),
        ),
    )

    AttendanceCardBox {
        run {
            Row {
                Text(
                    text = "",
                    modifier = Modifier.weight(0.8f),
                )
                listOf("今天", "月平均", "总平均").forEach { head ->
                    Text(
                        text = head,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
            rows.forEach { (label, values) ->
                HorizontalDivider(modifier = Modifier.padding(vertical = 8.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = label,
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.weight(0.8f),
                    )
                    values.forEach { value ->
                        Text(
                            text = value,
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = FontWeight.Medium,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun RecentRecordsCard(panel: CheckInPanel?) {
    val records = remember(panel) { panel?.recentRecords.orEmpty().takeLast(7).reversed() }
    if (records.isEmpty()) return

    AttendanceCardBox {
        run {
            Text(
                text = "最近 7 天",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            records.forEach { record ->
                Row(
                    modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = record.workDate.takeLast(5),
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        text = statusText(record.status),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.weight(1.2f),
                    )
                    Text(
                        text = shortClock(record.checkInAt) + " / " + shortClock(record.checkOutAt),
                        style = MaterialTheme.typography.bodySmall,
                        color = AttendanceCheckIn,
                        modifier = Modifier.weight(1.6f),
                    )
                }
            }
        }
    }
}

@Composable
private fun MetricColumn(label: String, value: String) {
    Column {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(4.dp))
        Text(text = value, fontSize = 18.sp, fontWeight = FontWeight.Medium)
    }
}

private fun statusText(status: String): String = when (status) {
    "CHECKED_IN" -> "已签到"
    "CHECKED_OUT" -> "已签退"
    "ABSENT" -> "缺勤"
    else -> "未签到"
}

private fun shortClock(raw: String?): String {
    if (raw.isNullOrBlank()) return "—"
    val formatted = formatMessageTime(raw)
    return formatted.substringAfter(' ').take(5).ifBlank { formatted }
}

/** Minutes → `2h30m`, matching how the web renders durations. */
private fun formatDuration(minutes: Double): String {
    val total = minutes.toInt().coerceAtLeast(0)
    if (total == 0) return "0m"
    val hours = total / 60
    val rest = total % 60
    return when {
        hours == 0 -> "${rest}m"
        rest == 0 -> "${hours}h"
        else -> "${hours}h${rest}m"
    }
}
