package com.sekerchat.android.feature.channels

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.background
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Chat
import androidx.compose.material3.Badge
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.IconButton
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.ui.SlideDropdownMenu
import com.sekerchat.android.core.ui.Avatar
import com.sekerchat.android.core.ui.EmptyBox
import com.sekerchat.android.core.ui.ErrorBox
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.RefreshableStateBox
import com.sekerchat.android.core.ui.formatMessageTime

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ServersScreen(
    container: AppContainer,
    activeFilter: String?,
    onSelectFilter: (String?) -> Unit,
    onOpenGroup: (String) -> Unit,
    onOpenDiscover: () -> Unit,
    viewModel: ServersViewModel = viewModel(factory = serversViewModelFactory(container)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    var addMenuOpen by remember { mutableStateOf(false) }
    var showCreateChannel by remember { mutableStateOf(false) }
    var showStartDm by remember { mutableStateOf(false) }

    Scaffold(
        topBar = {
            com.sekerchat.android.core.ui.CompactTabHeader(
                title = "服务器",
                actions = {
                    Box {
                        IconButton(onClick = { addMenuOpen = true }) {
                            Icon(Icons.Default.Add, contentDescription = "新建")
                        }
                        SlideDropdownMenu(expanded = addMenuOpen, onDismissRequest = { addMenuOpen = false }) {
                            DropdownMenuItem(
                                text = { Text("新建频道") },
                                onClick = { addMenuOpen = false; showCreateChannel = true },
                            )
                            DropdownMenuItem(
                                text = { Text("发起私聊") },
                                onClick = { addMenuOpen = false; showStartDm = true },
                            )
                            DropdownMenuItem(
                                text = { Text("发现频道") },
                                onClick = { addMenuOpen = false; onOpenDiscover() },
                            )
                        }
                    }
                },
            )
        },
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            if (state.error != null) {
                InlineNotice(state.error.orEmpty(), isError = true)
            }
            PullToRefreshBox(
                isRefreshing = state.refreshing,
                onRefresh = viewModel::refresh,
                modifier = Modifier.fillMaxSize(),
            ) {
                when {
                    state.loading && state.rows.isEmpty() -> LoadingBox()
                    state.error != null && state.rows.isEmpty() -> RefreshableStateBox {
                        ErrorBox(
                            message = state.error.orEmpty(),
                            onRetry = viewModel::refresh,
                        )
                    }

                    state.rows.isEmpty() -> RefreshableStateBox {
                        EmptyBox("还没有加入任何服务器。")
                    }
                    else -> LazyColumn(modifier = Modifier.fillMaxSize()) {
                        item {
                            // Direct messages are a first-class filter, not a server.
                            val isActive = activeFilter == DIRECT_MESSAGE_FILTER
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(MaterialTheme.colorScheme.surface)
                                    .then(
                                        if (isActive) {
                                            Modifier.background(
                                                MaterialTheme.colorScheme.primary.copy(alpha = 0.10f),
                                            )
                                        } else {
                                            Modifier
                                        },
                                    )
                                    .clickable { onSelectFilter(DIRECT_MESSAGE_FILTER) }
                                    .padding(horizontal = 16.dp, vertical = 14.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(46.dp)
                                        .background(
                                            MaterialTheme.colorScheme.primaryContainer,
                                            androidx.compose.foundation.shape.CircleShape,
                                        ),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Icon(
                                        Icons.Default.Chat,
                                        contentDescription = null,
                                        tint = MaterialTheme.colorScheme.onPrimaryContainer,
                                    )
                                }
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = "私聊",
                                        fontSize = 17.sp,
                                        fontWeight = FontWeight.Normal,
                                    )
                                    Spacer(Modifier.height(4.dp))
                                    Text(
                                        text = "${state.directMessageCount} 个会话",
                                        fontSize = 13.sp,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                if (state.directMessageUnread > 0) {
                                    Badge {
                                        Text(
                                            if (state.directMessageUnread > 99) {
                                                "99+"
                                            } else {
                                                state.directMessageUnread.toString()
                                            },
                                        )
                                    }
                                }
                                if (isActive) {
                                    Spacer(Modifier.width(8.dp))
                                    Icon(
                                        Icons.Default.Check,
                                        contentDescription = "正在筛选",
                                        tint = MaterialTheme.colorScheme.primary,
                                    )
                                }
                            }
                            HorizontalDivider(
                                thickness = 0.5.dp,
                                color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.06f),
                            )
                        }

                        items(state.rows, key = { it.server.id }) { row ->
                            val isActive = row.server.id == activeFilter
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .then(
                                        if (isActive) {
                                            Modifier.background(MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.35f))
                                        } else {
                                            Modifier
                                        },
                                    )
                                    .clickable { onSelectFilter(row.server.id) }
                                    .padding(horizontal = 16.dp, vertical = 14.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Avatar(
                                    url = row.server.avatarUrl,
                                    name = row.server.name,
                                    size = 48.dp,
                                    shape = androidx.compose.foundation.shape.CircleShape,
                                )
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = row.server.name,
                                        fontSize = 17.sp,
                                        fontWeight = FontWeight.Normal,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Spacer(Modifier.height(4.dp))
                                    Text(
                                        text = "${row.channelCount} 个频道",
                                        fontSize = 14.sp,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                if (row.unreadCount > 0) {
                                    Badge {
                                        Text(if (row.unreadCount > 99) "99+" else row.unreadCount.toString())
                                    }
                                }
                                if (isActive) {
                                    Spacer(Modifier.width(8.dp))
                                    Icon(
                                        Icons.Default.Check,
                                        contentDescription = "正在筛选",
                                        tint = MaterialTheme.colorScheme.primary,
                                    )
                                }
                            }
                            HorizontalDivider(
                                thickness = 0.5.dp,
                                color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.06f),
                            )
                        }
                    }
                }
            }
        }
    }

    if (showCreateChannel) {
        CreateChannelDialog(
            busy = state.creating,
            error = state.actionError,
            onConfirm = { name ->
                viewModel.createChannel(name) { groupId ->
                    showCreateChannel = false
                    onOpenGroup(groupId)
                }
            },
            onDismiss = { showCreateChannel = false; viewModel.clearActionError() },
        )
    }

    if (showStartDm) {
        StartDirectMessageDialog(
            candidates = state.dmCandidates,
            busy = state.creating,
            error = state.actionError,
            onLoad = viewModel::loadDmCandidates,
            onPick = { userId ->
                viewModel.startDirectMessage(userId) { groupId ->
                    showStartDm = false
                    onOpenGroup(groupId)
                }
            },
            onDismiss = { showStartDm = false; viewModel.clearActionError() },
        )
    }

    if (showCreateChannel) {
        CreateChannelDialog(
            busy = state.creating,
            error = state.actionError,
            onConfirm = { name ->
                viewModel.createChannel(name) { groupId ->
                    showCreateChannel = false
                    onOpenGroup(groupId)
                }
            },
            onDismiss = { showCreateChannel = false; viewModel.clearActionError() },
        )
    }

    if (showStartDm) {
        StartDirectMessageDialog(
            candidates = state.dmCandidates,
            busy = state.creating,
            error = state.actionError,
            onLoad = viewModel::loadDmCandidates,
            onPick = { userId ->
                viewModel.startDirectMessage(userId) { groupId ->
                    showStartDm = false
                    onOpenGroup(groupId)
                }
            },
            onDismiss = { showStartDm = false; viewModel.clearActionError() },
        )
    }
}

/** Filter key used by the home tab for "only direct messages". Server filters use the server id. */
const val DIRECT_MESSAGE_FILTER = "dm"
