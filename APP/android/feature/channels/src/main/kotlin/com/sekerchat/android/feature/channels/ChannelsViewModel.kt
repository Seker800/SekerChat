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

/** One row of the conversation list. */
data class ChannelRowModel(
    val group: Group,
    val isDm: Boolean,
    val title: String,
    val preview: String,
    /** Server name for channels; null for DMs, which belong to no server. */
    val serverLabel: String?,
    val time: String?,
)

data class ChannelsUiState(
    val loading: Boolean = true,
    val syncing: Boolean = false,
    val error: String? = null,
    val servers: List<Server> = emptyList(),
    val rows: List<ChannelRowModel> = emptyList(),
)

/**
 * The home list: every conversation (channels and DMs) in one place, newest activity first.
 *
 * Server selection lives in its own tab, so this screen has one job only: show what is talking.
 */
class ChannelsViewModel(private val container: AppContainer) : ViewModel() {

    private val _status = MutableStateFlow(ChannelsUiState())
    val status: StateFlow<ChannelsUiState> = _status.asStateFlow()

    val state: StateFlow<ChannelsUiState> = combine(
        _status,
        container.groups.observeServers(),
        container.groups.observeGroups(),
    ) { status, servers, groups ->
        val activeServers = servers.filterNot { it.isArchived }
        val serverNames = activeServers.associate { it.id to it.name }

        val rows = groups
            .asSequence()
            .filterNot { it.isArchived }
            .sortedByDescending { it.updatedAt ?: "" }
            .map { group ->
                ChannelRowModel(
                    group = group,
                    isDm = group.isDM,
                    title = group.name,
                    preview = group.latestMessage?.text?.takeIf { it.isNotBlank() } ?: "还没有消息",
                    serverLabel = if (group.isDM) null else group.serverId?.let { serverNames[it] },
                    time = group.updatedAt,
                )
            }
            .toList()

        status.copy(servers = activeServers, rows = rows)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ChannelsUiState())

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
