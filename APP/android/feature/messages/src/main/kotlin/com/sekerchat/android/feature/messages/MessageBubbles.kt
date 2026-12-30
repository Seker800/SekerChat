package com.sekerchat.android.feature.messages

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sekerchat.android.core.data.PendingMessage
import com.sekerchat.android.core.model.Attachment
import com.sekerchat.android.core.model.Message
import com.sekerchat.android.core.ui.SlideDropdownMenu
import com.sekerchat.android.core.ui.Avatar
import com.sekerchat.android.core.ui.Avatar
import com.sekerchat.android.core.ui.LocalChatColors
import com.sekerchat.android.core.ui.messageText

@Composable
internal fun DaySeparator(label: String) {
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
internal fun MessageBubble(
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
                                Modifier.background(color = bubbleColor, shape = RoundedCornerShape(
                                    topStart = 19.dp, topEnd = 19.dp,
                                    bottomStart = if (isMine) 19.dp else 5.dp,
                                    bottomEnd = if (isMine) 5.dp else 19.dp,
                                ))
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
internal fun PendingBubble(pending: PendingMessage, onRetry: () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
        horizontalArrangement = Arrangement.End,
    ) {
        Column(horizontalAlignment = Alignment.End) {
            Surface(
                color = LocalChatColors.current.ownBubble,
                contentColor = LocalChatColors.current.ownText,
                shape = RoundedCornerShape(18.dp),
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
