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

/** One row of the conversation list: content plus how much server context it needs. */
data class ChannelRowModel(
    val group: Group,
    val isDm: Boolean,
    val title: String,
    val preview: String,
    /** Prefix applied to the preview when two channels share a name and the list is unfiltered. */
    val previewPrefix: String?,
    /** Server name shown quietly at the end of the preview line. */
    val trailingServerName: String?,
    val time: String?,
)

data class ChannelsUiState(
    val loading: Boolean = true,
    val syncing: Boolean = false,
    val error: String? = null,
    val filterServerId: String? = null,
    val filterTitle: String = "全部频道",
    val servers: List<Server> = emptyList(),
    val rows: List<ChannelRowModel> = emptyList(),
)

/**
 * The home list: every conversation (channels and DMs) in one place, newest activity first.
 *
 * Servers are not a navigation level here; they are a filter plus a quiet label on each row, so
 * the channel name stays the primary thing the eye lands on.
 */
class ChannelsViewModel(private val container: AppContainer) : ViewModel() {

    private val _status = MutableStateFlow(ChannelsUiState())
    val status: StateFlow<ChannelsUiState> = _status.asStateFlow()

    private val _filterServerId = MutableStateFlow<String?>(null)

    val state: StateFlow<ChannelsUiState> = combine(
        _status,
        _filterServerId,
        container.groups.observeServers(),
        container.groups.observeGroups(),
    ) { status, requestedFilter, servers, groups ->
        val activeServers = servers.filterNot { it.isArchived }
        val filterId = requestedFilter?.takeIf { id -> activeServers.any { it.id == id } }
        val visible = groups.filterNot { it.isArchived }
        val scoped = if (filterId == null) visible else visible.filter { it.serverId == filterId }

        // Duplicate names only get server context promoted; otherwise the label stays quiet.
        val duplicatedNames = visible.groupingBy { it.name }.eachCount().filterValues { it > 1 }.keys

        val rows = scoped
            .sortedByDescending { it.updatedAt ?: "" }
            .map { group ->
                val serverName = group.serverId?.let { id -> activeServers.firstOrNull { it.id == id }?.name }
                val showServerContext = filterId == null && !group.isDM
                ChannelRowModel(
                    group = group,
                    isDm = group.isDM,
                    title = group.name,
                    preview = group.latestMessage?.text?.takeIf { it.isNotBlank() } ?: "还没有消息",
                    previewPrefix = when {
                        !showServerContext || serverName == null -> null
                        group.name in duplicatedNames -> "$serverName · "
                        else -> null
                    },
                    trailingServerName = if (showServerContext) serverName else null,
                    time = group.updatedAt,
                )
            }

        status.copy(
            servers = activeServers,
            rows = rows,
            filterServerId = filterId,
            filterTitle = filterId?.let { id -> activeServers.firstOrNull { it.id == id }?.name } ?: "全部频道",
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ChannelsUiState())

    init {
        refresh()
    }

    fun selectServer(serverId: String?) {
        _filterServerId.value = serverId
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

    fun toggleMute(groupId: String, muted: Boolean) {
        viewModelScope.launch { runCatching { container.groups.setMuted(groupId, muted) } }
    }

    fun toggleArchive(groupId: String, archived: Boolean) {
        viewModelScope.launch { runCatching { container.groups.setArchived(groupId, archived) } }
    }

    fun leave(groupId: String) {
        viewModelScope.launch { runCatching { container.groups.leave(groupId) } }
    }
}

fun channelsViewModelFactory(container: AppContainer): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            ChannelsViewModel(container) as T
    }
