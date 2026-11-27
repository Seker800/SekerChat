package com.sekerchat.android.feature.extra

import android.content.Context
import android.content.Intent
import android.widget.Toast
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.network.apiCall
import com.sekerchat.android.core.ui.Avatar
import com.sekerchat.android.core.ui.ErrorBox
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.RemoteImage
import com.sekerchat.android.core.ui.formatFileSize
import com.sekerchat.android.core.ui.formatMessageTime
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

/**
 * 文章阅读页.
 *
 * The body is stored as markdown by the server, but the app renders it as plain text on purpose:
 * a half-implemented markdown renderer is worse than a readable paragraph, and the web client is
 * still the place for rich reading.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SubscriptionPostScreen(
    container: AppContainer,
    postId: String,
    onBack: () -> Unit,
    viewModel: SubscriptionPostViewModel = viewModel(
        factory = subscriptionPostViewModelFactory(container, postId),
    ),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var downloadingId by remember { mutableStateOf<String?>(null) }

    val resolveUrl = remember(container) { { raw: String? -> container.files.resolveUrl(raw) } }

    LaunchedEffect(state.notice) {
        if (state.notice != null) {
            delay(2500)
            viewModel.clearNotice()
        }
    }

    fun openAttachment(attachment: SubscriptionAttachment) {
        if (downloadingId != null) return
        downloadingId = attachment.id
        scope.launch {
            runCatching { downloadAttachment(container, context, attachment) }
                .onSuccess { file -> openDownloadedFile(context, file, attachment.mimeType) }
                .onFailure { error -> toast(context, error.message ?: "附件下载失败，请稍后再试。") }
            downloadingId = null
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("文章") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回")
                    }
                },
                actions = {
                    if (state.post != null) {
                        TextButton(
                            onClick = viewModel::markRead,
                            enabled = !state.marking && !state.markedRead,
                        ) {
                            if (state.markedRead) {
                                Icon(
                                    Icons.Default.Check,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.size(18.dp),
                                )
                                Spacer(Modifier.width(4.dp))
                            }
                            Text(
                                when {
                                    state.marking -> "标记中…"
                                    state.markedRead -> "已读"
                                    else -> "标记已读"
                                },
                            )
                        }
                    }
                },
            )
        },
    ) { padding ->
        Box(modifier = Modifier.fillMaxSize().padding(padding)) {
            when {
                state.loading && state.post == null -> LoadingBox()

                state.post == null -> ErrorBox(
                    message = state.error ?: "文章加载失败，请重试。",
                    onRetry = viewModel::retry,
                )

                else -> state.post?.let { post ->
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .verticalScroll(rememberScrollState())
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                    ) {
                        if (state.error != null) InlineNotice(state.error.orEmpty(), isError = true)
                        if (state.notice != null) InlineNotice(state.notice.orEmpty())

                        Row(verticalAlignment = Alignment.CenterVertically) {
                            if (post.isPinned) {
                                Icon(
                                    Icons.Default.PushPin,
                                    contentDescription = "置顶",
                                    tint = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.size(16.dp),
                                )
                                Spacer(Modifier.width(6.dp))
                            }
                            Text(
                                text = post.title.ifBlank { "（无标题）" },
                                style = MaterialTheme.typography.headlineSmall,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }

                        Spacer(Modifier.height(8.dp))
                        Text(
                            text = articleMeta(post),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )

                        if (post.tags.isNotEmpty()) {
                            Spacer(Modifier.height(6.dp))
                            Text(
                                text = post.tags.joinToString(" ") { "#$it" },
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }

                        HorizontalDivider(modifier = Modifier.padding(vertical = 12.dp), thickness = 0.5.dp)

                        Text(
                            text = post.body.ifBlank { "（正文为空）" },
                            style = MaterialTheme.typography.bodyLarge,
                            color = MaterialTheme.colorScheme.onSurface,
                        )

                        if (post.attachments.isNotEmpty()) {
                            Spacer(Modifier.height(16.dp))
                            Text("附件", style = MaterialTheme.typography.titleSmall)
                            Spacer(Modifier.height(8.dp))
                            post.attachments.filter { it.isInlineImage }.forEach { attachment ->
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(220.dp)
                                        .padding(bottom = 8.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(MaterialTheme.colorScheme.surfaceVariant),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    // 1024 px on the long edge: sharper than a chat thumbnail,
                                    // still well below the full-screen budget.
                                    RemoteImage(
                                        url = resolveUrl("/api/subscriptions/attachments/${attachment.id}/content"),
                                        contentDescription = attachment.originalName,
                                        modifier = Modifier.fillMaxSize(),
                                        contentScale = ContentScale.Fit,
                                        failureHint = "图片加载失败",
                                        targetPx = 1024,
                                    )
                                }
                            }
                            post.attachments.filterNot { it.isInlineImage }.forEach { attachment ->
                                AttachmentRow(
                                    attachment = attachment,
                                    downloading = downloadingId == attachment.id,
                                    onClick = { openAttachment(attachment) },
                                )
                            }
                        }

                        if (post.viewers.isNotEmpty()) {
                            Spacer(Modifier.height(20.dp))
                            Text(
                                text = "浏览记录 · 共 ${post.viewCount} 次",
                                style = MaterialTheme.typography.titleSmall,
                            )
                            Spacer(Modifier.height(8.dp))
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                post.viewers.forEach { viewer ->
                                    Avatar(
                                        url = viewer.avatarUrl,
                                        name = viewer.displayName ?: viewer.email,
                                        size = 28.dp,
                                    )
                                }
                            }
                        }

                        Spacer(Modifier.height(24.dp))
                    }
                }
            }
        }
    }
}

/** Author · published time · views, skipping whatever the server left out. */
private fun articleMeta(post: SubscriptionPostDetail): String {
    val parts = buildList {
        post.author?.label?.let { label -> add(label) }
        formatMessageTime(post.publishedAt).takeIf { it.isNotBlank() }?.let { label -> add(label) }
        add("浏览 ${post.viewCount} 次")
    }
    return parts.joinToString(" · ")
}

@Composable
private fun AttachmentRow(
    attachment: SubscriptionAttachment,
    downloading: Boolean,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            Icons.Default.AttachFile,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.primary,
        )
        Spacer(Modifier.width(8.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = attachment.originalName.ifBlank { "附件" },
                style = MaterialTheme.typography.bodyMedium,
                maxLines = 1,
            )
            Text(
                text = formatFileSize(attachment.size),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (downloading) {
            CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
        } else {
            Text(
                text = "下载",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.primary,
            )
        }
    }
}

/**
 * Streams the attachment to the cache directory instead of a download folder: article attachments
 * are read once, and a cache file is enough for the system viewer to open it.
 */
private suspend fun downloadAttachment(
    container: AppContainer,
    context: Context,
    attachment: SubscriptionAttachment,
): File {
    val api = container.client.service(SubscriptionsApi::class.java)
    val body = apiCall { api.attachmentContent(attachment.id) }
    return withContext(Dispatchers.IO) {
        val directory = File(context.cacheDir, "article-attachments").apply { mkdirs() }
        val file = File(directory, safeAttachmentName(attachment.originalName))
        body.use { response ->
            response.byteStream().use { input ->
                file.outputStream().use { output -> input.copyTo(output) }
            }
        }
        file
    }
}

private fun safeAttachmentName(name: String): String =
    name.replace(Regex("[/\\\\:*?\"<>|]"), "_").take(120).ifBlank { "附件" }

private fun openDownloadedFile(context: Context, file: File, mimeType: String) {
    val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
    val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, mimeType.ifBlank { "*/*" })
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    runCatching { context.startActivity(Intent.createChooser(intent, "打开附件")) }
        .onFailure { toast(context, "没有可以打开这个附件的应用。") }
}

private fun toast(context: Context, message: String) {
    Toast.makeText(context, message, Toast.LENGTH_LONG).show()
}
