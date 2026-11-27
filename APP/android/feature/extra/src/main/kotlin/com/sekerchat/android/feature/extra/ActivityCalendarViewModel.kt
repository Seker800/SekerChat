package com.sekerchat.android.feature.extra

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.network.apiCall
import okhttp3.ResponseBody.Companion.toResponseBody
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.YearMonth

data class ActivityUiState(
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val error: String? = null,
    /** Message count per calendar day, keyed by the server's `YYYY-MM-DD` bucket. */
    val counts: Map<LocalDate, Int> = emptyMap(),
    val month: YearMonth = YearMonth.now(),
    val selectedDate: LocalDate? = null,
) {
    val monthLabel: String get() = "${month.year}年${month.monthValue}月"

    /** The backend never reports future days, so paging forward stops at the current month. */
    val canGoNext: Boolean get() = month.isBefore(YearMonth.now())

    val monthTotal: Int
        get() = counts.entries.sumOf { (date, count) ->
            if (YearMonth.from(date) == month) count else 0
        }

    val activeDaysInMonth: Int
        get() = counts.entries.count { (date, count) -> YearMonth.from(date) == month && count > 0 }

    val maxCountInMonth: Int
        get() = counts.entries.filter { (date, _) -> YearMonth.from(date) == month }
            .maxOfOrNull { (_, count) -> count } ?: 0

    fun countOn(date: LocalDate): Int = counts[date] ?: 0
}

/** (e) 活跃日历 — a month grid of per-day message counts for one channel. */
class ActivityCalendarViewModel(
    private val container: AppContainer,
    private val groupId: String,
) : ViewModel() {

    private val api = container.client.service(ExtraActivityApi::class.java)

    private val _state = MutableStateFlow(ActivityUiState())
    val state: StateFlow<ActivityUiState> = _state.asStateFlow()

    val groupName: StateFlow<String?> = container.groups.observeGroup(groupId)
        .map { group -> group?.name?.takeIf { it.isNotBlank() } }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    init {
        load(initial = true)
    }

    fun refresh() = load(initial = false)

    private fun load(initial: Boolean) {
        viewModelScope.launch {
            _state.value = _state.value.copy(
                loading = initial,
                refreshing = !initial,
                error = null,
            )
            runCatching {
                val body = container.remoteCache.loadRaw("activity:$groupId") {
                    apiCall { api.getActivity(groupId) }.string()
                }.value.toResponseBody(null)
                val payload = body.objectOrNull() ?: throw IllegalStateException("活跃数据解析失败。")
                parseActivityDays(payload)
            }.onSuccess { days ->
                val counts = days.mapNotNull { day ->
                    runCatching { LocalDate.parse(day.date) }.getOrNull()?.let { date -> date to day.count }
                }.toMap()
                _state.value = _state.value.copy(
                    loading = false,
                    refreshing = false,
                    counts = counts,
                    selectedDate = _state.value.selectedDate?.takeIf { counts.containsKey(it) },
                )
            }.onFailure { error ->
                _state.value = _state.value.copy(
                    loading = false,
                    refreshing = false,
                    error = error.message ?: "加载活跃日历失败，请重试。",
                )
            }
        }
    }

    fun previousMonth() {
        _state.value = _state.value.copy(month = _state.value.month.minusMonths(1), selectedDate = null)
    }

    fun nextMonth() {
        if (!_state.value.canGoNext) return
        _state.value = _state.value.copy(month = _state.value.month.plusMonths(1), selectedDate = null)
    }

    fun selectDate(date: LocalDate) {
        _state.value = _state.value.copy(selectedDate = date)
    }
}

fun activityCalendarViewModelFactory(
    container: AppContainer,
    groupId: String,
): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            ActivityCalendarViewModel(container, groupId) as T
    }
