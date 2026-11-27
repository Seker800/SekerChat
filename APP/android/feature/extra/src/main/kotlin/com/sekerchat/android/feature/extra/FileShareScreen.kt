package com.sekerchat.android.feature.extra

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.widget.Toast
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.ui.SlideAlertDialog
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.LoadingBox
import kotlinx.coroutines.delay

/**
 * 公开文件分享链接: create or rotate a public link for one channel file, then copy it.
 *
 * The link points at the web client (`/s#t=<token>`), so a copied link is useful outside the app;
 * the password is separate and has to be forwarded by the owner.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FileShareScreen(
    container: AppContainer,
    groupId: String,
    fileId: String,
    onBack: () -> Unit,
    /**
     * Optional hint shown until the API returns the real name; the server value always wins, so a
     * caller without the name can omit it instead of encoding it into the nav route.
     */
    fileName: String = "",
    viewModel: FileShareViewModel = viewModel(
        factory = fileShareViewModelFactory(container, groupId, fileId),
    ),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var confirmRotate by remember { mutableStateOf(false) }

    LaunchedEffect(state.notice) {
        if (state.notice != null) {
            delay(2500)
            viewModel.clearNotice()
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("公开分享链接") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回")
                    }
                },
            )
        },
    ) { padding ->
        if (state.loading && state.share == null) {
            LoadingBox(modifier = Modifier.padding(padding))
        } else {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 12.dp),
            ) {
                if (state.error != null) InlineNotice(state.error.orEmpty(), isError = true)
                if (state.notice != null) InlineNotice(state.notice.orEmpty())

                FileCard(
                    fileName = state.share?.fileName?.takeIf { it.isNotBlank() } ?: fileName,
                    share = state.share,
                )

                Spacer(Modifier.height(16.dp))
                Text("分享链接", style = MaterialTheme.typography.titleSmall)
                Spacer(Modifier.height(8.dp))
                ShareLinkBlock(
                    share = state.share,
                    password = state.password,
                    onCopyLink = { url -> copyToClipboard(context, "分享链接", url) },
                    onCopyPassword = { value -> copyToClipboard(context, "访问密码", value) },
                )

                Spacer(Modifier.height(16.dp))
                OutlinedTextField(
                    value = state.password,
                    onValueChange = viewModel::setPassword,
                    label = { Text("访问密码") },
                    supportingText = { Text("12-64 位字母和数字，需同时包含大写、小写和数字") },
                    trailingIcon = {
                        TextButton(onClick = viewModel::generatePassword) { Text("随机") }
                    },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )

                Spacer(Modifier.height(16.dp))
                Text("有效期", style = MaterialTheme.typography.titleSmall)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    EXPIRY_CHOICES.forEach { days ->
                        FilterChip(
                            selected = state.expiryDays == days,
                            onClick = { viewModel.setExpiryDays(days) },
                            label = { Text("$days 天") },
                        )
                    }
                }
                val previewExpiry = remember(state.expiryDays) { viewModel.previewExpiresAt() }
                Text(
                    text = "保存后到期：${formatDateTime(previewExpiry)}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )

                Spacer(Modifier.height(20.dp))
                if (state.exists) {
                    Button(
                        onClick = viewModel::createOrSave,
                        enabled = !state.busy,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(if (state.busy) "保存中…" else "保存修改")
                    }
                    Spacer(Modifier.height(8.dp))
                    OutlinedButton(
                        onClick = { confirmRotate = true },
                        enabled = !state.busy,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("重置链接")
                    }
                    Text(
                        text = "重置后旧链接立即失效，需要把新链接重新发给对方。",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 6.dp),
                    )
                    Spacer(Modifier.height(8.dp))
                    OutlinedButton(
                        onClick = viewModel::revoke,
                        enabled = !state.busy,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text("撤销分享", color = MaterialTheme.colorScheme.error)
                    }
                } else {
                    Button(
                        onClick = viewModel::createOrSave,
                        enabled = !state.busy,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(if (state.busy) "创建中…" else "创建分享链接")
                    }
                }

                Spacer(Modifier.height(24.dp))
            }
        }
    }

    if (confirmRotate) {
        SlideAlertDialog(
            onDismissRequest = { confirmRotate = false },
            title = { Text("重置分享链接？") },
            text = { Text("会生成新的链接和访问密码，之前发出去的链接立即失效。") },
            confirmButton = {
                TextButton(
                    onClick = {
                        confirmRotate = false
                        viewModel.rotate()
                    },
                ) { Text("重置") }
            },
            dismissButton = {
                TextButton(onClick = { confirmRotate = false }) { Text("取消") }
            },
        )
    }
}

private val EXPIRY_CHOICES = listOf(1, 3, 7, 30)

@Composable
private fun FileCard(fileName: String, share: ManagedFileShare?) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    Icons.Default.Description,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = fileName.ifBlank { "频道文件" },
                    style = MaterialTheme.typography.titleSmall,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Spacer(Modifier.height(10.dp))
            HorizontalDivider(thickness = 0.5.dp)
            Spacer(Modifier.height(10.dp))
            InfoRow("状态", shareStatusLabel(share?.status))
            InfoRow("有效至", formatDateTime(share?.expiresAt).ifBlank { "—" })
            InfoRow("下载次数", "${share?.downloadCount ?: 0} 次")
            InfoRow(
                label = "最近下载",
                value = share?.lastDownloadedAt?.let { formatDateTime(it) }?.takeIf { it.isNotBlank() }
                    ?: "还没有人下载",
            )
            share?.activatedBy?.let { activatedBy -> InfoRow("创建人", activatedBy.label) }
        }
    }
}

@Composable
private fun InfoRow(label: String, value: String) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.width(76.dp),
        )
        Text(text = value, style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
private fun ShareLinkBlock(
    share: ManagedFileShare?,
    password: String,
    onCopyLink: (String) -> Unit,
    onCopyPassword: (String) -> Unit,
) {
    val url = share?.url.orEmpty()
    if (share?.exists != true || url.isBlank()) {
        Text(
            text = "还没有公开分享链接。确认密码和有效期后点下面的按钮创建一条。",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    } else {
        OutlinedTextField(
            value = url,
            onValueChange = {},
            readOnly = true,
            label = { Text("链接") },
            maxLines = 3,
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { onCopyLink(url) }, modifier = Modifier.weight(1f)) {
                Icon(
                    Icons.Default.ContentCopy,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp),
                )
                Spacer(Modifier.width(6.dp))
                Text("复制链接")
            }
            if (password.isNotBlank()) {
                OutlinedButton(
                    onClick = { onCopyPassword(password) },
                    modifier = Modifier.weight(1f),
                ) {
                    Icon(
                        Icons.Default.Link,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp),
                    )
                    Spacer(Modifier.width(6.dp))
                    Text("复制密码")
                }
            }
        }
    }
}

private fun shareStatusLabel(status: String?): String = when (status) {
    null -> "未创建"
    "ACTIVE" -> "有效"
    "EXPIRED" -> "已过期"
    "REVOKED" -> "已撤销"
    "CHANNEL_ARCHIVED" -> "频道已归档"
    "DRAFT" -> "未创建"
    else -> status
}

private fun copyToClipboard(context: Context, label: String, text: String) {
    if (text.isBlank()) return
    val clipboard = context.getSystemService(ClipboardManager::class.java) ?: return
    clipboard.setPrimaryClip(ClipData.newPlainText(label, text))
    // Android 13+ shows its own clipboard confirmation; a second toast would be noise.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
        Toast.makeText(context, "已复制", Toast.LENGTH_SHORT).show()
    }
}
