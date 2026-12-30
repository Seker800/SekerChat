package com.sekerchat.android.feature.channels

import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material3.Badge
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.model.ThemeMode
import com.sekerchat.android.core.ui.Avatar
import com.sekerchat.android.core.ui.ChatIcons
import com.sekerchat.android.core.ui.CompactTabHeader
import com.sekerchat.android.core.ui.EmptyBox
import com.sekerchat.android.core.ui.ErrorBox
import com.sekerchat.android.core.ui.GlassButton
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.RefreshableStateBox
import com.sekerchat.android.core.ui.formatMessageTime
import kotlinx.coroutines.launch

internal fun visibleConversations(
    rows: List<ChannelRowModel>,
    direct: Boolean,
    serverId: String?,
    search: String?,
): List<ChannelRowModel> {
    val query = search.orEmpty().trim()
    return rows.filter { row ->
        row.isDm == direct &&
            (direct || serverId == null || row.group.serverId == serverId) &&
            row.title.contains(query, ignoreCase = true)
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun ChannelListScreen(
    container: AppContainer,
    filterKey: String?,
    bottomClearance: Dp,
    onFilter: (String?) -> Unit,
    onManageServers: () -> Unit,
    onOpenGroup: (String) -> Unit,
    onOpenGroupSettings: (String) -> Unit,
    viewModel: ChannelsViewModel = viewModel(factory = channelsViewModelFactory(container)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val direct = filterKey == DIRECT_MESSAGE_FILTER
    val server = state.servers.firstOrNull { it.id == filterKey }
    var search by rememberSaveable(direct) { mutableStateOf<String?>(null) }
    BackHandler(search != null) { search = null }
    val rows = remember(state.rows, direct, server, search) {
        visibleConversations(state.rows, direct, server?.id, search)
    }
    var actionTarget by remember { mutableStateOf<ChannelRowModel?>(null) }
    val sheetState = rememberModalBottomSheetState()

    Scaffold(
        topBar = {
            Column {
                CompactTabHeader(if (direct) "私聊" else "SekerChat") {
                    GlassButton(if (search == null) ChatIcons.search else Icons.Default.Close, "搜索会话") {
                        search = if (search == null) "" else null
                    }
                    val dark = MaterialTheme.colorScheme.background.luminance() < 0.5f
                    GlassButton(if (dark) ChatIcons.sun else ChatIcons.moon, "切换深浅外观") {
                        scope.launch { container.settings.setThemeMode(if (dark) ThemeMode.Light else ThemeMode.Dark) }
                    }
                    GlassButton(ChatIcons.more, "服务器管理与新建会话", onManageServers)
                }
                if (!direct) {
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 14.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        item {
                            ServerPill("收件箱", server == null, inbox = true) { onFilter(null) }
                        }
                        items(state.servers, key = { it.id }) { entry ->
                            ServerPill(entry.name, server?.id == entry.id) { onFilter(entry.id) }
                        }
                    }
                }
                search?.let { query ->
                    val focus = remember { FocusRequester() }
                    LaunchedEffect(Unit) { focus.requestFocus() }
                    OutlinedTextField(
                        value = query, onValueChange = { search = it }, singleLine = true,
                        placeholder = { Text(if (direct) "搜索私聊" else "搜索当前列表中的频道") },
                        modifier = Modifier.fillMaxWidth().focusRequester(focus).padding(horizontal = 14.dp, vertical = 6.dp),
                        shape = RoundedCornerShape(24.dp),
                    )
                }
            }
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) {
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

                    rows.isEmpty() -> RefreshableStateBox {
                        EmptyBox(
                            when {
                                !search.isNullOrBlank() -> "没有匹配的会话。"
                                !direct && server == null -> "还没有频道。下拉刷新试试。"
                                filterKey == DIRECT_MESSAGE_FILTER -> "还没有私聊会话。"
                                else -> "这个服务器下还没有频道。"
                            },
                        )
                    }

                    else -> androidx.compose.runtime.key(direct, server?.id, search) {
                        LazyColumn(
                            modifier = Modifier.fillMaxSize(),
                            contentPadding = PaddingValues(
                                start = 14.dp, end = 14.dp, top = 8.dp, bottom = bottomClearance + 8.dp,
                            ),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            items(rows, key = { it.group.id }) { row ->
                                ConversationRow(
                                    row = row,
                                    onOpen = { onOpenGroup(row.group.id) },
                                    onLongPress = { actionTarget = row },
                                )
                            }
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
    if (row.group.hasCover) {
        ChannelCover(
            row.group,
            Modifier.combinedClickable(onClick = onOpen, onLongClick = onLongPress),
            time = formatMessageTime(row.time),
        )
        return
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(MaterialTheme.colorScheme.surface)
            .combinedClickable(onClick = onOpen, onLongClick = onLongPress)
            .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Avatar(
            url = if (row.isDm) null else row.group.serverAvatarUrl,
            name = row.title,
            size = 48.dp,
            shape = if (row.isDm) CircleShape else RoundedCornerShape(14.dp),
        )

        Spacer(Modifier.width(12.dp))

        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = row.title,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold,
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

@Composable
private fun ServerPill(name: String, selected: Boolean, inbox: Boolean = false, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val background by animateColorAsState(if (selected) colors.onSurface else colors.surface)
    val foreground by animateColorAsState(if (selected) colors.surface else colors.onSurface)
    Row(
        Modifier.height(48.dp).clip(CircleShape).selectable(selected, role = Role.Tab, onClick = onClick)
            .padding(vertical = 5.dp).background(background, CircleShape).padding(horizontal = 15.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (inbox) Icon(ChatIcons.inbox, null, Modifier.size(17.dp), tint = foreground)
        Text(
            name, Modifier.widthIn(max = 170.dp), color = foreground, fontSize = 14.sp,
            fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis,
        )
    }
}
