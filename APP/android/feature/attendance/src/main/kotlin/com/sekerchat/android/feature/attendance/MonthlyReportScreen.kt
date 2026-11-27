package com.sekerchat.android.feature.attendance

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ChevronLeft
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.ui.EmptyBox
import com.sekerchat.android.core.ui.ErrorBox
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.formatMinutes
import com.sekerchat.android.core.ui.parseIso
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * 个人月报明细。
 *
 * 月报由后端在每月结束后生成；月份选择只在 `GET /attendance/me/monthly` 已生成的列表里前后切换，
 * 避免客户端凭空请求不存在的月份。具体数字和每日明细来自 `GET /attendance/me/monthly/{month}`。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MonthlyReportScreen(
    container: AppContainer,
    onBack: () -> Unit,
    initialMonth: String? = null,
    viewModel: AttendanceReportViewModel = viewModel(factory = attendanceReportViewModelFactory(container)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()

    LaunchedEffect(initialMonth) { viewModel.loadMonthly(initialMonth) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("月报") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回")
                    }
                },
            )
        },
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            val error = state.monthlyError
            if (error != null && state.monthlyDetail != null) {
                InlineNotice(error, isError = true)
            }

            PullToRefreshBox(
                isRefreshing = state.monthlyLoading && state.monthlyDetail != null,
                onRefresh = { viewModel.loadMonthly(state.selectedMonth) },
                modifier = Modifier.fillMaxSize(),
            ) {
                when {
                    state.monthlyLoading && state.monthlyDetail == null && error == null -> LoadingBox()
                    error != null && state.monthlyDetail == null -> ErrorBox(
                        message = error,
                        onRetry = { viewModel.loadMonthly(state.selectedMonth ?: initialMonth) },
                    )

                    state.monthlyDetail == null -> EmptyBox("还没有可查看的月报。月报会在每月结束后自动生成。")
                    else -> MonthlyReportContent(
                        state = state,
                        detail = state.monthlyDetail!!,
                        onSelectMonth = { month -> viewModel.loadMonthly(month) },
                    )
                }
            }
        }
    }
}

@Composable
private fun MonthlyReportContent(
    state: AttendanceReportUiState,
    detail: AttendanceMonthlyReportDetail,
    onSelectMonth: (String) -> Unit,
) {
    val months = state.monthlyReports
    val index = months.indexOfFirst { it.month == state.selectedMonth }
    // 列表由后端按月份倒序返回：往后一项是更早的月份。
    val older = if (index >= 0) months.getOrNull(index + 1) else null
    val newer = if (index > 0) months[index - 1] else null

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            MonthSelector(
                month = state.selectedMonth ?: detail.month,
                older = older,
                newer = newer,
                enabled = !state.monthlyLoading,
                onSelectMonth = onSelectMonth,
            )
        }

        item {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Row(verticalAlignment = Alignment.Bottom) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("综合完成度", style = MaterialTheme.typography.titleSmall)
                            Text(
                                text = "个人月报 · ${monthLabel(detail.month)}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Text(
                            text = percent(detail.summary.overallCompletionPercent),
                            style = MaterialTheme.typography.headlineMedium,
                            color = MaterialTheme.colorScheme.primary,
                        )
                    }
                    Spacer(Modifier.height(12.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                        Stat("应出勤", "${detail.summary.expectedWorkDays} 天")
                        Stat("在线", formatMinutes(detail.summary.onlineTotalMinutes))
                        Stat("签到", formatMinutes(detail.summary.checkInTotalMinutes))
                    }
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = "在线完成度 ${percent(detail.summary.onlineCompletionPercent)}" +
                            " · 签到完成度 ${percent(detail.summary.checkInCompletionPercent)}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    val range = monthRangeLabel(detail)
                    if (range.isNotBlank()) {
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = range,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }

        item {
            Text(
                text = "每日明细（${detail.days.size} 天）",
                style = MaterialTheme.typography.titleSmall,
            )
        }

        if (detail.days.isEmpty()) {
            item { EmptyBox("这个月还没有每日记录。") }
        } else {
            items(detail.days, key = { it.workDate }) { day ->
                DayRow(day = day, zone = detail.zone)
                HorizontalDivider(thickness = 0.5.dp)
            }
        }

        val generated = generatedAtLabel(detail.generatedAt, detail.zone)
        if (generated != null) {
            item {
                Text(
                    text = generated,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun MonthSelector(
    month: String?,
    older: AttendanceMonthlyReport?,
    newer: AttendanceMonthlyReport?,
    enabled: Boolean,
    onSelectMonth: (String) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(
            onClick = { older?.let { onSelectMonth(it.month) } },
            enabled = enabled && older != null,
        ) {
            Icon(Icons.Default.ChevronLeft, contentDescription = "上一月")
        }
        Column(
            modifier = Modifier.weight(1f),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(monthLabel(month), style = MaterialTheme.typography.titleMedium)
            Text(
                text = "个人月报",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        IconButton(
            onClick = { newer?.let { onSelectMonth(it.month) } },
            enabled = enabled && newer != null,
        ) {
            Icon(Icons.Default.ChevronRight, contentDescription = "下一月")
        }
    }
}

@Composable
private fun DayRow(day: AttendanceMonthlyDay, zone: ZoneId) {
    val restDay = !day.isWorkday && day.status == "NOT_CHECKED_IN"
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(dayLabel(day.workDate), style = MaterialTheme.typography.bodyMedium)
            Text(
                text = if (day.checkInAt == null && day.checkOutAt == null) {
                    "无打卡记录"
                } else {
                    "签到 ${formatAttendanceTime(day.checkInAt, zone)}" +
                        " · 签退 ${formatAttendanceTime(day.checkOutAt, zone)}"
                },
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Column(horizontalAlignment = Alignment.End) {
            Text(
                text = when {
                    restDay -> "休息"
                    day.status == "CHECKED_OUT" -> "已签退"
                    day.status == "CHECKED_IN" -> "已签到"
                    else -> "未签到"
                },
                style = MaterialTheme.typography.labelSmall,
                color = when {
                    restDay -> MaterialTheme.colorScheme.onSurfaceVariant
                    day.status == "NOT_CHECKED_IN" -> MaterialTheme.colorScheme.error
                    else -> MaterialTheme.colorScheme.primary
                },
            )
            Text(
                text = "在线 ${formatMinutes(day.onlineMinutes)}",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun Stat(label: String, value: String) {
    Column {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(value, style = MaterialTheme.typography.bodyMedium)
    }
}

private val MONTH_WEEKDAY_LABELS = listOf("周一", "周二", "周三", "周四", "周五", "周六", "周日")
private val GENERATED_FORMAT = DateTimeFormatter.ofPattern("yyyy年M月d日 HH:mm")

private fun monthLabel(month: String?): String {
    val parsed = month?.takeIf { it.isNotBlank() }?.let {
        runCatching { YearMonth.parse(it) }.getOrNull()
    } ?: return "—"
    return "${parsed.year}年${parsed.monthValue}月"
}

private fun dayLabel(raw: String?): String {
    val date = raw?.takeIf { it.isNotBlank() }?.let {
        runCatching { LocalDate.parse(it) }.getOrNull()
    } ?: return raw?.takeIf { it.isNotBlank() } ?: "—"
    return "${date.monthValue}月${date.dayOfMonth}日 ${MONTH_WEEKDAY_LABELS[date.dayOfWeek.value - 1]}"
}

private fun percent(value: Int?): String = value?.let { "$it%" } ?: "—"

private fun monthRangeLabel(detail: AttendanceMonthlyReportDetail): String {
    val start = detail.range.effectiveStartDate.ifBlank { detail.range.startDate }
    val end = detail.range.effectiveEndDate.ifBlank { detail.range.endDate }
    if (start.isBlank() || end.isBlank()) return ""
    return "统计区间 $start 至 $end"
}

private fun generatedAtLabel(raw: String?, zone: ZoneId): String? {
    val instant = parseIso(raw) ?: return null
    return "生成于 " + GENERATED_FORMAT.format(instant.atZone(zone))
}
