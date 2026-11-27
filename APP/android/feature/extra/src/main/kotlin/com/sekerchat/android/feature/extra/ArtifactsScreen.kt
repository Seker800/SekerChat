package com.sekerchat.android.feature.extra

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.ui.SlideAlertDialog
import com.sekerchat.android.core.ui.EmptyBox
import com.sekerchat.android.core.ui.ErrorBox
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.formatFileSize
import com.sekerchat.android.core.ui.formatMessageTime

/**
 * (a) 群产物 / 文件库 — lists a channel's artifacts and lets the user download or open one.
 *
 * [pendingFileId] is optional: when the workspace promotes a sent attachment, pass its file id and
 * the screen calls `POST .../artifacts/from-files/{fileId}` once before showing the refreshed list.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ArtifactsScreen(
    container: AppContainer,
    groupId: String,
    onBack: () -> Unit,
    pendingFileId: String? = null,
    viewModel: ArtifactsViewModel = viewModel(factory = artifactsViewModelFactory(container, groupId)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val groupName by viewModel.groupName.collectAsStateWithLifecycle()
    val context = LocalContext.current

    LaunchedEffect(pendingFileId) {
        if (!pendingFileId.isNullOrBlank()) viewModel.addFromFile(pendingFileId)
    }

    LaunchedEffect(state.pendingOpen) {
        val target = state.pendingOpen ?: return@LaunchedEffect
        val opened = openArtifactFile(context, target.file, target.mimeType)
        if (!opened) viewModel.reportOpenFailure(target.file.name)
        viewModel.consumePendingOpen()
    }

    Scaffold(
        topBar = {
            ExtraTopBar(title = "群产物", subtitle = groupName, onBack = onBack) {
                IconButton(onClick = viewModel::refresh, enabled = !state.refreshing) {
                    Icon(Icons.Default.Refresh, contentDescription = "刷新")
                }
            }
        },
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            if (state.adding) {
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
            }
            Column(modifier = Modifier.padding(horizontal = 16.dp)) {
                if (state.error != null) InlineNotice(state.error.orEmpty(), isError = true)
                if (state.notice != null) InlineNotice(state.notice.orEmpty())
            }
            when {
                state.loading && state.artifacts.isEmpty() -> LoadingBox(label = "加载群产物…")
                state.error != null && state.artifacts.isEmpty() -> ErrorBox(
                    message = state.error.orEmpty(),
                    onRetry = viewModel::refresh,
                )

                state.artifacts.isEmpty() -> EmptyBox("这个频道还没有产出文件。")
                else -> LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = screenContentPadding,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    item(key = "summary") {
                        val total = state.artifacts.sumOf { it.size }
                        Text(
                            text = "${state.artifacts.size} 个文件 · 共 ${formatFileSize(total)}",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(start = 4.dp, bottom = 4.dp),
                        )
                    }
                    items(state.artifacts, key = { it.id }) { artifact ->
                        ArtifactRow(
                            artifact = artifact,
                            busy = state.busyArtifactId == artifact.id,
                            onOpen = { viewModel.open(artifact) },
                            onDownload = { viewModel.download(artifact) },
                            onDetails = { viewModel.openDetail(artifact) },
                        )
                    }
                }
            }
        }
    }

    val detail = state.detail
    if (detail != null) {
        ArtifactDetailDialog(
            artifact = detail,
            loading = state.detailLoading,
            onDismiss = viewModel::dismissDetail,
            onOpen = {
                viewModel.dismissDetail()
                viewModel.open(detail)
            },
            onDownload = {
                viewModel.dismissDetail()
                viewModel.download(detail)
            },
        )
    }
}

@Composable
private fun ArtifactRow(
    artifact: ExtraArtifact,
    busy: Boolean,
    onOpen: () -> Unit,
    onDownload: () -> Unit,
    onDetails: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = MaterialTheme.colorScheme.surface,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(enabled = !busy, onClick = onOpen)
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            FileBadge(artifact.originalName)
            Spacer(Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = artifact.originalName,
                    style = MaterialTheme.typography.bodyLarge,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    text = buildString {
                        append(formatFileSize(artifact.size))
                        append(" · ")
                        append(formatMessageTime(artifact.createdAt).ifBlank { "未知时间" })
                        if (artifact.fromMessageAttachment) append(" · 来自消息附件")
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (!artifact.fileExists) {
                    Text(
                        text = "源文件已丢失，可能无法下载",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            }
            if (busy) {
                CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
            } else {
                IconButton(onClick = onDownload) {
                    Icon(Icons.Default.Download, contentDescription = "下载")
                }
                IconButton(onClick = onDetails) {
                    Icon(Icons.Default.Info, contentDescription = "详情")
                }
            }
        }
    }
}

@Composable
private fun ArtifactDetailDialog(
    artifact: ExtraArtifact,
    loading: Boolean,
    onDismiss: () -> Unit,
    onOpen: () -> Unit,
    onDownload: () -> Unit,
) {
    SlideAlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("产出详情") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                DetailRow("文件名", artifact.originalName)
                DetailRow("类型", artifact.mimeType)
                DetailRow("大小", formatFileSize(artifact.size))
                DetailRow("上传时间", formatMessageTime(artifact.createdAt).ifBlank { "未知" })
                DetailRow("来源", if (artifact.fromMessageAttachment) "消息附件" else "直接上传")
                if (artifact.storedName.isNotBlank()) DetailRow("存储名", artifact.storedName)
                if (artifact.relativePath.isNotBlank()) DetailRow("存放路径", artifact.relativePath)
                DetailRow("状态", if (artifact.fileExists) "源文件正常" else "源文件已丢失")
                if (loading) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp)
                        Spacer(Modifier.width(8.dp))
                        Text("正在读取最新信息…", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onOpen) { Text("打开") }
        },
        dismissButton = {
            Row {
                TextButton(onClick = onDownload) { Text("下载") }
                TextButton(onClick = onDismiss) { Text("关闭") }
            }
        },
    )
}

@Composable
private fun DetailRow(label: String, value: String) {
    Row {
        Text(
            text = label,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.width(64.dp),
        )
        Text(
            text = value,
            style = MaterialTheme.typography.bodySmall,
            modifier = Modifier.weight(1f),
        )
    }
}
