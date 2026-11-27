package com.sekerchat.android.feature.extra

import androidx.compose.foundation.background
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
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
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.ui.ErrorBox
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.LoadingBox
import com.sekerchat.android.core.ui.formatMessageTime

/** (c) 工作状态 — current status of the channel, a setter, and the change history. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WorkStateScreen(
    container: AppContainer,
    groupId: String,
    onBack: () -> Unit,
    viewModel: WorkStateViewModel = viewModel(factory = workStateViewModelFactory(container, groupId)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val groupName by viewModel.groupName.collectAsStateWithLifecycle()

    Scaffold(
        topBar = {
            ExtraTopBar(title = "工作状态", subtitle = groupName, onBack = onBack) {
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
            when {
                state.loading && state.workState == null -> LoadingBox(label = "加载工作状态…")
                state.error != null && state.workState == null -> ErrorBox(
                    message = state.error.orEmpty(),
                    onRetry = viewModel::refresh,
                )

                else -> WorkStateContent(state = state, viewModel = viewModel)
            }
        }
    }
}

@Composable
private fun WorkStateContent(state: WorkStateUiState, viewModel: WorkStateViewModel) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = screenContentPadding,
    ) {
        item(key = "current") {
            CurrentStateCard(state.workState, state.options)
        }

        item(key = "editor") {
            Column {
                ExtraSectionTitle("更改状态")

                if (state.options.isEmpty()) {
                    Text(
                        text = "服务器没有配置可选状态，直接输入即可。",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 4.dp),
                    )
                } else {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(state.options, key = { it.name }) { option ->
                            FilterChip(
                                selected = !state.customMode && state.selectedStatus == option.name,
                                onClick = { viewModel.selectStatus(option.name) },
                                label = { Text(option.name) },
                            )
                        }
                        item(key = "custom-chip") {
                            FilterChip(
                                selected = state.customMode,
                                onClick = viewModel::selectCustomStatus,
                                label = { Text("自定义") },
                            )
                        }
                    }
                }

                if (state.customMode || state.options.isEmpty()) {
                    OutlinedTextField(
                        value = state.customStatus,
                        onValueChange = viewModel::updateCustomStatus,
                        modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                        label = { Text("工作状态") },
                        placeholder = { Text("最多 50 个字") },
                        singleLine = true,
                        isError = state.saveError != null && state.statusToSave.isBlank(),
                    )
                }

                OutlinedTextField(
                    value = state.reason,
                    onValueChange = viewModel::updateReason,
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                    label = { Text("备注（可选）") },
                    placeholder = { Text("说明这次状态变更的原因") },
                    minLines = 2,
                    maxLines = 4,
                    supportingText = { Text("${state.reason.length} / 500") },
                )

                val saveError = state.saveError
                if (saveError != null) {
                    InlineNotice(saveError, isError = true)
                }

                Row(
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                    horizontalArrangement = Arrangement.End,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (state.saving) {
                        CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                        Spacer(Modifier.width(8.dp))
                    }
                    Button(
                        onClick = viewModel::save,
                        enabled = !state.saving && state.statusToSave.isNotBlank(),
                    ) {
                        Text(if (state.saving) "保存中…" else "保存状态")
                    }
                }
            }
        }

        item(key = "history-title") {
            ExtraSectionTitle(
                text = "状态变更记录",
                trailing = if (state.history.isEmpty()) null else "${state.history.size} 条",
            )
        }

        if (state.history.isEmpty()) {
            item(key = "history-empty") {
                Text(
                    text = "还没有状态变更记录。",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 4.dp, vertical = 12.dp),
                )
            }
        } else {
            items(
                items = state.history,
                key = { record -> record.id.ifBlank { "${record.createdAt}-${record.toStatus}" } },
            ) { record ->
                Column {
                    HistoryRow(record)
                    Spacer(Modifier.height(8.dp))
                }
            }
        }
    }
}

@Composable
private fun CurrentStateCard(state: ExtraWorkState?, options: List<ExtraWorkStatusOption>) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
    ) {
        Column(modifier = Modifier.fillMaxWidth().padding(16.dp)) {
            Text(
                text = "当前状态",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(8.dp))
            val status = state?.status?.takeIf { it.isNotBlank() }
            if (status == null) {
                Text(
                    text = "还没有设置工作状态",
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            } else {
                val option = options.firstOrNull { it.name == status }
                StatusBadge(name = status, tone = option?.tone, textTone = option?.textTone)
            }

            val reason = state?.reason
            if (!reason.isNullOrBlank()) {
                Spacer(Modifier.height(10.dp))
                Text(
                    text = "备注：$reason",
                    style = MaterialTheme.typography.bodyMedium,
                )
            }

            val updatedAt = formatMessageTime(state?.updatedAt)
            if (updatedAt.isNotBlank()) {
                Spacer(Modifier.height(8.dp))
                Text(
                    text = "更新于 $updatedAt",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun StatusBadge(name: String, tone: String?, textTone: String?) {
    val background = parseToneColor(tone) ?: MaterialTheme.colorScheme.primaryContainer
    val foreground = parseToneColor(textTone) ?: MaterialTheme.colorScheme.onPrimaryContainer
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .background(background)
            .padding(horizontal = 12.dp, vertical = 6.dp),
    ) {
        Text(
            text = name,
            color = foreground,
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Medium,
        )
    }
}

@Composable
private fun HistoryRow(record: ExtraWorkStateRecord) {
    Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface) {
        Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = record.fromStatus?.takeIf { it.isNotBlank() } ?: "初始",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    text = " → ",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    text = record.toStatus,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium,
                )
                Spacer(Modifier.weight(1f))
                Text(
                    text = formatMessageTime(record.createdAt),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            val reason = record.reason
            if (!reason.isNullOrBlank()) {
                Spacer(Modifier.height(4.dp))
                Text(
                    text = reason,
                    style = MaterialTheme.typography.bodySmall,
                )
            }
            Spacer(Modifier.height(4.dp))
            val actorLabel = record.actor?.label ?: when (record.actorType) {
                null -> "系统"
                "human_user" -> "成员"
                else -> record.actorType ?: "系统"
            }
            Text(
                text = "操作人：$actorLabel",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
