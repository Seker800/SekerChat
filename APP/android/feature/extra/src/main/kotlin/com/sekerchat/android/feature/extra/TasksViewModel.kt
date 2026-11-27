package com.sekerchat.android.feature.extra

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.data.SessionState
import com.sekerchat.android.core.network.apiCall
import okhttp3.ResponseBody.Companion.toResponseBody
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

enum class TaskFilter(val label: String) {
    All("全部"),
    Open("待办"),
    Done("已完成"),
}

data class TasksUiState(
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val error: String? = null,
    val notice: String? = null,
    val tasks: List<ExtraTask> = emptyList(),
    val busyTaskIds: Set<String> = emptySet(),
    val filter: TaskFilter = TaskFilter.All,
    val editorOpen: Boolean = false,
    val draft: String = "",
    val editorError: String? = null,
    val creating: Boolean = false,
    /** Non-null while the delete confirmation dialog is open. */
    val pendingDelete: ExtraTask? = null,
) {
    val completedCount: Int get() = tasks.count { it.completed }

    val visibleTasks: List<ExtraTask>
        get() = when (filter) {
            TaskFilter.All -> tasks
            TaskFilter.Open -> tasks.filterNot { it.completed }
            TaskFilter.Done -> tasks.filter { it.completed }
        }
}

/** (b) 任务清单 — list, create, toggle and delete the tasks of one channel. */
class TasksViewModel(
    private val container: AppContainer,
    private val groupId: String,
) : ViewModel() {

    private val api = container.client.service(ExtraTasksApi::class.java)

    private val _state = MutableStateFlow(TasksUiState())
    val state: StateFlow<TasksUiState> = _state.asStateFlow()

    val groupName: StateFlow<String?> = container.groups.observeGroup(groupId)
        .map { group -> group?.name?.takeIf { it.isNotBlank() } }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    /** The server only lets a task's creator delete it, so the UI hides the action for everyone else. */
    val currentUserId: String?
        get() = (container.sessionState.value as? SessionState.LoggedIn)?.user?.id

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
            runCatching { fetchTasks() }
                .onSuccess { tasks ->
                    _state.value = _state.value.copy(
                        loading = false,
                        refreshing = false,
                        tasks = tasks,
                    )
                }
                .onFailure { error ->
                    _state.value = _state.value.copy(
                        loading = false,
                        refreshing = false,
                        error = error.message ?: "加载任务失败，请重试。",
                    )
                }
        }
    }

    private suspend fun fetchTasks(): List<ExtraTask> {
        val body = container.remoteCache.loadRaw("tasks:$groupId") {
            apiCall { api.listTasks(groupId) }.string()
        }.value.toResponseBody(null)
        val array = body.arrayOrNull() ?: throw IllegalStateException("任务数据解析失败。")
        return parseTasks(array)
    }

    fun setFilter(filter: TaskFilter) {
        _state.value = _state.value.copy(filter = filter)
    }

    fun openEditor() {
        _state.value = _state.value.copy(editorOpen = true, draft = "", editorError = null)
    }

    fun closeEditor() {
        if (_state.value.creating) return
        _state.value = _state.value.copy(editorOpen = false, draft = "", editorError = null)
    }

    fun updateDraft(value: String) {
        _state.value = _state.value.copy(draft = value, editorError = null)
    }

    fun create() {
        val trimmed = _state.value.draft.trim()
        when {
            trimmed.isEmpty() -> {
                _state.value = _state.value.copy(editorError = "任务内容不能为空。")
                return
            }

            trimmed.length > TASK_MAX_LENGTH -> {
                _state.value = _state.value.copy(editorError = "任务内容最多 $TASK_MAX_LENGTH 个字。")
                return
            }
        }
        if (_state.value.creating) return

        viewModelScope.launch {
            _state.value = _state.value.copy(creating = true, editorError = null, error = null)
            runCatching {
                apiCall { api.createTask(groupId, jsonBody { put("content", trimmed) }) }
                fetchTasks()
            }.onSuccess { tasks ->
                _state.value = _state.value.copy(
                    creating = false,
                    editorOpen = false,
                    draft = "",
                    tasks = tasks,
                    notice = "已创建任务。",
                )
            }.onFailure { error ->
                _state.value = _state.value.copy(
                    creating = false,
                    editorError = error.message ?: "创建任务失败。",
                )
            }
        }
    }

    fun toggle(task: ExtraTask) {
        if (task.id in _state.value.busyTaskIds) return
        viewModelScope.launch {
            _state.value = _state.value.copy(
                busyTaskIds = _state.value.busyTaskIds + task.id,
                error = null,
                notice = null,
            )
            runCatching {
                apiCall {
                    api.updateTask(
                        groupId = groupId,
                        taskId = task.id,
                        body = jsonBody { put("completed", !task.completed) },
                    )
                }
                fetchTasks()
            }.onSuccess { tasks ->
                _state.value = _state.value.copy(
                    busyTaskIds = _state.value.busyTaskIds - task.id,
                    tasks = tasks,
                    notice = if (task.completed) "任务已重新打开。" else "任务已完成。",
                )
            }.onFailure { error ->
                _state.value = _state.value.copy(
                    busyTaskIds = _state.value.busyTaskIds - task.id,
                    error = error.message ?: "更新任务失败。",
                )
            }
        }
    }

    fun requestDelete(task: ExtraTask) {
        _state.value = _state.value.copy(pendingDelete = task)
    }

    fun cancelDelete() {
        _state.value = _state.value.copy(pendingDelete = null)
    }

    fun confirmDelete() {
        val task = _state.value.pendingDelete ?: return
        if (task.id in _state.value.busyTaskIds) return
        viewModelScope.launch {
            _state.value = _state.value.copy(
                pendingDelete = null,
                busyTaskIds = _state.value.busyTaskIds + task.id,
                error = null,
                notice = null,
            )
            runCatching {
                apiCall { api.deleteTask(groupId, task.id) }
                fetchTasks()
            }.onSuccess { tasks ->
                _state.value = _state.value.copy(
                    busyTaskIds = _state.value.busyTaskIds - task.id,
                    tasks = tasks,
                    notice = "任务已删除。",
                )
            }.onFailure { error ->
                _state.value = _state.value.copy(
                    busyTaskIds = _state.value.busyTaskIds - task.id,
                    error = error.message ?: "删除任务失败。",
                )
            }
        }
    }

    private companion object {
        /** Matches `CreateTaskDto.content` @MaxLength(500). */
        const val TASK_MAX_LENGTH = 500
    }
}

fun tasksViewModelFactory(
    container: AppContainer,
    groupId: String,
): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            TasksViewModel(container, groupId) as T
    }
