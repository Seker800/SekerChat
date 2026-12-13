package com.sekerchat.android.feature.channels

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.data.GroupsRepository
import com.sekerchat.android.core.model.DiscoverableGroup
import com.sekerchat.android.core.ui.Avatar
import com.sekerchat.android.core.ui.InlineNotice
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class DiscoverUiState(
    val loading: Boolean = true,
    val error: String? = null,
    val groups: List<DiscoverableGroup> = emptyList(),
    val joining: String? = null,
)

class DiscoverViewModel(private val repository: GroupsRepository) : ViewModel() {
    private val _state = MutableStateFlow(DiscoverUiState())
    val state: StateFlow<DiscoverUiState> = _state.asStateFlow()

    init {
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            _state.value = _state.value.copy(loading = true, error = null)
            repository.discoverGroups()
                .onSuccess { groups ->
                    _state.value = _state.value.copy(loading = false, groups = groups)
                }
                .onFailure { error ->
                    _state.value = _state.value.copy(
                        loading = false,
                        error = error.message ?: "加载可加入的频道失败。",
                    )
                }
        }
    }

    fun join(groupId: String, onJoined: (String) -> Unit) {
        if (_state.value.joining != null) return
        viewModelScope.launch {
            _state.value = _state.value.copy(joining = groupId)
            repository.joinGroup(groupId)
                .onSuccess { joinedId ->
                    _state.value = _state.value.copy(joining = null)
                    onJoined(joinedId)
                }
                .onFailure { error ->
                    _state.value = _state.value.copy(
                        joining = null,
                        error = error.message ?: "加入失败，请重试。",
                    )
                }
        }
    }
}

fun discoverViewModelFactory(container: AppContainer): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            DiscoverViewModel(container.groups) as T
    }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DiscoverScreen(
    container: AppContainer,
    onBack: () -> Unit,
    onOpenGroup: (String) -> Unit,
    viewModel: DiscoverViewModel = viewModel(factory = discoverViewModelFactory(container)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("发现频道") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回")
                    }
                },
            )
        },
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            state.error?.let { InlineNotice(it, isError = true) }
            when {
                state.loading && state.groups.isEmpty() -> Box(
                    modifier = Modifier.fillMaxSize(),
                    contentAlignment = Alignment.Center,
                ) { Text("正在加载…") }

                state.groups.isEmpty() -> Box(
                    modifier = Modifier.fillMaxSize(),
                    contentAlignment = Alignment.Center,
                ) { Text("没有可以加入的频道。") }

                else -> LazyColumn(modifier = Modifier.fillMaxSize()) {
                    items(state.groups, key = { it.id }) { group ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable(enabled = group.isCurrentUserMember) { onOpenGroup(group.id) }
                                .padding(horizontal = 16.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Avatar(
                                url = group.serverAvatarUrl,
                                name = group.name,
                                size = 44.dp,
                            )
                            Spacer(Modifier.width(12.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = group.name,
                                    style = MaterialTheme.typography.bodyLarge,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = "${group.memberCount} 位成员",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            when {
                                group.isCurrentUserMember -> TextButton(onClick = { onOpenGroup(group.id) }) {
                                    Text("打开")
                                }
                                group.canSelfJoin -> TextButton(
                                    onClick = { viewModel.join(group.id) { onOpenGroup(it) } },
                                    enabled = state.joining == null,
                                ) { Text(if (state.joining == group.id) "加入中…" else "加入") }

                                else -> Text(
                                    text = "仅限邀请",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
