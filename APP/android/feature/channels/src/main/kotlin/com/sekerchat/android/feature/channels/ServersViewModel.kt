package com.sekerchat.android.feature.channels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.model.Server
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

data class ServerRowModel(
    val server: Server,
    val channelCount: Int,
    val unreadCount: Int,
)

data class ServersUiState(
    val loading: Boolean = true,
    /** True only while a pull-to-refresh the user started is running. */
    val refreshing: Boolean = false,
    val error: String? = null,
    val rows: List<ServerRowModel> = emptyList(),
    val directMessageCount: Int = 0,
    val directMessageUnread: Int = 0,
    val creating: Boolean = false,
    val actionError: String? = null,
    val dmCandidates: List<com.sekerchat.android.core.model.UserOption> = emptyList(),
)

/** The "contacts" tab: servers are picked here, which is why the home list needs no dropdown. */
class ServersViewModel(private val container: AppContainer) : ViewModel() {

    private val _status = MutableStateFlow(ServersUiState())
    val status: StateFlow<ServersUiState> = _status.asStateFlow()

    // Same rule as the channel list: a sync the user asked for waits for the one in flight and
    // then fetches again, instead of being dropped while the spinner still animates.
    private val syncMutex = Mutex()

    val state: StateFlow<ServersUiState> = combine(
        _status,
        container.groups.observeServers(),
        container.groups.observeGroups(),
    ) { status, servers, groups ->
        val visible = groups.filterNot { it.isArchived }
        val channelsByServer = visible.groupBy { it.serverId }
        val directMessages = visible.filter { it.isDM }
        status.copy(
            directMessageCount = directMessages.size,
            directMessageUnread = directMessages.sumOf { it.unreadCount },
            rows = servers
                .filterNot { it.isArchived }
                .sortedBy { it.name }
                .map { server ->
                    val channels = channelsByServer[server.id].orEmpty()
                    ServerRowModel(
                        server = server,
                        channelCount = channels.size,
                        unreadCount = channels.sumOf { it.unreadCount },
                    )
                },
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ServersUiState())

    init {
        sync(fromPull = false)
    }

    /** Pull-to-refresh: always performs a real fetch. */
    fun refresh() = sync(fromPull = true)

    private fun sync(fromPull: Boolean) {
        viewModelScope.launch {
            _status.value = if (fromPull) {
                _status.value.copy(refreshing = true, error = null)
            } else {
                _status.value.copy(error = null)
            }
            val result = runCatching { syncMutex.withLock { container.groups.syncAll() } }
            _status.value = _status.value.copy(
                loading = false,
                refreshing = false,
                error = result.exceptionOrNull()?.let { it.message ?: "同步失败，请下拉重试。" },
            )
        }
    }
    fun clearActionError() {
        _status.value = _status.value.copy(actionError = null)
    }

    /** Creates a channel and reports the new id so the caller can open it. */
    fun createChannel(name: String, onCreated: (String) -> Unit) {
        val trimmed = name.trim()
        if (trimmed.isEmpty() || _status.value.creating) return
        viewModelScope.launch {
            _status.value = _status.value.copy(creating = true, actionError = null)
            container.groups.createGroup(trimmed, null)
                .onSuccess { groupId ->
                    _status.value = _status.value.copy(creating = false)
                    onCreated(groupId)
                }
                .onFailure { error ->
                    _status.value = _status.value.copy(
                        creating = false,
                        actionError = error.message ?: "创建失败，请重试。",
                    )
                }
        }
    }

    fun loadDmCandidates() {
        viewModelScope.launch {
            container.groups.directMessageCandidates()
                .onSuccess { people -> _status.value = _status.value.copy(dmCandidates = people) }
                .onFailure { error ->
                    _status.value = _status.value.copy(actionError = error.message ?: "加载联系人失败。")
                }
        }
    }

    fun startDirectMessage(userId: String, onOpened: (String) -> Unit) {
        if (_status.value.creating) return
        viewModelScope.launch {
            _status.value = _status.value.copy(creating = true, actionError = null)
            container.groups.openDirectMessage(userId)
                .onSuccess { groupId ->
                    _status.value = _status.value.copy(creating = false)
                    onOpened(groupId)
                }
                .onFailure { error ->
                    _status.value = _status.value.copy(
                        creating = false,
                        actionError = error.message ?: "打开发消息失败。",
                    )
                }
        }
    }
}

fun serversViewModelFactory(container: AppContainer): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            ServersViewModel(container) as T
    }
