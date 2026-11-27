package com.sekerchat.android.feature.channels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.model.Group
import com.sekerchat.android.core.model.Server
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class ServerRowModel(
    val server: Server,
    val channelCount: Int,
    val unreadCount: Int,
)

data class ServersUiState(
    val loading: Boolean = true,
    val syncing: Boolean = false,
    val error: String? = null,
    val rows: List<ServerRowModel> = emptyList(),
)

/** The "contacts" tab: servers are picked here, which is why the home list needs no dropdown. */
class ServersViewModel(private val container: AppContainer) : ViewModel() {

    private val _status = MutableStateFlow(ServersUiState())
    val status: StateFlow<ServersUiState> = _status.asStateFlow()

    val state: StateFlow<ServersUiState> = combine(
        _status,
        container.groups.observeServers(),
        container.groups.observeGroups(),
    ) { status, servers, groups ->
        val channelsByServer = groups.filterNot { it.isArchived }.groupBy { it.serverId }
        status.copy(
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
        refresh()
    }

    fun refresh() {
        if (_status.value.syncing) return
        viewModelScope.launch {
            _status.value = _status.value.copy(syncing = true, error = null)
            val result = runCatching { container.groups.syncAll() }
            _status.value = _status.value.copy(
                loading = false,
                syncing = false,
                error = result.exceptionOrNull()?.let { it.message ?: "同步失败，请下拉重试。" },
            )
        }
    }
}

data class ServerChannelsUiState(
    val serverName: String = "",
    val channels: List<Group> = emptyList(),
)

/** One server's channel list, reached from the servers tab. */
class ServerChannelsViewModel(
    private val container: AppContainer,
    private val serverId: String,
) : ViewModel() {

    val state: StateFlow<ServerChannelsUiState> = combine(
        container.groups.observeServers(),
        container.groups.observeGroups(),
    ) { servers, groups ->
        ServerChannelsUiState(
            serverName = servers.firstOrNull { it.id == serverId }?.name.orEmpty(),
            channels = groups
                .filter { it.serverId == serverId && !it.isArchived }
                .sortedByDescending { it.updatedAt ?: "" },
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ServerChannelsUiState())
}

fun serversViewModelFactory(container: AppContainer): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            ServersViewModel(container) as T
    }

fun serverChannelsViewModelFactory(
    container: AppContainer,
    serverId: String,
): androidx.lifecycle.ViewModelProvider.Factory = object : androidx.lifecycle.ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
        ServerChannelsViewModel(container, serverId) as T
}
