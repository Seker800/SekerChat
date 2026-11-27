package com.sekerchat.android.feature.channels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.data.SessionState
import com.sekerchat.android.core.model.Group
import com.sekerchat.android.core.model.Server
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class ChannelsUiState(
    val loading: Boolean = true,
    val syncing: Boolean = false,
    val error: String? = null,
    val selectedServerId: String? = null,
    val servers: List<Server> = emptyList(),
    val groups: List<Group> = emptyList(),
)

/**
 * Channel list state.
 *
 * The list is read from Room (instant, offline-friendly) while [refresh] pulls server truth; a
 * failure never hides already-cached channels.
 */
class ChannelsViewModel(private val container: AppContainer) : ViewModel() {

    private val _status = MutableStateFlow(ChannelsUiState())
    val status: StateFlow<ChannelsUiState> = _status.asStateFlow()

    private val _selectedServerId = MutableStateFlow<String?>(null)

    val state: StateFlow<ChannelsUiState> = combine(
        _status,
        _selectedServerId,
        container.groups.observeServers(),
        container.groups.observeGroups(),
    ) { status, selectedServerId, servers, groups ->
        status.copy(
            servers = servers.filterNot { it.isArchived },
            groups = groups
                .filter { group -> selectedServerId == null || group.serverId == selectedServerId }
                .sortedWith(compareByDescending<Group> { it.unreadCount > 0 }.thenByDescending { it.updatedAt ?: "" }),
            selectedServerId = selectedServerId,
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ChannelsUiState())

    init {
        refresh()
    }

    fun selectServer(serverId: String?) {
        _selectedServerId.value = serverId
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

    fun currentUserId(): String? = (container.session.state.value as? SessionState.LoggedIn)?.user?.id
}
