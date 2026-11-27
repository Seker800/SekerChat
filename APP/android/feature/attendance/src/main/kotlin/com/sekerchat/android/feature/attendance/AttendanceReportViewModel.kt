package com.sekerchat.android.feature.attendance

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.ui.parseIso
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.roundToInt

/** 成员在某一天里的考勤状态。 */
enum class AttendanceMemberStatus(val label: String) {
    CHECKED_IN("已签到"),
    LATE("迟到"),
    ABSENT("缺勤"),

    /**
     * 请假。
     *
     * 后端考勤契约里没有请假/审批字段（`attendance 模块` 与 Prisma 都没有），当前无法从任何接口推导，
     * 因此这个状态暂时不会出现。保留它是为了让状态文案与产品约定一致，等后端补数据后可直接使用。
     */
    LEAVE("请假"),
    REST("休息"),
}

/** 团队视图里的一行成员考勤。 */
data class AttendanceTeamRow(
    val userId: String = "",
    val name: String = "未知成员",
    val status: AttendanceMemberStatus = AttendanceMemberStatus.ABSENT,
    val checkInText: String = "—",
    val checkOutText: String = "—",
    val workedMinutes: Int = 0,
    val weekMinutes: Int? = null,
    val monthAverageMinutes: Int? = null,
)

/** 团队视图顶部的汇总数字。 */
data class AttendanceTeamSummary(
    val averageCheckIn: String? = null,
    val averageCheckOut: String? = null,
    val checkedInCount: Int = 0,
    val memberCount: Int = 0,
    val averageMonthMinutes: Int? = null,
)

data class AttendanceReportUiState(
    val selectedDate: LocalDate = LocalDate.now(),
    val loading: Boolean = true,
    val error: String? = null,
    val dailyRows: List<AttendanceDailyRow> = emptyList(),
    val members: List<AttendanceMember> = emptyList(),
    val memberStats: List<AttendanceMemberStatsEntry> = emptyList(),
    val averages: List<AttendanceMemberAveragesEntry> = emptyList(),
    val teamRows: List<AttendanceTeamRow> = emptyList(),
    val teamSummary: AttendanceTeamSummary = AttendanceTeamSummary(),
    val selectedMonth: String? = null,
    val monthlyReports: List<AttendanceMonthlyReport> = emptyList(),
    val monthlyLoading: Boolean = true,
    val monthlyError: String? = null,
    val monthlyDetail: AttendanceMonthlyReportDetail? = null,
)

/**
 * 团队考勤分析 + 个人月报共用的 ViewModel。
 *
 * 两个界面各自触发自己的加载入口，避免打开月报时顺带请求需要额外权限的团队接口。
 */
class AttendanceReportViewModel(private val container: AppContainer) : ViewModel() {

    private val api: AttendanceReportApi by lazy {
        container.client.service(AttendanceReportApi::class.java)
    }

    private val _state = MutableStateFlow(AttendanceReportUiState())
    val state: StateFlow<AttendanceReportUiState> = _state.asStateFlow()

    private var dailyJob: Job? = null
    private var monthlyJob: Job? = null
    private var dailyRequest = 0
    private var monthlyRequest = 0

    /** 考勤配置变动很少，按 ViewModel 生命周期缓存一次即可。 */
    private var config: AttendanceReportConfig? = null

    // ---- 团队考勤 ------------------------------------------------------------------------

    fun loadDaily(date: LocalDate = _state.value.selectedDate) {
        if (date == _state.value.selectedDate && dailyJob?.isActive == true) return
        dailyJob?.cancel()
        val request = ++dailyRequest
        dailyJob = viewModelScope.launch {
            // 换天时先清掉上一天的数据，避免新日期标题下面短暂显示旧日期的成员状态。
            val changingDate = date != _state.value.selectedDate
            _state.update {
                it.copy(
                    selectedDate = date,
                    loading = true,
                    error = null,
                    dailyRows = if (changingDate) emptyList() else it.dailyRows,
                    teamRows = if (changingDate) emptyList() else it.teamRows,
                    teamSummary = if (changingDate) AttendanceTeamSummary() else it.teamSummary,
                )
            }
            runCatching { loadDailyBundle(date) }
                .onSuccess { bundle ->
                    if (request == dailyRequest) applyDailyBundle(date, bundle)
                }
                .onFailure { error ->
                    if (error is CancellationException) throw error
                    if (request == dailyRequest) {
                        _state.update {
                            it.copy(
                                loading = false,
                                error = error.message?.takeIf { message -> message.isNotBlank() }
                                    ?: "团队考勤加载失败。",
                            )
                        }
                    }
                }
        }
    }

    private suspend fun loadDailyBundle(date: LocalDate): DailyBundle {
        val loadedConfig = config ?: runCatching { api.fetchConfig() }
            .getOrNull()
            ?.also { config = it }

        // 日考勤是主体；其余接口失败时降级为空，不阻断成员列表。
        val daily = api.fetchDaily(date.toString())
        val members = optional({ api.fetchMembers() }, emptyList<AttendanceMember>())
        val stats = optional({ api.fetchMemberStats(date.toString()) }, emptyList<AttendanceMemberStatsEntry>())
        val averages = optional({ api.fetchMemberAverages() }, emptyList<AttendanceMemberAveragesEntry>())
        return DailyBundle(daily, members, stats, averages, loadedConfig)
    }

    private fun applyDailyBundle(date: LocalDate, bundle: DailyBundle) {
        val zone = bundle.config?.zone ?: ZoneId.systemDefault()
        val rows = buildTeamRows(date, bundle, zone)
        _state.update {
            it.copy(
                loading = false,
                error = null,
                dailyRows = bundle.daily,
                members = bundle.members,
                memberStats = bundle.stats,
                averages = bundle.averages,
                teamRows = rows,
                teamSummary = buildTeamSummary(rows, bundle.daily, bundle.averages, zone),
            )
        }
    }

    private fun buildTeamRows(date: LocalDate, bundle: DailyBundle, zone: ZoneId): List<AttendanceTeamRow> {
        val dailyByUser = bundle.daily.filter { it.userId.isNotBlank() }.associateBy { it.userId }
        val memberByUser = bundle.members.filter { it.id.isNotBlank() }.associateBy { it.id }
        val statsByUser = bundle.stats.filter { it.user.id.isNotBlank() }.associateBy { it.user.id }
        val averagesByUser = bundle.averages.filter { it.user.id.isNotBlank() }.associateBy { it.user.id }

        // 成员目录决定顺序；日接口里出现但目录里没有的 id 追加在后面。
        val userIds = buildList {
            bundle.members.forEach { member ->
                if (member.id.isNotBlank() && member.id !in this) add(member.id)
            }
            bundle.daily.forEach { row ->
                if (row.userId.isNotBlank() && row.userId !in this) add(row.userId)
            }
        }
        val workday = isWorkday(date, bundle.config)

        return userIds.map { userId ->
            val row = dailyByUser[userId]
            val member = memberByUser[userId]
            val checkIn = row?.clockInAt
            val status = when {
                checkIn.isNullOrBlank() && workday == false -> AttendanceMemberStatus.REST
                checkIn.isNullOrBlank() -> AttendanceMemberStatus.ABSENT
                isLate(checkIn, bundle.config, zone) -> AttendanceMemberStatus.LATE
                else -> AttendanceMemberStatus.CHECKED_IN
            }
            val weekMinutes = statsByUser[userId]?.stats?.weekWorkedMinutes ?: 0
            val monthAverage = averagesByUser[userId]?.online?.monthAverageMinutes?.roundToInt() ?: 0
            AttendanceTeamRow(
                userId = userId,
                name = member?.label ?: row?.user?.label ?: "未知成员",
                status = status,
                checkInText = formatAttendanceTime(checkIn, zone),
                checkOutText = formatAttendanceTime(row?.clockOutAt, zone),
                workedMinutes = row?.workedMinutes ?: 0,
                weekMinutes = weekMinutes.takeIf { it > 0 },
                monthAverageMinutes = monthAverage.takeIf { it > 0 },
            )
        }
    }

    private fun buildTeamSummary(
        rows: List<AttendanceTeamRow>,
        daily: List<AttendanceDailyRow>,
        averages: List<AttendanceMemberAveragesEntry>,
        zone: ZoneId,
    ): AttendanceTeamSummary {
        val monthAverages = averages
            .map { it.online.monthAverageMinutes }
            .filter { it > 0 }
        return AttendanceTeamSummary(
            averageCheckIn = averageTimeOfDay(daily.mapNotNull { it.clockInAt }, zone),
            averageCheckOut = averageTimeOfDay(daily.mapNotNull { it.clockOutAt }, zone),
            checkedInCount = rows.count {
                it.status == AttendanceMemberStatus.CHECKED_IN || it.status == AttendanceMemberStatus.LATE
            },
            memberCount = rows.size,
            averageMonthMinutes = monthAverages.takeIf { it.isNotEmpty() }?.average()?.roundToInt(),
        )
    }

    // ---- 个人月报 ------------------------------------------------------------------------

    /**
     * 加载月报列表并打开 [month]；[month] 为空时优先保留当前选中月份，否则打开最新一期。
     */
    fun loadMonthly(month: String? = null) {
        monthlyJob?.cancel()
        val request = ++monthlyRequest
        monthlyJob = viewModelScope.launch {
            _state.update { it.copy(monthlyLoading = true, monthlyError = null) }

            val reportsResult = runCatching { api.fetchMonthlyReports() }
            val listError = reportsResult.exceptionOrNull()
            if (listError is CancellationException) throw listError
            if (request != monthlyRequest) return@launch
            val reports = reportsResult.getOrDefault(emptyList())

            val target = month?.takeIf { it.isNotBlank() }
                ?: _state.value.selectedMonth?.takeIf { previous ->
                    reports.isEmpty() || reports.any { it.month == previous }
                }
                ?: reports.firstOrNull()?.month

            if (target == null) {
                _state.update {
                    it.copy(
                        monthlyLoading = false,
                        monthlyReports = reports,
                        selectedMonth = null,
                        monthlyDetail = null,
                        monthlyError = listError?.message?.takeIf { message -> message.isNotBlank() },
                    )
                }
                return@launch
            }

            runCatching { api.fetchMonthlyDetail(target) }
                .onSuccess { detail ->
                    if (request == monthlyRequest) {
                        _state.update {
                            it.copy(
                                monthlyLoading = false,
                                monthlyReports = reports,
                                selectedMonth = detail.month.ifBlank { target },
                                monthlyDetail = detail,
                                monthlyError = null,
                            )
                        }
                    }
                }
                .onFailure { error ->
                    if (error is CancellationException) throw error
                    if (request == monthlyRequest) {
                        _state.update {
                            it.copy(
                                monthlyLoading = false,
                                monthlyReports = reports,
                                selectedMonth = target,
                                monthlyDetail = null,
                                monthlyError = error.message?.takeIf { message -> message.isNotBlank() }
                                    ?: "月报加载失败。",
                            )
                        }
                    }
                }
        }
    }

    // ---- 内部工具 ------------------------------------------------------------------------

    private data class DailyBundle(
        val daily: List<AttendanceDailyRow>,
        val members: List<AttendanceMember>,
        val stats: List<AttendanceMemberStatsEntry>,
        val averages: List<AttendanceMemberAveragesEntry>,
        val config: AttendanceReportConfig?,
    )

    private suspend fun <T> optional(block: suspend () -> T, fallback: T): T = try {
        block()
    } catch (cancellation: CancellationException) {
        throw cancellation
    } catch (_: Exception) {
        fallback
    }

    private fun isWorkday(date: LocalDate, config: AttendanceReportConfig?): Boolean? {
        val workDays = config?.workDays?.takeIf { it.isNotEmpty() } ?: return null
        // 后端工作日用 0=周日、1=周一…6=周六；java.time 的周一=1…周日=7。
        return (date.dayOfWeek.value % 7) in workDays
    }

    private fun isLate(checkInAt: String?, config: AttendanceReportConfig?, zone: ZoneId): Boolean {
        val deadline = config?.clockInEndTime ?: return false
        val checkIn = parseIso(checkInAt)?.atZone(zone)?.toLocalTime() ?: return false
        return checkIn.isAfter(deadline)
    }

    private fun averageTimeOfDay(timestamps: List<String>, zone: ZoneId): String? {
        val seconds = timestamps.mapNotNull { raw ->
            parseIso(raw)?.atZone(zone)?.toLocalTime()?.toSecondOfDay()
        }
        if (seconds.isEmpty()) return null
        val average = seconds.average().roundToInt().coerceIn(0, 86_399)
        return LocalTime.ofSecondOfDay(average.toLong()).format(CLOCK_FORMAT)
    }
}

private val CLOCK_FORMAT: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

/** ISO 时间转成考勤时区下的 `HH:mm`；缺失时显示占位符。 */
internal fun formatAttendanceTime(raw: String?, zone: ZoneId): String {
    val instant = parseIso(raw) ?: return "—"
    return CLOCK_FORMAT.format(instant.atZone(zone))
}

fun attendanceReportViewModelFactory(container: AppContainer): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            AttendanceReportViewModel(container) as T
    }
