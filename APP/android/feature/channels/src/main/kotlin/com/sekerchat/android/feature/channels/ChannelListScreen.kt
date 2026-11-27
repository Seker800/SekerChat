package com.sekerchat.android.feature.channels

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material3.Badge
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Scaffold
import androidx.compose.material3.ScaffoldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.ui.Avatar
import com.sekerchat.android.core.ui.EmptyBox
import com.sekerchat.android.core.ui.ErrorBox
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.formatMessageTime
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun ChannelListScreen(
    container: AppContainer,
    filterKey: String?,
    onClearFilter: () -> Unit,
    onOpenGroup: (String) -> Unit,
    onOpenGroupSettings: (String) -> Unit,
    viewModel: ChannelsViewModel = viewModel(factory = channelsViewModelFactory(container)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val filterName = when {
        filterKey == null -> null
        filterKey == DIRECT_MESSAGE_FILTER -> "私聊"
        else -> state.servers.firstOrNull { it.id == filterKey }?.name
    }
    val rows = remember(state.rows, filterKey, filterName) {
        when {
            filterName == null -> state.rows
            filterKey == DIRECT_MESSAGE_FILTER -> state.rows.filter { it.isDm }
            else -> state.rows.filter { it.group.serverId == filterKey }
        }
    }
    var actionTarget by remember { mutableStateOf<ChannelRowModel?>(null) }
    val sheetState = rememberModalBottomSheetState()

    Scaffold(
        topBar = {
            // Only present while filtered: with no filter the list owns the whole screen.
            if (filterName != null) {
                Surface(tonalElevation = 1.dp) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .statusBarsPadding()
                            .height(48.dp)
                            .padding(start = 16.dp, end = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = filterName,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        TextButton(onClick = onClearFilter) { Text("看全部") }
                    }
                }
            }
        },
        contentWindowInsets = if (filterName == null) WindowInsets(0.dp) else ScaffoldDefaults.contentWindowInsets,
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .then(if (filterName == null) Modifier.statusBarsPadding() else Modifier),
        ) {
            if (state.error != null) {
                InlineNotice(state.error.orEmpty(), isError = true)
            }

            PullToRefreshBox(
                isRefreshing = state.syncing,
                onRefresh = viewModel::refresh,
                modifier = Modifier.fillMaxSize(),
            ) {
                when {
                    state.loading && state.rows.isEmpty() -> LoadingBox()
                    state.error != null && state.rows.isEmpty() -> ErrorBox(
                        message = state.error.orEmpty(),
                        onRetry = viewModel::refresh,
                    )

                    rows.isEmpty() -> EmptyBox(
                        when {
                            filterName == null -> "还没有频道。下拉刷新试试。"
                            filterKey == DIRECT_MESSAGE_FILTER -> "还没有私聊会话。"
                            else -> "这个服务器下还没有频道。"
                        },
                    )

                    else -> LazyColumn(modifier = Modifier.fillMaxSize()) {
                        items(rows, key = { it.group.id }) { row ->
                            ConversationRow(
                                row = row,
                                onOpen = { onOpenGroup(row.group.id) },
                                onLongPress = { actionTarget = row },
                            )
                            HorizontalDivider(thickness = 0.5.dp)
                        }
                    }
                }
            }
        }
    }

    val target = actionTarget
    if (target != null) {
        ModalBottomSheet(
            onDismissRequest = { actionTarget = null },
            sheetState = sheetState,
        ) {
            Column(modifier = Modifier.fillMaxWidth().padding(bottom = 24.dp)) {
                Text(
                    text = target.title,
                    style = MaterialTheme.typography.titleMedium,
                    modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp),
                )
                if (target.serverLabel != null) {
                    Text(
                        text = target.serverLabel,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 24.dp),
                    )
                }
                SheetAction(if (target.isDm) "会话设置" else "频道设置") {
                    actionTarget = null
                    scope.launch { sheetState.hide() }
                    onOpenGroupSettings(target.group.id)
                }
                SheetAction(if (target.group.notificationsMuted) "取消静音" else "静音") {
                    viewModel.toggleMute(target.group.id, !target.group.notificationsMuted)
                    actionTarget = null
                }
                if (!target.isDm) {
                    SheetAction(if (target.group.isArchived) "取消归档" else "归档") {
                        viewModel.toggleArchive(target.group.id, !target.group.isArchived)
                        actionTarget = null
                    }
                }
                SheetAction(if (target.isDm) "退出会话" else "退出频道", destructive = true) {
                    viewModel.leave(target.group.id)
                    actionTarget = null
                }
            }
        }
    }
}

@Composable
private fun SheetAction(
    label: String,
    destructive: Boolean = false,
    onClick: () -> Unit,
) {
    TextButton(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp),
    ) {
        Text(
            text = label,
            color = if (destructive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ConversationRow(
    row: ChannelRowModel,
    onOpen: () -> Unit,
    onLongPress: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.surface)
            .combinedClickable(onClick = onOpen, onLongClick = onLongPress)
            .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // Channels wear their server's icon (square); people stay round.
        Avatar(
            url = if (row.isDm) null else row.group.serverAvatarUrl,
            name = if (row.isDm) row.title else (row.serverLabel ?: row.title),
            size = 48.dp,
            shape = if (row.isDm) CircleShape else RoundedCornerShape(10.dp),
        )

        Spacer(Modifier.width(12.dp))

        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = row.title,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.Normal,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                if (row.group.notificationsMuted) {
                    Spacer(Modifier.width(4.dp))
                    Icon(
                        Icons.Default.NotificationsOff,
                        contentDescription = "已静音",
                        modifier = Modifier.size(13.dp),
                        tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.7f),
                    )
                }
            }
            Spacer(Modifier.height(4.dp))
            Text(
                // Server context reads as a path prefix, so nothing competes with the right edge.
                text = buildAnnotatedString {
                    row.serverLabel?.let { label ->
                        withStyle(SpanStyle(color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.7f))) {
                            append(label)
                        }
                        withStyle(SpanStyle(color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f))) {
                            append(" · ")
                        }
                    }
                    append(row.preview)
                },
                fontSize = 14.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }

        Spacer(Modifier.width(8.dp))

        // Fixed-width right column: time on top, unread below. One straight edge for the whole list.
        Column(
            modifier = Modifier.widthIn(min = 56.dp),
            horizontalAlignment = Alignment.End,
        ) {
            Text(
                text = formatMessageTime(row.time),
                fontSize = 12.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.8f),
                maxLines = 1,
            )
            if (row.group.unreadCount > 0) {
                Spacer(Modifier.height(4.dp))
                Badge {
                    Text(if (row.group.unreadCount > 99) "99+" else row.group.unreadCount.toString())
                }
            }
        }
    }
}
