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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.ui.Avatar
import com.sekerchat.android.core.ui.EmptyBox
import com.sekerchat.android.core.ui.ErrorBox
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.formatMinutes
import java.time.LocalDate

/**
 * 团队考勤分析。
 *
 * 顶部按天切换，展示全队平均签到/签退时间；下面按成员列出签到、签退和状态。
 * “月报”入口把用户带到 [MonthlyReportScreen]（个人月报，后端只有 `/attendance/me/monthly`）。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AttendanceReportScreen(
    container: AppContainer,
    onBack: () -> Unit,
    onOpenMonthly: () -> Unit,
    viewModel: AttendanceReportViewModel = viewModel(factory = attendanceReportViewModelFactory(container)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()

    LaunchedEffect(Unit) { viewModel.loadDaily() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("团队考勤") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回")
                    }
                },
                actions = {
                    TextButton(onClick = onOpenMonthly) { Text("月报") }
                },
            )
        },
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            val error = state.error
            if (error != null && state.teamRows.isNotEmpty()) {
                InlineNotice(error, isError = true)
            }

            PullToRefreshBox(
                isRefreshing = state.loading && state.teamRows.isNotEmpty(),
                onRefresh = { viewModel.loadDaily(state.selectedDate) },
                modifier = Modifier.fillMaxSize(),
            ) {
                when {
                    state.loading && state.teamRows.isEmpty() && error == null -> LoadingBox()
                    error != null && state.teamRows.isEmpty() -> ErrorBox(
                        message = error,
                        onRetry = { viewModel.loadDaily(state.selectedDate) },
                    )

                    else -> TeamReportContent(
                        state = state,
                        onSelectDate = { date -> viewModel.loadDaily(date) },
                    )
                }
            }
        }
    }
}

@Composable
private fun TeamReportContent(
    state: AttendanceReportUiState,
    onSelectDate: (LocalDate) -> Unit,
) {
    val today = LocalDate.now()
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp)) {
                    DateSelector(
                        date = state.selectedDate,
                        today = today,
                        enabled = !state.loading,
                        onSelectDate = onSelectDate,
                    )
                    Spacer(Modifier.height(12.dp))
                    TeamSummaryBlock(state.teamSummary)
                }
            }
        }

        item {
            Text(
                text = "成员（${state.teamRows.size}）",
                style = MaterialTheme.typography.titleSmall,
            )
        }

        if (state.teamRows.isEmpty()) {
            item { EmptyBox("当天没有可展示的成员考勤。") }
        } else {
            items(state.teamRows, key = { it.userId }) { row ->
                MemberRow(row)
                HorizontalDivider(thickness = 0.5.dp)
            }
        }
    }
}

@Composable
private fun DateSelector(
    date: LocalDate,
    today: LocalDate,
    enabled: Boolean,
    onSelectDate: (LocalDate) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(
            onClick = { onSelectDate(date.minusDays(1)) },
            enabled = enabled,
        ) {
            Icon(Icons.Default.ChevronLeft, contentDescription = "前一天")
        }
        Column(
            modifier = Modifier.weight(1f),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(dateLabel(date), style = MaterialTheme.typography.titleMedium)
            if (date != today) {
                TextButton(
                    onClick = { onSelectDate(today) },
                    enabled = enabled,
                ) { Text("回到今天") }
            } else {
                Text(
                    text = "今天",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        IconButton(
            onClick = { onSelectDate(date.plusDays(1)) },
            enabled = enabled && date < today,
        ) {
            Icon(Icons.Default.ChevronRight, contentDescription = "后一天")
        }
    }
}

@Composable
private fun TeamSummaryBlock(summary: AttendanceTeamSummary) {
    Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
        Stat("平均签到", summary.averageCheckIn ?: "—")
        Stat("平均签退", summary.averageCheckOut ?: "—")
        Stat("已签到", "${summary.checkedInCount}/${summary.memberCount}")
    }
    Spacer(Modifier.height(8.dp))
    Text(
        text = "全队月均在线 ${summary.averageMonthMinutes?.let(::formatMinutes) ?: "—"}",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
private fun MemberRow(row: AttendanceTeamRow) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // 考勤接口只返回 userId，头像走契约里的 /api/avatars/users/{userId}/content。
        Avatar(
            url = "/api/avatars/users/${row.userId}/content",
            name = row.name,
            size = 40.dp,
        )
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = row.name,
                style = MaterialTheme.typography.bodyMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = "签到 ${row.checkInText} · 签退 ${row.checkOutText}",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            val details = buildList {
                if (row.workedMinutes > 0) add("当天在线 ${formatMinutes(row.workedMinutes)}")
                row.weekMinutes?.let { add("本周 ${formatMinutes(it)}") }
                row.monthAverageMinutes?.let { add("月均 ${formatMinutes(it)}") }
            }
            if (details.isNotEmpty()) {
                Text(
                    text = details.joinToString(" · "),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Spacer(Modifier.width(8.dp))
        StatusChip(row.status)
    }
}

@Composable
private fun StatusChip(status: AttendanceMemberStatus) {
    val color = statusColor(status)
    Surface(
        shape = RoundedCornerShape(50),
        color = color.copy(alpha = 0.12f),
    ) {
        Text(
            text = status.label,
            style = MaterialTheme.typography.labelSmall,
            color = color,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
        )
    }
}

@Composable
private fun statusColor(status: AttendanceMemberStatus): Color = when (status) {
    AttendanceMemberStatus.CHECKED_IN -> MaterialTheme.colorScheme.primary
    AttendanceMemberStatus.LATE -> MaterialTheme.colorScheme.tertiary
    AttendanceMemberStatus.ABSENT -> MaterialTheme.colorScheme.error
    AttendanceMemberStatus.LEAVE -> MaterialTheme.colorScheme.secondary
    AttendanceMemberStatus.REST -> MaterialTheme.colorScheme.onSurfaceVariant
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

private val WEEKDAY_LABELS = listOf("周一", "周二", "周三", "周四", "周五", "周六", "周日")

private fun dateLabel(date: LocalDate): String {
    val prefix = if (date.year == LocalDate.now().year) "" else "${date.year}年"
    return "$prefix${date.monthValue}月${date.dayOfMonth}日 ${WEEKDAY_LABELS[date.dayOfWeek.value - 1]}"
}
