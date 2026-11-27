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

data class WorkStateUiState(
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val error: String? = null,
    val notice: String? = null,
    val workState: ExtraWorkState? = null,
    /** Selectable statuses from `workStatusDefs`; empty when the server exposes none. */
    val options: List<ExtraWorkStatusOption> = emptyList(),
    val history: List<ExtraWorkStateRecord> = emptyList(),
    val selectedStatus: String? = null,
    val customMode: Boolean = false,
    val customStatus: String = "",
    val reason: String = "",
    val saving: Boolean = false,
    val saveError: String? = null,
) {
    /** What a save would send: the picked chip, or the free-text value in custom mode. */
    val statusToSave: String
        get() = if (customMode) customStatus.trim() else (selectedStatus ?: workState?.status).orEmpty()
}

/** (c) 工作状态 — show the channel's work state, change it, and review the change history. */
class WorkStateViewModel(
    private val container: AppContainer,
    private val groupId: String,
) : ViewModel() {

    private val api = container.client.service(ExtraWorkStateApi::class.java)

    private val _state = MutableStateFlow(WorkStateUiState())
    val state: StateFlow<WorkStateUiState> = _state.asStateFlow()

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
                notice = null,
            )
            runCatching {
                val workState = container.remoteCache.loadRaw("workstate:$groupId") {
                    apiCall { api.getWorkState(groupId) }.string()
                }.value.toResponseBody(null)
                    .objectOrNull()
                    ?.let(ExtraWorkState::fromJson)
                    ?: throw IllegalStateException("工作状态解析失败。")

                // Options and history are supporting data: a failure there must not blank the screen.
                val options = runCatching {
                    apiCall { api.getSystemConfig() }.objectOrNull()?.let(::parseWorkStatusOptions)
                        .orEmpty()
                }.getOrDefault(emptyList())

                val history = runCatching {
                    apiCall { api.getWorkStateHistory(groupId) }.arrayOrNull()
                        ?.let(::parseWorkStateHistory)
                        .orEmpty()
                }.getOrDefault(emptyList())

                Triple(workState, options, history)
            }.onSuccess { (workState, options, history) ->
                _state.value = _state.value.copy(
                    loading = false,
                    refreshing = false,
                    workState = workState,
                    options = options,
                    history = history,
                    selectedStatus = workState.status.takeIf { it.isNotBlank() },
                    // No configured statuses means free-text entry; start from the current value.
                    customMode = options.isEmpty(),
                    customStatus = if (options.isEmpty()) workState.status else "",
                    reason = "",
                    saveError = null,
                )
            }.onFailure { error ->
                _state.value = _state.value.copy(
                    loading = false,
                    refreshing = false,
                    error = error.message ?: "加载工作状态失败，请重试。",
                )
            }
        }
    }

    fun selectStatus(status: String) {
        _state.value = _state.value.copy(
            selectedStatus = status,
            customMode = false,
            customStatus = "",
            saveError = null,
        )
    }

    fun selectCustomStatus() {
        _state.value = _state.value.copy(customMode = true, saveError = null)
    }

    fun updateCustomStatus(value: String) {
        _state.value = _state.value.copy(customMode = true, customStatus = value, saveError = null)
    }

    fun updateReason(value: String) {
        _state.value = _state.value.copy(reason = value, saveError = null)
    }

    fun save() {
        val current = _state.value
        if (current.saving) return

        val status = current.statusToSave
        val reason = current.reason.trim()
        val validationError = when {
            status.isBlank() -> "请选择或输入工作状态。"
            status.length > STATUS_MAX_LENGTH -> "工作状态最多 $STATUS_MAX_LENGTH 个字。"
            reason.length > REASON_MAX_LENGTH -> "备注最多 $REASON_MAX_LENGTH 个字。"
            else -> null
        }
        if (validationError != null) {
            _state.value = current.copy(saveError = validationError)
            return
        }

        viewModelScope.launch {
            _state.value = _state.value.copy(saving = true, saveError = null, error = null, notice = null)
            runCatching {
                apiCall {
                    api.setWorkState(
                        groupId = groupId,
                        body = jsonBody {
                            put("status", status)
                            // The backend normalises an empty reason to null, which is how it clears one.
                            put("reason", reason)
                        },
                    )
                }
                val workState = container.remoteCache.loadRaw("workstate:$groupId") {
                    apiCall { api.getWorkState(groupId) }.string()
                }.value.toResponseBody(null)
                    .objectOrNull()
                    ?.let(ExtraWorkState::fromJson)
                    ?: throw IllegalStateException("工作状态解析失败。")
                val history = runCatching {
                    apiCall { api.getWorkStateHistory(groupId) }.arrayOrNull()
                        ?.let(::parseWorkStateHistory)
                        .orEmpty()
                }.getOrDefault(_state.value.history)
                workState to history
            }.onSuccess { (workState, history) ->
                _state.value = _state.value.copy(
                    saving = false,
                    workState = workState,
                    history = history,
                    selectedStatus = workState.status.takeIf { it.isNotBlank() },
                    customMode = false,
                    customStatus = "",
                    reason = "",
                    notice = "工作状态已更新为「${workState.status}」。",
                )
            }.onFailure { error ->
                _state.value = _state.value.copy(
                    saving = false,
                    saveError = error.message ?: "保存工作状态失败，请重试。",
                )
            }
        }
    }

    private companion object {
        /** Matches `SetGroupWorkStateDto.status` @MaxLength(50). */
        const val STATUS_MAX_LENGTH = 50

        /** Matches `SetGroupWorkStateDto.reason` @MaxLength(500). */
        const val REASON_MAX_LENGTH = 500
    }
}

fun workStateViewModelFactory(
    container: AppContainer,
    groupId: String,
): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            WorkStateViewModel(container, groupId) as T
    }
