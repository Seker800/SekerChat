package com.sekerchat.android.feature.attendance

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.model.CheckInPanel
import com.sekerchat.android.core.model.CheckInToday
import com.sekerchat.android.core.model.MonthlyReportItem
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class AttendanceUiState(
    val loading: Boolean = true,
    val busy: Boolean = false,
    val error: String? = null,
    val today: CheckInToday? = null,
    val panel: CheckInPanel? = null,
    val monthly: List<MonthlyReportItem> = emptyList(),
)

class AttendanceViewModel(private val container: AppContainer) : ViewModel() {

    private val _state = MutableStateFlow(AttendanceUiState())
    val state: StateFlow<AttendanceUiState> = _state.asStateFlow()

    init {
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            _state.value = _state.value.copy(loading = true, error = null)
            runCatching {
                val today = container.attendance.today()
                val panel = container.attendance.panel()
                val monthly = runCatching { container.attendance.monthlyReports().items }.getOrDefault(emptyList())
                Triple(today, panel, monthly)
            }.onSuccess { (today, panel, monthly) ->
                _state.value = _state.value.copy(
                    loading = false,
                    today = today,
                    panel = panel,
                    monthly = monthly,
                    error = null,
                )
            }.onFailure { error ->
                _state.value = _state.value.copy(
                    loading = false,
                    error = error.message ?: "打卡数据加载失败。",
                )
            }
        }
    }

    fun checkIn() = act("签到失败。") { container.attendance.checkIn() }

    fun checkOut() = act("签退失败。") { container.attendance.checkOut() }

    private fun act(failureMessage: String, block: suspend () -> CheckInToday) {
        if (_state.value.busy) return
        viewModelScope.launch {
            _state.value = _state.value.copy(busy = true, error = null)
            runCatching { block() }
                .onSuccess { today ->
                    _state.value = _state.value.copy(busy = false, today = today)
                    refresh()
                }
                .onFailure { error ->
                    _state.value = _state.value.copy(
                        busy = false,
                        error = error.message ?: failureMessage,
                    )
                }
        }
    }
}

fun attendanceViewModelFactory(container: AppContainer): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            AttendanceViewModel(container) as T
    }
