package com.sekerchat.android.feature.messages

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.automirrored.filled.Reply
import androidx.compose.material.icons.filled.Image
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.model.Attachment
import com.sekerchat.android.core.ui.RemoteImage
import com.sekerchat.android.core.ui.formatFileSize
import kotlinx.coroutines.launch

@Composable
internal fun AttachmentView(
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
                .clip(RoundedCornerShape(12.dp))
                .background(MaterialTheme.colorScheme.surface)
                .pointerInput(attachment.id) {
                    detectTapGestures(
                        onTap = { onOpenFile(attachment) },
                        onLongPress = { offset -> menuAnchor = offset },
                    )
                }
                .padding(10.dp),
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
                    color = MaterialTheme.colorScheme.onSurface,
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

/** Originals above this size are not fetched for a bubble; they load when opened. */
private const val AUTO_PREVIEW_MAX_BYTES = 768L * 1024

internal fun downloadAndOpen(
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
