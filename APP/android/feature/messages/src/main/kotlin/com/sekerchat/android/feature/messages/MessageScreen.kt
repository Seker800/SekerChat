package com.sekerchat.android.feature.messages

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.automirrored.filled.Reply
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentPaste
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.OpenInNew
import androidx.compose.material.icons.filled.PhotoLibrary
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.material3.Scaffold
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.data.PendingMessage
import com.sekerchat.android.core.data.TimelineItem
import com.sekerchat.android.core.model.Attachment
import com.sekerchat.android.core.model.GroupMember
import com.sekerchat.android.core.model.Message
import com.sekerchat.android.core.realtime.RealtimeState
import com.sekerchat.android.core.ui.SlideDropdownMenu
import com.sekerchat.android.core.ui.SlideAlertDialog
import com.sekerchat.android.core.ui.Avatar
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.RemoteImage
import com.sekerchat.android.core.ui.dayKey
import com.sekerchat.android.core.ui.formatDayLabel
import com.sekerchat.android.core.ui.Avatar
import com.sekerchat.android.core.ui.LocalChatColors
import com.sekerchat.android.core.ui.formatFileSize
import com.sekerchat.android.core.ui.formatMessageTime
import com.sekerchat.android.core.ui.messageText
import kotlinx.coroutines.launch

private sealed interface Row {
    data class Item(val entry: TimelineItem, val showSender: Boolean) : Row
    data class Time(val key: String, val label: String) : Row
}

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
    // 新消息平时靠长连接推送；连不上时用户必须看得见，而不是以为频道没人说话。
    val realtimeState by container.realtime.state.collectAsStateWithLifecycle()
    val listState = rememberLazyListState()

    // 回到聊天页（含从后台回来）时补拉一次最新消息，避免断线期间的消息一直不出现。
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { viewModel.refresh() }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var editing by remember { mutableStateOf<Message?>(null) }
    var replyTarget by remember { mutableStateOf<Message?>(null) }
    var caret by remember { mutableStateOf(0) }
    var receiptDialog by remember { mutableStateOf<com.sekerchat.android.core.model.MessageReadReceipt?>(null) }
    var viewing by remember { mutableStateOf<Attachment?>(null) }
    var confirmRevoke by remember { mutableStateOf<Message?>(null) }
    var attachPanelOpen by remember { mutableStateOf(false) }
    val keyboard = androidx.compose.ui.platform.LocalSoftwareKeyboardController.current
    var pendingSaveFile by remember { mutableStateOf<java.io.File?>(null) }

    // "Save to phone" uses the system document picker so the user chooses the destination.
    val createDocument = androidx.activity.compose.rememberLauncherForActivityResult(
        contract = androidx.activity.result.contract.ActivityResultContracts.CreateDocument("*/*"),
    ) { target ->
        val source = pendingSaveFile
        pendingSaveFile = null
        if (target != null && source != null) {
            val saved = runCatching {
                context.contentResolver.openOutputStream(target)?.use { output ->
                    source.inputStream().use { it.copyTo(output) }
                } != null
            }.getOrDefault(false)
            android.widget.Toast.makeText(
                context,
                if (saved) "已保存" else "保存失败",
                android.widget.Toast.LENGTH_SHORT,
            ).show()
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

    // Count rendered rows (including time labels), not just messages.
    LaunchedEffect(listState, state.canLoadOlder, rows.size, state.historyFailed, state.loadingOlder) {
        if (!state.canLoadOlder || state.historyFailed || state.loadingOlder || rows.isEmpty()) return@LaunchedEffect
        snapshotFlow { listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: -1 }
            .collect { last ->
                if (last >= 0 && last >= rows.size - 2) viewModel.loadOlder()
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
        AttachmentMenuAction(Icons.Default.PhotoLibrary, "相册") {
            photoPicker.launch(
                androidx.activity.result.PickVisualMediaRequest(
                    androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia.ImageOnly,
                ),
            )
        },
        AttachmentMenuAction(Icons.Default.Folder, "文件") { filePicker.launch("*/*") },
        AttachmentMenuAction(Icons.Default.ContentPaste, "粘贴") {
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
            androidx.compose.material3.CenterAlignedTopAppBar(
                title = {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            text = state.groupName.ifBlank { "频道" },
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        if (state.muted) {
                            Spacer(Modifier.width(6.dp))
                            Icon(
                                Icons.Default.NotificationsOff,
                                contentDescription = "已静音",
                                modifier = Modifier.size(16.dp),
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回")
                    }
                },
                actions = {
                    var toolsOpen by remember { mutableStateOf(false) }
                    IconButton(onClick = { toolsOpen = true }) {
                        Icon(Icons.Default.MoreVert, contentDescription = "频道工具")
                    }
                    SlideDropdownMenu(expanded = toolsOpen, onDismissRequest = { toolsOpen = false }) {
                        DropdownMenuItem(
                            text = { Text("群产物") },
                            onClick = { toolsOpen = false; onOpenArtifacts() },
                        )
                        DropdownMenuItem(
                            text = { Text("任务清单") },
                            onClick = { toolsOpen = false; onOpenTasks() },
                        )
                        DropdownMenuItem(
                            text = { Text("工作状态") },
                            onClick = { toolsOpen = false; onOpenWorkState() },
                        )
                        DropdownMenuItem(
                            text = { Text("活跃日历") },
                            onClick = { toolsOpen = false; onOpenActivity() },
                        )
                    }
                    IconButton(onClick = onOpenGroupSettings) {
                        Icon(Icons.Default.Settings, contentDescription = "频道设置")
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
                        items(rows.size) { index ->
                            when (val row = rows[index]) {
                                is Row.Time -> DaySeparator(row.label)
                                is Row.Item -> when (val entry = row.entry) {
                                    is TimelineItem.Confirmed -> MessageBubble(
                                        message = entry.message,
                                        showSender = row.showSender,
                                        maxBubbleWidth = (screenWidth * 0.62f).coerceAtMost(560.dp),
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

private const val TIME_GAP_MILLIS = 5 * 60 * 1000L

/** WeChat-style rows: a centred time label on a >=5 minute gap or a new day; nothing per message. */
private fun buildRows(items: List<TimelineItem>): List<Row> {
    val rows = mutableListOf<Row>()
    items.forEachIndexed { index, item ->
        val createdAt = when (item) {
            is TimelineItem.Confirmed -> item.message.createdAt
            is TimelineItem.Pending -> item.pending.createdAt
        }
        val olderCreatedAt = items.getOrNull(index + 1)?.let {
            when (it) {
                is TimelineItem.Confirmed -> it.message.createdAt
                is TimelineItem.Pending -> it.pending.createdAt
            }
        }
        val current = dayKey(createdAt)
        val previousDay = dayKey(olderCreatedAt)
        val gap = runCatching {
            java.time.Instant.parse(createdAt).toEpochMilli() -
                java.time.Instant.parse(olderCreatedAt ?: "").toEpochMilli()
        }.getOrNull()
        val showTime = olderCreatedAt == null ||
            current != previousDay ||
            (gap != null && gap >= TIME_GAP_MILLIS)

        val senderId = when (item) {
            is TimelineItem.Confirmed -> item.message.senderId
            is TimelineItem.Pending -> null
        }
        val olderSenderId = items.getOrNull(index + 1)?.let {
            when (it) {
                is TimelineItem.Confirmed -> it.message.senderId
                is TimelineItem.Pending -> "pending"
            }
        }
        rows += Row.Item(item, showSender = senderId != olderSenderId)
        if (showTime) rows += Row.Time(current ?: createdAt, formatChatTimeLabel(createdAt))
    }
    return rows
}

/** `HH:mm` today, `昨天 HH:mm` yesterday, otherwise `M月d日 HH:mm`. */
private fun formatChatTimeLabel(raw: String): String {
    val instant = runCatching { java.time.Instant.parse(raw) }.getOrNull() ?: return raw
    val zone = java.time.ZoneId.systemDefault()
    val date = instant.atZone(zone).toLocalDate()
    val today = java.time.LocalDate.now(zone)
    val clock = java.time.format.DateTimeFormatter.ofPattern("HH:mm").format(instant.atZone(zone))
    return when (date) {
        today -> clock
        today.minusDays(1) -> "昨天 $clock"
        else -> java.time.format.DateTimeFormatter.ofPattern("M月d日").format(date) + " " + clock
    }
}

@Composable
private fun DaySeparator(label: String) {
    Box(modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp), contentAlignment = Alignment.Center) {
        Surface(
            color = MaterialTheme.colorScheme.surfaceVariant,
            shape = RoundedCornerShape(12.dp),
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
            )
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MessageBubble(
    message: Message,
    showSender: Boolean = true,
    maxBubbleWidth: androidx.compose.ui.unit.Dp = 280.dp,
    isMine: Boolean,
    resolveUrl: (String?) -> String?,
    onOpenImage: (Attachment) -> Unit,
    menuActions: (Attachment) -> List<AttachmentMenuAction>,
    onOpenFile: (Attachment) -> Unit,
    onEdit: () -> Unit,
    onRevoke: () -> Unit,
    onReply: () -> Unit,
    onShowReceipt: (com.sekerchat.android.core.model.MessageReadReceipt) -> Unit,
) {
    var menuOpen by remember { mutableStateOf(false) }
    val context = LocalContext.current
    val senderName = message.sender?.displayName ?: message.sender?.email ?: "未知用户"

    // SYSTEM rows are notices ("X 创建了任务"), not somebody's message: centre them, no bubble.
    if (message.type.equals("SYSTEM", ignoreCase = true) || message.type.equals("system", ignoreCase = true)) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 24.dp, vertical = 6.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = message.text,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
        }
        return
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 4.dp),
        horizontalArrangement = if (isMine) Arrangement.End else Arrangement.Start,
    ) {
        if (!isMine) {
            Avatar(url = message.sender?.avatarUrl, name = senderName, size = 40.dp)
            Spacer(Modifier.width(8.dp))
        }

        Column(horizontalAlignment = if (isMine) Alignment.End else Alignment.Start) {
            if (!isMine && showSender) {
                Text(
                    text = senderName,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            val chat = LocalChatColors.current
            val bubbleColor = if (isMine) chat.ownBubble else chat.otherBubble
            val bubbleText = if (isMine) chat.ownText else chat.otherText
            val imageOnly = message.attachment?.isImage == true && message.text.isBlank()
            Box {
                Column(
                    modifier = Modifier
                        .widthIn(max = maxBubbleWidth)
                        .then(
                            if (imageOnly) {
                                Modifier
                            } else {
                                Modifier.background(color = bubbleColor, shape = RoundedCornerShape(6.dp))
                            },
                        )
                        .combinedClickable(
                            onClick = {},
                            onLongClick = { menuOpen = true },
                        )
                        .padding(
                            horizontal = if (imageOnly) 0.dp else 12.dp,
                            vertical = if (imageOnly) 0.dp else 9.dp,
                        ),
                ) {
                    if (message.isRevoked) {
                        Text(
                            text = "这条消息已撤回",
                            style = MaterialTheme.typography.bodySmall,
                            color = if (isMine) chat.ownText.copy(alpha = 0.7f) else chat.otherText.copy(alpha = 0.7f),
                        )
                    } else {
                        val attachment = message.attachment
                        if (attachment != null) {
                            AttachmentView(
                                attachment = attachment,
                                resolveUrl = resolveUrl,
                                onOpenImage = onOpenImage,
                                onOpenFile = onOpenFile,
                                menuActions = menuActions,
                                onQuote = onReply,
                            )
                        }
                        message.replyTo?.let { quoted ->
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(
                                        color = (if (isMine) Color.Black else MaterialTheme.colorScheme.onSurface)
                                            .copy(alpha = 0.08f),
                                        shape = RoundedCornerShape(6.dp),
                                    )
                                    .padding(horizontal = 8.dp, vertical = 6.dp),
                            ) {
                                Text(
                                    text = quoted.sender?.displayName ?: "成员",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = bubbleText.copy(alpha = 0.7f),
                                )
                                Text(
                                    text = quoted.textPreview.take(80).ifBlank { "[附件]" },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = bubbleText.copy(alpha = 0.85f),
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            Spacer(Modifier.height(4.dp))
                        }

                        if (message.text.isNotBlank()) {
                            Text(
                                text = messageText(message.text),
                                style = MaterialTheme.typography.bodyMedium,
                                color = bubbleText,
                                fontSize = 16.sp,
                                lineHeight = 22.sp,
                            )
                        }
                    }
                }

                SlideDropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                    if (!message.isRevoked) {
                        DropdownMenuItem(
                            text = { Text("引用") },
                            onClick = {
                                menuOpen = false
                                onReply()
                            },
                        )
                    }
                    if (!message.isRevoked && message.text.isNotBlank()) {
                        DropdownMenuItem(
                            text = { Text("复制") },
                            onClick = {
                                menuOpen = false
                                val clipboard = context.getSystemService(android.content.ClipboardManager::class.java)
                                clipboard?.setPrimaryClip(
                                    android.content.ClipData.newPlainText("消息", message.text),
                                )
                            },
                        )
                    }
                    if (isMine && !message.isRevoked) {
                        DropdownMenuItem(
                            text = { Text("编辑") },
                            onClick = {
                                menuOpen = false
                                onEdit()
                            },
                        )
                        DropdownMenuItem(
                            text = { Text("撤回") },
                            onClick = {
                                menuOpen = false
                                onRevoke()
                            },
                        )
                    }
                }
            }

            if (isMine) {
                val receipt = message.readReceipt
                if (receipt != null && receipt.totalRecipients > 0) {
                    val label = when {
                        receipt.readCount >= receipt.totalRecipients -> "全部已读"
                        receipt.readCount > 0 -> "已读 ${receipt.readCount}/${receipt.totalRecipients}"
                        else -> "未读"
                    }
                    Text(
                        text = label,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier
                            .clickable { onShowReceipt(receipt) }
                            .padding(bottom = 2.dp),
                    )
                }
            }

            if (message.isEdited) {
                Text(
                    text = "已编辑",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }

        if (isMine) {
            // Own messages carry the avatar on the right, the way the messenger does.
            Spacer(Modifier.width(8.dp))
            Avatar(url = message.sender?.avatarUrl, name = senderName, size = 40.dp)
        }
    }
}

@Composable
private fun PendingBubble(pending: PendingMessage, onRetry: () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
        horizontalArrangement = Arrangement.End,
    ) {
        Column(horizontalAlignment = Alignment.End) {
            Surface(
                color = LocalChatColors.current.ownBubble.copy(alpha = 0.55f),
                shape = RoundedCornerShape(8.dp),
            ) {
                Text(
                    text = pending.text.ifBlank { pending.attachmentName ?: "附件" },
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (pending.failed) {
                    Text(
                        text = pending.error ?: "发送失败",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.error,
                    )
                    TextButton(onClick = onRetry) { Text("重试") }
                } else {
                    CircularProgressIndicator(modifier = Modifier.size(12.dp), strokeWidth = 1.5.dp)
                    Spacer(Modifier.width(6.dp))
                    Text(
                        text = "发送中…",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

@Composable
private fun AttachmentView(
    attachment: Attachment,
    resolveUrl: (String?) -> String?,
    onOpenImage: (Attachment) -> Unit,
    onOpenFile: (Attachment) -> Unit,
    menuActions: (Attachment) -> List<AttachmentMenuAction>,
    onQuote: () -> Unit,
) {
    var menuAnchor by remember(attachment.id) { mutableStateOf<Offset?>(null) }
    if (attachment.isImage) {
        // Prefer the server thumbnail; a large original is only fetched when the user taps it.
        val thumbnail = resolveUrl(attachment.thumbnailUrl)
        val autoPreview = thumbnail != null || attachment.size <= AUTO_PREVIEW_MAX_BYTES
        val url = thumbnail ?: resolveUrl(attachment.contentUrl)
        Box(
            modifier = Modifier
                .padding(bottom = 6.dp)
                .size(width = 220.dp, height = 160.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(10.dp))
                .pointerInput(attachment.id) {
                    detectTapGestures(
                        onTap = { onOpenImage(attachment) },
                        onLongPress = { offset -> menuAnchor = offset },
                    )
                },
            contentAlignment = Alignment.Center,
        ) {
            if (autoPreview) {
                RemoteImage(
                    url = url,
                    contentDescription = attachment.originalName,
                    modifier = Modifier.fillMaxSize(),
                    contentScale = ContentScale.Crop,
                    failureHint = "图片加载失败",
                    targetPx = 640,
                )
            } else {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                ) {
                    Icon(
                        Icons.Default.Image,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Text(
                        text = "点开查看",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    } else {
        Row(
            modifier = Modifier
                .padding(bottom = 6.dp)
                .widthIn(max = 260.dp)
                .pointerInput(attachment.id) {
                    detectTapGestures(
                        onTap = { onOpenFile(attachment) },
                        onLongPress = { offset -> menuAnchor = offset },
                    )
                }
                .padding(vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                Icons.Default.Description,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
            )
            Spacer(Modifier.width(8.dp))
            Column {
                Text(
                    text = attachment.originalName,
                    style = MaterialTheme.typography.bodyMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = formatFileSize(attachment.size),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }

    menuAnchor?.let { anchor ->
        AttachmentMenu(
            anchorX = anchor.x,
            anchorY = anchor.y,
            actions = menuActions(attachment) +
                AttachmentMenuAction(androidx.compose.material.icons.Icons.AutoMirrored.Filled.Reply, "引用", onQuote),
            onDismiss = { menuAnchor = null },
        )
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Composer(
    modifier: Modifier = Modifier,
    draft: String,
    onDraftChange: (String) -> Unit,
    onCaretChange: (Int) -> Unit = {},
    onSend: () -> Unit,
    onAttach: () -> Unit,
    uploadLabel: String?,
    enabled: Boolean,
) {
    Surface(
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 0.dp,
        modifier = modifier,
    ) {
        Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp)) {
            if (uploadLabel != null) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 1.5.dp)
                    Spacer(Modifier.width(8.dp))
                    Text(uploadLabel, style = MaterialTheme.typography.labelSmall)
                }
            }
            Row(verticalAlignment = Alignment.Bottom) {
                IconButton(onClick = onAttach) {
                    Icon(Icons.Default.AttachFile, contentDescription = "添加附件")
                }
                // TextFieldValue keeps the caret; the draft itself stays a plain String upstream.
                val field = remember { mutableStateOf(TextFieldValue(draft)) }
                LaunchedEffect(draft) {
                    if (field.value.text != draft) {
                        field.value = field.value.copy(text = draft)
                    }
                }
                OutlinedTextField(
                    value = field.value,
                    onValueChange = { value ->
                        field.value = value
                        onCaretChange(value.selection.start)
                        onDraftChange(value.text)
                    },
                    placeholder = { Text("发消息…") },
                    modifier = Modifier.weight(1f).heightIn(min = 44.dp, max = 140.dp),
                    maxLines = 5,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                    keyboardActions = KeyboardActions(onSend = { if (draft.isNotBlank()) onSend() }),
                )
                IconButton(onClick = onSend, enabled = enabled && draft.isNotBlank()) {
                    Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "发送")
                }
            }
        }
    }
}

@Composable
private fun ImageViewerDialog(
    attachment: Attachment,
    resolveUrl: (String?) -> String?,
    actions: List<AttachmentMenuAction>,
    onDismiss: () -> Unit,
) {
    var scale by remember { mutableStateOf(1f) }
    var offsetX by remember { mutableStateOf(0f) }
    var offsetY by remember { mutableStateOf(0f) }
    var menuAnchor by remember { mutableStateOf<Offset?>(null) }

    com.sekerchat.android.core.ui.SlideDialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black)
                .pointerInput(Unit) {
                    detectTransformGestures { _, pan, zoom, _ ->
                        scale = (scale * zoom).coerceIn(1f, 5f)
                        if (scale > 1f) {
                            offsetX += pan.x
                            offsetY += pan.y
                        } else {
                            offsetX = 0f
                            offsetY = 0f
                        }
                    }
                }
                .pointerInput(Unit) {
                    detectTapGestures(
                        onTap = { onDismiss() },
                        onLongPress = { offset -> menuAnchor = offset },
                    )
                },
            contentAlignment = Alignment.Center,
        ) {
            RemoteImage(
                url = resolveUrl(attachment.contentUrl),
                contentDescription = attachment.originalName,
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer {
                        scaleX = scale
                        scaleY = scale
                        translationX = offsetX
                        translationY = offsetY
                    },
                contentScale = ContentScale.Fit,
                targetPx = 1536,
            )
        }

        menuAnchor?.let { anchor ->
            AttachmentMenu(
                anchorX = anchor.x,
                anchorY = anchor.y,
                actions = actions,
                onDismiss = { menuAnchor = null },
            )
        }
    }
}

/** Originals above this size are not fetched for a bubble; they load when opened. */
private const val AUTO_PREVIEW_MAX_BYTES = 768L * 1024

private fun downloadAndOpen(
    container: AppContainer,
    context: android.content.Context,
    groupId: String,
    attachment: Attachment,
    scope: kotlinx.coroutines.CoroutineScope,
) {
    scope.launch {
        container.files.download(
            groupId,
            attachment.fileId.ifBlank { attachment.id },
            attachment.originalName,
            attachment.size,
        )
            .onSuccess { file -> openFile(context, file, attachment.mimeType) }
            .onFailure { error ->
                android.widget.Toast.makeText(
                    context,
                    error.message ?: "下载失败，请稍后再试。",
                    android.widget.Toast.LENGTH_LONG,
                ).show()
            }
    }
}

private val mentionPattern = Regex("(?:^|\\s)@([^\\s@]*)$")

/** Members matching the `@` token that is currently being typed (caret assumed at the end). */
internal fun mentionSuggestions(
    text: String,
    members: List<GroupMember>,
    caret: Int = text.length,
): List<GroupMember> {
    val prefix = text.take(caret.coerceIn(0, text.length))
    val query = mentionPattern.find(prefix)?.groupValues?.get(1)?.lowercase() ?: return emptyList()
    return members
        .filter { member ->
            val label = (member.displayName ?: member.email).lowercase()
            label.contains(query) || member.email.lowercase().contains(query)
        }
        .take(6)
}

/** Replaces the in-progress `@token` with the picked member, matching the web client's rule. */
internal fun insertMention(text: String, member: GroupMember): String {
    val at = text.lastIndexOf('@')
    if (at < 0) return text
    val label = member.displayName?.trim().orEmpty().ifEmpty { member.email }
    val ambiguous = label.any { it.isWhitespace() } || label.contains('@')
    val token = if (ambiguous) member.email else label
    return text.substring(0, at) + "@" + token + " "
}

@Composable
private fun MentionSuggestionList(members: List<GroupMember>, onPick: (GroupMember) -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.surface)
            .heightIn(max = 240.dp)
            .verticalScroll(rememberScrollState()),
    ) {
        members.forEach { member ->
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onPick(member) }
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Avatar(
                    url = member.avatarUrl,
                    name = member.displayName ?: member.email,
                    size = 28.dp,
                    shape = CircleShape,
                )
                Spacer(Modifier.width(10.dp))
                Text(
                    text = member.displayName ?: member.email,
                    style = MaterialTheme.typography.bodyMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = member.email,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
private fun ReadReceiptDialog(
    receipt: com.sekerchat.android.core.model.MessageReadReceipt,
    onDismiss: () -> Unit,
) {
    com.sekerchat.android.core.ui.SlideAlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("已读回执") },
        text = {
            Column(
                modifier = Modifier
                    .heightIn(max = 320.dp)
                    .verticalScroll(rememberScrollState()),
            ) {
                Text(
                    text = "已读 ${receipt.readCount}/${receipt.totalRecipients}",
                    style = MaterialTheme.typography.bodyMedium,
                )
                Spacer(Modifier.height(8.dp))
                receipt.readBy.forEach { member ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Avatar(
                            url = member.avatarUrl,
                            name = member.displayName.ifBlank { member.email },
                            size = 28.dp,
                        )
                        Spacer(Modifier.width(10.dp))
                        Text(
                            text = member.displayName.ifBlank { member.email },
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                }
                if (receipt.unreadCount > 0) {
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = "还有 ${receipt.unreadCount} 人未读",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text("关闭") }
        },
    )
}

@Composable
private fun ReplyPreviewBar(name: String, preview: String, onCancel: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.surface)
            .padding(start = 16.dp, end = 4.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = "回复 $name",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.primary,
            )
            Text(
                text = preview.ifBlank { "[附件]" },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        IconButton(onClick = onCancel) {
            Icon(Icons.Default.Close, contentDescription = "取消引用")
        }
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
        modifier = Modifier.fillMaxWidth(),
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
                    connecting -> "正在重新连接…点这里立即同步"
                    else -> "实时连接已断开，新消息可能延迟 · 点这里同步"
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
