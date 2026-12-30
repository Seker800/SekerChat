package com.sekerchat.android.feature.messages

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ContentPaste
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material.icons.filled.OpenInNew
import androidx.compose.material.icons.filled.PhotoLibrary
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.outlined.ContentPaste
import androidx.compose.material.icons.outlined.Folder
import androidx.compose.material.icons.outlined.PhotoLibrary
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.data.SessionState
import com.sekerchat.android.core.data.TimelineItem
import com.sekerchat.android.core.model.Attachment
import com.sekerchat.android.core.model.Message
import com.sekerchat.android.core.realtime.RealtimeState
import com.sekerchat.android.core.ui.ChatIcons
import com.sekerchat.android.core.ui.GlassButton
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.LocalChatColors
import com.sekerchat.android.core.ui.SlideAlertDialog
import com.sekerchat.android.core.ui.SlideDropdownMenu
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MessageScreen(
    container: AppContainer,
    groupId: String,
    onBack: () -> Unit,
    onOpenGroupSettings: () -> Unit,
    onOpenFileShare: (String, String) -> Unit = { _, _ -> },
    onOpenArtifacts: () -> Unit = {},
    onOpenTasks: () -> Unit = {},
    onOpenWorkState: () -> Unit = {},
    onOpenActivity: () -> Unit = {},
    viewModel: MessagesViewModel = viewModel(factory = messagesViewModelFactory(container, groupId)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val session by container.session.state.collectAsStateWithLifecycle()
    val group by remember(container, groupId) { container.groups.observeGroup(groupId) }
        .collectAsStateWithLifecycle(initialValue = null)
    val canUseNotes = (session as? SessionState.LoggedIn)?.user?.role == "SUPER_ADMIN" &&
        group?.let { it.isMember && !it.isDM } == true
    // 新消息平时靠长连接推送；连不上时用户必须看得见，而不是以为频道没人说话。
    val realtimeState by container.realtime.state.collectAsStateWithLifecycle()
    val listState = rememberLazyListState()

    // 回到聊天页（含从后台回来）时补拉一次最新消息，避免断线期间的消息一直不出现。
    LifecycleResumeEffect(viewModel) {
        viewModel.enterScreen()
        onPauseOrDispose { viewModel.leaveScreen() }
    }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var editing by remember { mutableStateOf<Message?>(null) }
    var replyTarget by remember { mutableStateOf<Message?>(null) }
    var caret by remember { mutableStateOf(0) }
    var receiptDialog by remember { mutableStateOf<com.sekerchat.android.core.model.MessageReadReceipt?>(null) }
    var viewing by remember { mutableStateOf<Attachment?>(null) }
    var confirmRevoke by remember { mutableStateOf<Message?>(null) }
    var attachPanelOpen by remember { mutableStateOf(false) }
    androidx.activity.compose.BackHandler(attachPanelOpen) { attachPanelOpen = false }
    val keyboard = androidx.compose.ui.platform.LocalSoftwareKeyboardController.current
    var pendingSaveFile by remember { mutableStateOf<java.io.File?>(null) }

    // "Save to phone" uses the system document picker so the user chooses the destination.
    val createDocument = androidx.activity.compose.rememberLauncherForActivityResult(
        contract = androidx.activity.result.contract.ActivityResultContracts.CreateDocument("*/*"),
    ) { target ->
        val source = pendingSaveFile
        pendingSaveFile = null
        if (target != null && source != null) {
            scope.launch {
                val saved = try {
                    withContext(Dispatchers.IO) {
                        context.contentResolver.openOutputStream(target)?.use { output ->
                            source.inputStream().use { it.copyTo(output) }
                        } != null
                    }
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    false
                }
                android.widget.Toast.makeText(
                    context,
                    if (saved) "已保存" else "保存失败",
                    android.widget.Toast.LENGTH_SHORT,
                ).show()
            }
        }
    }

    // Photos go through the system photo picker (no folder hunting); files keep a document picker.
    val photoPicker = androidx.activity.compose.rememberLauncherForActivityResult(
        contract = androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia(),
    ) { uri ->
        if (uri != null) viewModel.sendAttachment(uri)
    }
    val filePicker = androidx.activity.compose.rememberLauncherForActivityResult(
        contract = androidx.activity.result.contract.ActivityResultContracts.GetContent(),
    ) { uri ->
        if (uri != null) viewModel.sendAttachment(uri)
    }

    val rows = remember(state.items) { buildRows(state.items) }

    // Wait for the viewport to show the new keys before shifting the window again.
    LaunchedEffect(listState, rows, state.canLoadOlder, state.canLoadNewer,
        state.historyFailed, state.loadingOlder, state.movingWindow) {
        if (state.loadingOlder || state.movingWindow || rows.isEmpty()) return@LaunchedEffect
        snapshotFlow {
            val visible = listState.layoutInfo.visibleItemsInfo
            val first = visible.firstOrNull()
            val last = visible.lastOrNull { it.index < rows.size }
            when {
                first == null || last == null || rows.getOrNull(first.index)?.key != first.key -> 0
                state.canLoadNewer && first.index < 5 -> 1
                state.canLoadOlder && !state.historyFailed && last.index >= rows.size - 5 -> -1
                else -> 0
            }
        }.collect { edge ->
            if (edge == 1) viewModel.loadNewer()
            if (edge == -1) viewModel.loadOlder()
        }
    }

    fun saveAttachment(attachment: Attachment) {
        scope.launch {
            container.files
                .download(groupId, attachment.fileId.ifBlank { attachment.id }, attachment.originalName, attachment.size)
                .onSuccess { file ->
                    if (attachment.isImage) {
                        val saved = saveImageToGallery(
                            context,
                            file,
                            attachment.originalName.ifBlank { "image.jpg" },
                            attachment.mimeType,
                        )
                        android.widget.Toast.makeText(
                            context,
                            if (saved) "已保存到相册" else "保存失败",
                            android.widget.Toast.LENGTH_SHORT,
                        ).show()
                    } else {
                        pendingSaveFile = file
                        createDocument.launch(attachment.originalName)
                    }
                }
                .onFailure { error ->
                    android.widget.Toast.makeText(
                        context,
                        error.message ?: "下载失败，请稍后再试。",
                        android.widget.Toast.LENGTH_LONG,
                    ).show()
                }
        }
    }

    fun shareAttachment(attachment: Attachment) {
        scope.launch {
            container.files
                .download(groupId, attachment.fileId.ifBlank { attachment.id }, attachment.originalName, attachment.size)
                .onSuccess { file -> shareFile(context, file, attachment.mimeType) }
                .onFailure { error ->
                    android.widget.Toast.makeText(
                        context,
                        error.message ?: "下载失败，请稍后再试。",
                        android.widget.Toast.LENGTH_LONG,
                    ).show()
                }
        }
    }

    fun openAttachment(attachment: Attachment) {
        downloadAndOpen(container, context, groupId, attachment, scope)
    }

    fun menuFor(attachment: Attachment): List<AttachmentMenuAction> =
        if (attachment.isImage) {
            listOf(
                AttachmentMenuAction(Icons.Default.Share, "转发") { shareAttachment(attachment) },
                AttachmentMenuAction(Icons.Default.Download, "保存") { saveAttachment(attachment) },
            )
        } else {
            listOf(
                AttachmentMenuAction(Icons.Default.OpenInNew, "打开") { openAttachment(attachment) },
                AttachmentMenuAction(Icons.Default.Link, "分享链接") {
                    onOpenFileShare(attachment.fileId.ifBlank { attachment.id }, attachment.originalName)
                },
                AttachmentMenuAction(Icons.Default.Download, "保存") { saveAttachment(attachment) },
                AttachmentMenuAction(Icons.Default.Share, "转发") { shareAttachment(attachment) },
            )
        }

    val attachEntries = listOf(
        AttachmentMenuAction(Icons.Outlined.PhotoLibrary, "相册") {
            photoPicker.launch(
                androidx.activity.result.PickVisualMediaRequest(
                    androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia.ImageOnly,
                ),
            )
        },
        AttachmentMenuAction(Icons.Outlined.Folder, "文件") { filePicker.launch("*/*") },
        AttachmentMenuAction(Icons.Outlined.ContentPaste, "粘贴") {
            val clipboard = context.getSystemService(android.content.ClipboardManager::class.java)
            val uri = clipboard?.primaryClip
                ?.takeIf { it.itemCount > 0 }
                ?.getItemAt(0)
                ?.uri
                ?.takeIf { (context.contentResolver.getType(it) ?: "").startsWith("image/") }
            if (uri != null) {
                viewModel.sendAttachment(uri)
            } else {
                android.widget.Toast.makeText(
                    context,
                    "剪贴板里没有图片",
                    android.widget.Toast.LENGTH_SHORT,
                ).show()
            }
        },
    )

    Scaffold(
        containerColor = LocalChatColors.current.listBackground,
        topBar = {
            CenterAlignedTopAppBar(
                modifier = Modifier.padding(horizontal = 6.dp),
                colors = androidx.compose.material3.TopAppBarDefaults.topAppBarColors(
                    containerColor = LocalChatColors.current.listBackground,
                ),
                title = {
                    Column(
                        Modifier.heightIn(min = 48.dp).clickable(
                            onClickLabel = "打开频道详情", onClick = onOpenGroupSettings,
                        ),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                state.groupName.ifBlank { "频道" }, fontSize = 17.sp,
                                fontWeight = FontWeight.SemiBold, lineHeight = 22.sp,
                                maxLines = 1, overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f, fill = false),
                            )
                            Icon(ChatIcons.next, null, Modifier.size(15.dp))
                            if (state.muted) Icon(Icons.Default.NotificationsOff, "已静音", Modifier.size(15.dp))
                        }
                        if (state.members.isNotEmpty()) {
                            Text(
                                "${state.members.size} 位成员", color = MaterialTheme.colorScheme.onSurfaceVariant,
                                fontSize = 12.sp, lineHeight = 16.sp, maxLines = 1,
                            )
                        }
                    }
                },
                navigationIcon = { GlassButton(ChatIcons.back, "返回", onBack) },
                actions = {
                    var toolsOpen by remember { mutableStateOf(false) }
                    GlassButton(ChatIcons.more, "频道工具") { toolsOpen = true }
                    SlideDropdownMenu(expanded = toolsOpen, onDismissRequest = { toolsOpen = false }) {
                        DropdownMenuItem(
                            text = { Text("群产物") },
                            onClick = { toolsOpen = false; onOpenArtifacts() },
                        )
                        if (canUseNotes) {
                            DropdownMenuItem(
                                text = { Text("备注") },
                                onClick = { toolsOpen = false; onOpenTasks() },
                            )
                        }
                        DropdownMenuItem(
                            text = { Text("工作状态") },
                            onClick = { toolsOpen = false; onOpenWorkState() },
                        )
                        DropdownMenuItem(
                            text = { Text("活跃日历") },
                            onClick = { toolsOpen = false; onOpenActivity() },
                        )
                    }
                },
            )
        },
        bottomBar = {
            Column(modifier = Modifier.navigationBarsPadding().imePadding()) {
                val mentionMatches = remember(state.draft, state.members, caret) {
                    mentionSuggestions(state.draft, state.members, caret = caret)
                }
                if (mentionMatches.isNotEmpty()) {
                    MentionSuggestionList(
                        members = mentionMatches,
                        onPick = { member -> viewModel.updateDraft(insertMention(state.draft, member)) },
                    )
                }
                val replying = replyTarget
                if (replying != null) {
                    ReplyPreviewBar(
                        name = replying.sender?.displayName ?: "成员",
                        preview = replying.text.take(80),
                        onCancel = { replyTarget = null },
                    )
                }
                Composer(
                    draft = state.draft,
                    onDraftChange = { text -> caret = text.length; viewModel.updateDraft(text) },
                    onCaretChange = { caret = it },
                    onSend = {
                        viewModel.sendText(state.draft, replyTarget?.id)
                        replyTarget = null
                    },
                    onAttach = {
                        keyboard?.hide()
                        attachPanelOpen = !attachPanelOpen
                    },
                    uploadLabel = state.uploadLabel,
                    enabled = !state.sending,
                )
                if (attachPanelOpen) {
                    AttachPanel(
                        entries = attachEntries,
                        onSelected = { entry ->
                            attachPanelOpen = false
                            entry.onClick()
                        },
                    )
                }
            }
        },
    ) { padding ->
        androidx.compose.foundation.layout.Column(
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            if (realtimeState != RealtimeState.Connected) {
                RealtimeBanner(
                    connecting = realtimeState == RealtimeState.Connecting,
                    syncing = state.syncing,
                    onSync = {
                        container.reconnectRealtime()
                        viewModel.refresh()
                    },
                )
            }
            androidx.compose.foundation.layout.BoxWithConstraints(
                modifier = Modifier.fillMaxSize(),
            ) {
                val screenWidth = maxWidth
                when {
                    state.loadingInitial && state.items.isEmpty() -> LoadingBox(label = "正在加载消息…")
                    state.items.isEmpty() -> Text(
                        text = "还没有消息，打个招呼吧。",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.align(Alignment.Center),
                    )
                    else -> LazyColumn(
                        state = listState,
                        reverseLayout = true,
                        modifier = Modifier.fillMaxSize(),
                        // Bubbles hug both edges like the messenger; the row itself owns the 12dp margin.
                        contentPadding = PaddingValues(vertical = 8.dp),
                    ) {
                        items(rows.size, key = { rows[it].key }, contentType = { rows[it]::class }) { index ->
                            when (val row = rows[index]) {
                                is Row.Time -> DaySeparator(row.label)
                                is Row.Item -> when (val entry = row.entry) {
                                    is TimelineItem.Confirmed -> MessageBubble(
                                        message = entry.message,
                                        showSender = row.showSender,
                                        maxBubbleWidth = (screenWidth * 0.74f).coerceAtMost(560.dp),
                                        isMine = entry.message.senderId == state.currentUserId,
                                        resolveUrl = container.files::resolveUrl,
                                        onOpenImage = { viewing = it },
                                        menuActions = ::menuFor,
                                        onOpenFile = { attachment -> downloadAndOpen(container, context, groupId, attachment, scope) },
                                        onEdit = { editing = entry.message },
                                        onRevoke = { confirmRevoke = entry.message },
                                        onReply = { replyTarget = entry.message },
                                        onShowReceipt = { receiptDialog = it },
                                    )

                                    is TimelineItem.Pending -> PendingBubble(
                                        pending = entry.pending,
                                        onRetry = { viewModel.retry(entry.pending.clientMessageId) },
                                    )
                                }
                            }
                        }
                        if (state.historyFailed) {
                            item {
                                TextButton(onClick = viewModel::loadOlder, modifier = Modifier.fillMaxWidth()) {
                                    Text("历史消息加载失败，点击重试")
                                }
                            }
                        }
                        if (state.loadingOlder) {
                            item {
                                Box(Modifier.fillMaxWidth().padding(12.dp)) {
                                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                                }
                            }
                        }
                    }
                }

                if (state.error != null) {
                    Surface(
                        color = MaterialTheme.colorScheme.errorContainer,
                        modifier = Modifier.align(Alignment.TopCenter).fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = state.error.orEmpty(),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onErrorContainer,
                                modifier = Modifier.weight(1f),
                            )
                            TextButton(onClick = viewModel::refresh) { Text("重试") }
                            TextButton(onClick = viewModel::clearError) { Text("知道了") }
                        }
                    }
                }
            }
        }
    }

    val viewingAttachment = viewing
    if (viewingAttachment != null) {
        ImageViewerDialog(
            attachment = viewingAttachment,
            resolveUrl = container.files::resolveUrl,
            actions = menuFor(viewingAttachment),
            onDismiss = { viewing = null },
        )
    }

    receiptDialog?.let { receipt ->
        ReadReceiptDialog(receipt = receipt, onDismiss = { receiptDialog = null })
    }

    val editingMessage = editing
    if (editingMessage != null) {
        var text by remember(editingMessage.id) { mutableStateOf(editingMessage.text) }
        SlideAlertDialog(
            onDismissRequest = { editing = null },
            title = { Text("编辑消息") },
            text = {
                OutlinedTextField(
                    value = text,
                    onValueChange = { text = it },
                    modifier = Modifier.fillMaxWidth(),
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.edit(editingMessage.id, text)
                        editing = null
                    },
                    enabled = text.isNotBlank(),
                ) { Text("保存") }
            },
            dismissButton = { TextButton(onClick = { editing = null }) { Text("取消") } },
        )
    }

    val revoking = confirmRevoke
    if (revoking != null) {
        SlideAlertDialog(
            onDismissRequest = { confirmRevoke = null },
            title = { Text("撤回这条消息？") },
            text = { Text("撤回后，别人会看到一条撤回提示。") },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.revoke(revoking.id)
                        confirmRevoke = null
                    },
                ) { Text("撤回", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmRevoke = null }) { Text("取消") } },
        )
    }
}

/**
 * 只有长连接不在时才出现的同步条。
 *
 * 新消息平时靠 WebSocket 推送，连接断了就直说、并给一个真的会发 HTTP 请求的按钮，
 * 而不是让用户下拉几次只看到拉伸动画。
 */
@Composable
private fun RealtimeBanner(
    connecting: Boolean,
    syncing: Boolean,
    onSync: () -> Unit,
) {
    Surface(
        color = MaterialTheme.colorScheme.secondaryContainer,
        shape = RoundedCornerShape(16.dp),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 4.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(enabled = !syncing) { onSync() }
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = when {
                    syncing -> "正在同步最新消息…"
                    connecting -> "正在重连 · 轻点同步"
                    else -> "连接已断开，新消息可能延迟 · 轻点同步"
                },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSecondaryContainer,
                modifier = Modifier.weight(1f),
            )
            if (syncing) {
                CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
            }
        }
    }
}
