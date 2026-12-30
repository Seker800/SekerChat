package com.sekerchat.android.feature.channels

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AssistChip
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.ui.Avatar
import com.sekerchat.android.core.ui.ChatIcons
import com.sekerchat.android.core.ui.GlassButton
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.Panel
import com.sekerchat.android.core.ui.PreferenceSwitch
import com.sekerchat.android.core.ui.SlideAlertDialog

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GroupSettingsScreen(
    container: AppContainer,
    groupId: String,
    onBack: () -> Unit,
    onOpenArtifacts: () -> Unit,
    onOpenWorkState: () -> Unit,
    onOpenActivity: () -> Unit,
    viewModel: GroupSettingsViewModel = viewModel(
        factory = groupSettingsViewModelFactory(container, groupId),
    ),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val group = state.group
    val isDm = group?.isDM == true
    var renameOpen by remember { mutableStateOf(false) }
    var confirmLeave by remember { mutableStateOf(false) }
    var invitePickerOpen by remember { mutableStateOf(false) }
    var removing by remember { mutableStateOf<com.sekerchat.android.core.model.GroupMember?>(null) }
    val iconPicker = androidx.activity.compose.rememberLauncherForActivityResult(
        contract = androidx.activity.result.contract.ActivityResultContracts.GetContent(),
    ) { uri -> if (uri != null) viewModel.uploadIcon(uri) }

    LaunchedEffect(state.leftGroup) {
        if (state.leftGroup) onBack()
    }

    Scaffold(
        topBar = {
            androidx.compose.material3.CenterAlignedTopAppBar(
                colors = androidx.compose.material3.TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background,
                ),
                modifier = Modifier.padding(horizontal = 6.dp),
                title = {
                    Text(if (isDm) "会话设置" else "频道详情", fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                },
                navigationIcon = { GlassButton(ChatIcons.back, "返回", onBack) },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp),
        ) {
            if (state.error != null) InlineNotice(state.error.orEmpty(), isError = true)
            if (state.notice != null) InlineNotice(state.notice.orEmpty())

            Spacer(Modifier.height(8.dp))
            if (group != null && !isDm) {
                if (group.hasCover) ChannelCover(group)
                Text(
                    "频道工具", modifier = Modifier.padding(start = 12.dp, top = 20.dp, bottom = 7.dp),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Surface(shape = RoundedCornerShape(20.dp)) {
                    Column {
                        ToolRow(ChatIcons.box, "群产物", onOpenArtifacts)
                        ToolRow(ChatIcons.activity, "工作状态", onOpenWorkState)
                        ToolRow(ChatIcons.calendar, "活跃日历", onOpenActivity, last = true)
                    }
                }
            }
            Spacer(Modifier.height(18.dp))
            Panel {
                SettingRow(if (isDm) "会话名称" else "频道名称", group?.name ?: "") {
                    TextButton(onClick = { renameOpen = true }, enabled = group?.isAdmin == true) {
                        Text("修改")
                    }
                }
                if (!isDm) {
                    SettingRow("服务器图标", if (group?.serverId == null) "未关联服务器" else "") {
                        TextButton(
                            onClick = { iconPicker.launch("image/*") },
                            enabled = group?.serverId != null && !state.busy,
                        ) { Text("更换") }
                    }
                }
                SettingRow("通知", if (group?.notificationsMuted == true) "已静音" else "正常提醒") {
                    PreferenceSwitch(
                        checked = group?.notificationsMuted == false,
                        onCheckedChange = { viewModel.setMuted(!it) },
                        enabled = group != null,
                    )
                }
                if (!isDm) {
                    SettingRow("归档", if (group?.isArchived == true) "已归档" else "正常显示") {
                        PreferenceSwitch(
                            checked = group?.isArchived == true,
                            onCheckedChange = { viewModel.setArchived(it) },
                            enabled = group != null,
                        )
                    }
                }
            }

            Spacer(Modifier.height(12.dp))
            Panel {
                Text("成员（${group?.members?.size ?: 0}）", style = MaterialTheme.typography.titleSmall)
                Spacer(Modifier.height(8.dp))

                group?.members.orEmpty().forEach { member ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Avatar(url = member.avatarUrl, name = member.displayName ?: member.email, size = 36.dp)
                        Spacer(Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = member.displayName ?: member.email,
                                style = MaterialTheme.typography.bodyMedium,
                            )
                            Text(
                                text = if (member.role == "ADMIN") "管理员" else "成员",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        if (group?.isAdmin == true && member.userId != viewModel.currentUserId) {
                            AssistChip(
                                onClick = {
                                    viewModel.setRole(
                                        member.userId,
                                        if (member.role == "ADMIN") "MEMBER" else "ADMIN",
                                    )
                                },
                                label = { Text(if (member.role == "ADMIN") "取消管理" else "设为管理") },
                            )
                            TextButton(onClick = { removing = member }) { Text("移除") }
                        }
                    }
                }
            }

            Spacer(Modifier.height(12.dp))
            if (group?.isAdmin == true && !isDm) {
                SettingRow("邀请成员", "搜索昵称，选中的人直接加入频道") {
                    TextButton(
                        onClick = {
                            invitePickerOpen = true
                            viewModel.openInvitePicker()
                        },
                        enabled = !state.busy,
                    ) { Text("添加") }
                }
            }

            if (!isDm) {
                Spacer(Modifier.height(24.dp))
                OutlinedButton(
                    onClick = { confirmLeave = true },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("退出频道", color = MaterialTheme.colorScheme.error)
                }
            }
            Spacer(Modifier.height(32.dp))
        }
    }

    if (invitePickerOpen) {
        InviteMemberDialog(
            candidates = state.inviteCandidates,
            query = state.inviteQuery,
            loading = state.inviteCandidatesLoading,
            error = state.inviteCandidatesError,
            notice = state.notice,
            busy = state.busy,
            onQueryChange = viewModel::updateInviteQuery,
            onRetry = viewModel::loadInviteCandidates,
            onInvite = viewModel::invite,
            onDismiss = { invitePickerOpen = false },
        )
    }

    if (renameOpen && group != null) {
        var draft by remember { mutableStateOf(group.name) }
        SlideAlertDialog(
            onDismissRequest = { renameOpen = false },
            title = { Text("修改频道名称") },
            text = {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it },
                    singleLine = true,
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.rename(draft)
                        renameOpen = false
                    },
                    enabled = draft.isNotBlank(),
                ) { Text("保存") }
            },
            dismissButton = {
                TextButton(onClick = { renameOpen = false }) { Text("取消") }
            },
        )
    }

    val memberToRemove = removing
    if (memberToRemove != null) {
        SlideAlertDialog(
            onDismissRequest = { removing = null },
            title = { Text("移除成员") },
            text = {
                Text("把 ${memberToRemove.displayName ?: memberToRemove.email} 移出这个频道？")
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.removeMember(memberToRemove.userId)
                        removing = null
                    },
                ) { Text("移除", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { removing = null }) { Text("取消") } },
        )
    }

    if (confirmLeave) {
        SlideAlertDialog(
            onDismissRequest = { confirmLeave = false },
            title = { Text("退出频道") },
            text = { Text("退出后将不再接收这个频道的消息，历史消息也不会保留在列表里。") },
            confirmButton = {
                TextButton(
                    onClick = {
                        confirmLeave = false
                        viewModel.leave()
                    },
                ) { Text("退出", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { confirmLeave = false }) { Text("取消") }
            },
        )
    }
}

@Composable
private fun SettingRow(
    title: String,
    subtitle: String,
    trailing: @Composable () -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            if (subtitle.isNotBlank()) Text(
                subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        trailing()
    }
}

@Composable
private fun ToolRow(icon: ImageVector, title: String, onClick: () -> Unit, last: Boolean = false) {
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).heightIn(min = 54.dp).padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, Modifier.size(22.dp), tint = MaterialTheme.colorScheme.primary)
        Text(title, Modifier.weight(1f).padding(start = 14.dp), fontSize = 16.sp)
        Icon(ChatIcons.next, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    if (!last) {
        HorizontalDivider(
            Modifier.padding(start = 52.dp), thickness = 0.5.dp,
            color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.12f),
        )
    }
}
