package com.sekerchat.android.feature.settings

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.model.ThemeMode
import com.sekerchat.android.core.ui.Avatar
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.Panel
import com.sekerchat.android.core.ui.PreferenceSwitch
import com.sekerchat.android.core.ui.SlideAlertDialog

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    container: AppContainer,
    onChangeServer: () -> Unit,
    onOpenProfile: () -> Unit,
    onOpenSubscriptions: () -> Unit,
    onOpenAlbum: () -> Unit,
    onSignedOut: () -> Unit,
    viewModel: SettingsViewModel = viewModel(factory = settingsViewModelFactory(container)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    var confirmSignOut by remember { mutableStateOf(false) }
    var showPasswordDialog by remember { mutableStateOf(false) }

    LaunchedEffect(state.signedOut) {
        if (state.signedOut) onSignedOut()
    }

    Scaffold(
        topBar = { com.sekerchat.android.core.ui.CompactTabHeader(title = "我的") },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp),
        ) {
            if (state.error != null) InlineNotice(state.error.orEmpty(), isError = true)

            Card(
                shape = MaterialTheme.shapes.extraLarge,
                colors = androidx.compose.material3.CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 8.dp)
                    .clickable { onOpenProfile() },
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Avatar(url = state.user?.avatarUrl, name = state.user?.displayName, size = 48.dp)
                    Spacer(Modifier.padding(start = 12.dp))
                    Column(modifier = Modifier.weight(1f).padding(start = 12.dp)) {
                        Text(
                            text = state.user?.displayName ?: "未设置昵称",
                            style = MaterialTheme.typography.titleSmall,
                        )
                        Text(
                            text = state.user?.email.orEmpty(),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { showPasswordDialog = true }
                    .padding(vertical = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("修改密码", style = MaterialTheme.typography.bodyLarge)
            }
            HorizontalDivider()

            if (com.sekerchat.android.core.ui.AppFeatures.CONTENT_SURFACES) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onOpenSubscriptions() }
                        .padding(vertical = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) { Text("文章订阅", style = MaterialTheme.typography.bodyLarge) }
                HorizontalDivider()
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onOpenAlbum() }
                        .padding(vertical = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) { Text("相册", style = MaterialTheme.typography.bodyLarge) }
                HorizontalDivider()
            }

            Spacer(Modifier.height(16.dp))
            Panel {
                Text("外观", style = MaterialTheme.typography.titleSmall)
                Row(
                    Modifier.fillMaxWidth().padding(top = 10.dp)
                        .background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.075f), CircleShape)
                        .padding(3.dp).selectableGroup(),
                ) {
                    ThemeMode.entries.forEach { mode ->
                        val selected = state.themeMode == mode
                        val indicator = if (selected) {
                            Modifier.shadow(3.dp, CircleShape).background(MaterialTheme.colorScheme.surface)
                        } else {
                            Modifier
                        }
                        Text(
                            mode.label(), fontSize = 14.sp, textAlign = TextAlign.Center,
                            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                            modifier = Modifier.weight(1f).then(indicator).clip(CircleShape)
                                .selectable(selected, role = Role.Tab) { viewModel.setTheme(mode) }
                                .padding(vertical = 10.dp),
                        )
                    }
                }

                HorizontalDivider(Modifier.padding(vertical = 16.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("消息通知", style = MaterialTheme.typography.bodyLarge)
                        Text(
                            "关闭后将不再弹出新消息提醒，消息仍会正常收到。",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    PreferenceSwitch(
                        checked = state.notificationsEnabled,
                        onCheckedChange = { viewModel.setNotificationsEnabled(it) },
                    )
                }

                HorizontalDivider(Modifier.padding(vertical = 16.dp))
                BatteryOptimizationRow()
            }

            Spacer(Modifier.height(14.dp))
            Panel {
                Text("服务器", style = MaterialTheme.typography.titleSmall)
                Text(
                    text = state.serverUrl,
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(vertical = 8.dp),
                )
                OutlinedButton(onClick = onChangeServer) { Text("更换服务器地址") }
            }

            Spacer(Modifier.height(14.dp))
            Panel {
                Text("已登录设备", style = MaterialTheme.typography.titleSmall)
                Spacer(Modifier.height(4.dp))
                if (state.devices.isEmpty()) {
                    Text(
                        "没有其他设备记录。",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                state.devices.forEach { device ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(device.deviceName, style = MaterialTheme.typography.bodyMedium)
                            Text(
                                text = if (device.revokedAt != null) {
                                    "已撤销"
                                } else {
                                    val last = device.lastUsedAt ?: device.createdAt
                                    "最近使用 " + (com.sekerchat.android.core.ui.formatMessageTime(last).ifBlank { "未知" })
                                },
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        if (device.revokedAt == null) {
                            TextButton(onClick = { viewModel.revokeDevice(device.id) }) { Text("撤销") }
                        }
                    }
                }
            }

            HorizontalDivider(Modifier.padding(vertical = 16.dp))
            TextButton(
                onClick = { confirmSignOut = true },
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text("退出登录", color = MaterialTheme.colorScheme.error)
            }
            Spacer(Modifier.height(24.dp))
        }
    }

    if (showPasswordDialog) {
        PasswordDialog(
            busy = state.passwordBusy,
            error = state.passwordError,
            changed = state.passwordChanged,
            onSubmit = { current, next -> viewModel.changePassword(current, next) },
            onDismiss = {
                showPasswordDialog = false
                viewModel.clearPasswordState()
            },
        )
    }

    if (confirmSignOut) {
        SlideAlertDialog(
            onDismissRequest = { confirmSignOut = false },
            title = { Text("退出登录") },
            text = { Text("退出后这台设备需要重新用邮箱验证码登录。") },
            confirmButton = {
                TextButton(
                    onClick = {
                        confirmSignOut = false
                        viewModel.signOut()
                    },
                ) { Text("退出", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmSignOut = false }) { Text("取消") } },
        )
    }
}

private fun ThemeMode.label(): String = when (this) {
    ThemeMode.System -> "跟随系统"
    ThemeMode.Light -> "浅色"
    ThemeMode.Dark -> "深色"
}

@Composable
private fun BatteryOptimizationRow() {
    val context = LocalContext.current
    var ignoringBatteryOptimizations by remember {
        mutableStateOf(isIgnoringBatteryOptimizations(context))
    }

    LifecycleResumeEffect(Unit) {
        ignoringBatteryOptimizations = isIgnoringBatteryOptimizations(context)
        onPauseOrDispose { }
    }

    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text("后台运行保护", style = MaterialTheme.typography.bodyLarge)
            Text(
                if (ignoringBatteryOptimizations) {
                    "已关闭电池优化，锁屏后更容易保持消息连接。"
                } else {
                    "关闭电池优化后，锁屏时更不容易被系统断开连接。"
                },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text(
                "小米、OPPO、vivo 等机型还建议在系统设置中允许自启动和后台运行。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        TextButton(
            onClick = {
                val intent = if (ignoringBatteryOptimizations) {
                    appDetailsIntent(context)
                } else {
                    Intent(
                        Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Uri.parse("package:${context.packageName}"),
                    )
                }
                runCatching { context.startActivity(intent) }
                    .onFailure { runCatching { context.startActivity(appDetailsIntent(context)) } }
            },
        ) {
            Text(if (ignoringBatteryOptimizations) "应用设置" else "去关闭")
        }
    }
}

private fun appDetailsIntent(context: Context): Intent =
    Intent(
        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        Uri.parse("package:${context.packageName}"),
    )

private fun isIgnoringBatteryOptimizations(context: Context): Boolean {
    val powerManager = context.getSystemService(PowerManager::class.java) ?: return false
    return powerManager.isIgnoringBatteryOptimizations(context.packageName)
}
