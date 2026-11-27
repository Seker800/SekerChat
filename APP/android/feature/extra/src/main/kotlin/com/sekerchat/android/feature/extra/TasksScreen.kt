package com.sekerchat.android.feature.extra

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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextDecoration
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
import com.sekerchat.android.core.ui.formatMessageTime

/** (b) 任务清单 — list, create, toggle and delete one channel's tasks. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TasksScreen(
    container: AppContainer,
    groupId: String,
    onBack: () -> Unit,
    viewModel: TasksViewModel = viewModel(factory = tasksViewModelFactory(container, groupId)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val groupName by viewModel.groupName.collectAsStateWithLifecycle()
    val currentUserId = viewModel.currentUserId

    Scaffold(
        topBar = {
            ExtraTopBar(title = "任务清单", subtitle = groupName, onBack = onBack) {
                IconButton(onClick = viewModel::openEditor) {
                    Icon(Icons.Default.Add, contentDescription = "新建任务")
                }
                IconButton(onClick = viewModel::refresh, enabled = !state.refreshing) {
                    Icon(Icons.Default.Refresh, contentDescription = "刷新")
                }
            }
        },
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            Column(modifier = Modifier.padding(horizontal = 16.dp)) {
                if (state.error != null) InlineNotice(state.error.orEmpty(), isError = true)
                if (state.notice != null) InlineNotice(state.notice.orEmpty())
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                TaskFilter.entries.forEach { filter ->
                    FilterChip(
                        selected = state.filter == filter,
                        onClick = { viewModel.setFilter(filter) },
                        label = { Text(filter.label) },
                    )
                }
                Spacer(Modifier.weight(1f))
                Text(
                    text = "已完成 ${state.completedCount} / ${state.tasks.size}",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            Box(modifier = Modifier.weight(1f)) {
                when {
                    state.loading && state.tasks.isEmpty() -> LoadingBox(label = "加载任务…")
                    state.error != null && state.tasks.isEmpty() -> ErrorBox(
                        message = state.error.orEmpty(),
                        onRetry = viewModel::refresh,
                    )

                    state.tasks.isEmpty() -> EmptyBox("这个频道还没有任务，点右上角 + 新建。")
                    state.visibleTasks.isEmpty() -> EmptyBox("没有符合筛选的任务。")
                    else -> LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = screenContentPadding,
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        items(state.visibleTasks, key = { it.id }) { task ->
                            TaskRow(
                                task = task,
                                busy = task.id in state.busyTaskIds,
                                canDelete = currentUserId != null && task.createdBy?.id == currentUserId,
                                onToggle = { viewModel.toggle(task) },
                                onDelete = { viewModel.requestDelete(task) },
                            )
                        }
                    }
                }
            }
        }
    }

    if (state.editorOpen) {
        TaskEditorDialog(
            draft = state.draft,
            error = state.editorError,
            creating = state.creating,
            onDraftChange = viewModel::updateDraft,
            onDismiss = viewModel::closeEditor,
            onConfirm = viewModel::create,
        )
    }

    val pendingDelete = state.pendingDelete
    if (pendingDelete != null) {
        SlideAlertDialog(
            onDismissRequest = viewModel::cancelDelete,
            title = { Text("删除任务") },
            text = { Text("确定删除「${pendingDelete.content}」吗？删除后无法恢复。") },
            confirmButton = {
                TextButton(onClick = viewModel::confirmDelete) {
                    Text("删除", color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = {
                TextButton(onClick = viewModel::cancelDelete) { Text("取消") }
            },
        )
    }
}

@Composable
private fun TaskRow(
    task: ExtraTask,
    busy: Boolean,
    canDelete: Boolean,
    onToggle: () -> Unit,
    onDelete: () -> Unit,
) {
    Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(enabled = !busy, onClick = onToggle)
                .padding(start = 4.dp, end = 8.dp, top = 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.Top,
        ) {
            if (busy) {
                Box(modifier = Modifier.size(48.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                }
            } else {
                Checkbox(checked = task.completed, onCheckedChange = { onToggle() })
            }
            Column(modifier = Modifier.weight(1f).padding(top = 12.dp)) {
                Text(
                    text = task.content,
                    style = MaterialTheme.typography.bodyLarge,
                    textDecoration = if (task.completed) TextDecoration.LineThrough else null,
                    color = if (task.completed) {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    } else {
                        MaterialTheme.colorScheme.onSurface
                    },
                    maxLines = 4,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = buildString {
                        append(task.createdBy?.label ?: "未知用户")
                        append(" 创建于 ")
                        append(formatMessageTime(task.createdAt).ifBlank { "未知时间" })
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (task.completed) {
                    val completedBy = task.completedBy?.label
                    val completedAt = formatMessageTime(task.completedAt)
                    if (!completedBy.isNullOrBlank() || completedAt.isNotBlank()) {
                        Text(
                            text = buildString {
                                if (!completedBy.isNullOrBlank()) append("$completedBy 完成")
                                if (completedAt.isNotBlank()) {
                                    if (isNotEmpty()) append("于 ")
                                    append(completedAt)
                                }
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
            if (canDelete) {
                IconButton(onClick = onDelete, enabled = !busy, modifier = Modifier.padding(top = 4.dp)) {
                    Icon(
                        Icons.Default.Delete,
                        contentDescription = "删除任务",
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

@Composable
private fun TaskEditorDialog(
    draft: String,
    error: String?,
    creating: Boolean,
    onDraftChange: (String) -> Unit,
    onDismiss: () -> Unit,
    onConfirm: () -> Unit,
) {
    SlideAlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("新建任务") },
        text = {
            Column {
                OutlinedTextField(
                    value = draft,
                    onValueChange = onDraftChange,
                    modifier = Modifier.fillMaxWidth(),
                    placeholder = { Text("例如：整理本周需求清单") },
                    minLines = 3,
                    maxLines = 6,
                    isError = error != null,
                    supportingText = {
                        Text(
                            text = error ?: "${draft.length} / 500",
                            color = if (error != null) {
                                MaterialTheme.colorScheme.error
                            } else {
                                MaterialTheme.colorScheme.onSurfaceVariant
                            },
                        )
                    },
                )
            }
        },
        confirmButton = {
            TextButton(onClick = onConfirm, enabled = !creating) {
                if (creating) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                } else {
                    Text("创建")
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !creating) { Text("取消") }
        },
    )
}
