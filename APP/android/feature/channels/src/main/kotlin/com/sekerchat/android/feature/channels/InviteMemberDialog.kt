package com.sekerchat.android.feature.channels

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.sekerchat.android.core.model.UserOption
import com.sekerchat.android.core.ui.Avatar
import com.sekerchat.android.core.ui.InlineNotice
import com.sekerchat.android.core.ui.SlideAlertDialog

/**
 * 邀请成员：按昵称搜人，点谁就邀请谁。
 *
 * 邮箱只在请求体里使用，不作为交互入口——用户认的是昵称，不是别人的邮箱。
 * 只有昵称重复时，才把那一条的邮箱作为小字提示放出来。
 */
@Composable
fun InviteMemberDialog(
    candidates: List<UserOption>,
    query: String,
    loading: Boolean,
    error: String?,
    notice: String?,
    busy: Boolean,
    onQueryChange: (String) -> Unit,
    onRetry: () -> Unit,
    onInvite: (UserOption) -> Unit,
    onDismiss: () -> Unit,
) {
    val matches = remember(candidates, query) { matchInviteCandidates(candidates, query) }
    val duplicatedLabels = remember(candidates) { duplicatedInviteLabels(candidates) }
    val focusRequester = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { focusRequester.requestFocus() } }

    SlideAlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("邀请成员") },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 420.dp)
                    .verticalScroll(rememberScrollState()),
            ) {
                OutlinedTextField(
                    value = query,
                    onValueChange = onQueryChange,
                    label = { Text("搜索昵称或邮箱") },
                    placeholder = { Text("输入昵称就能找到人") },
                    singleLine = true,
                    leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
                    modifier = Modifier
                        .fillMaxWidth()
                        .focusRequester(focusRequester),
                )
                if (notice != null) InlineNotice(notice)
                if (error != null) InlineNotice(error, isError = true)
                Spacer(Modifier.height(8.dp))

                when {
                    loading && candidates.isEmpty() -> Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                        Spacer(Modifier.width(10.dp))
                        Text(
                            text = "正在读取可邀请的成员…",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }

                    candidates.isEmpty() -> Column {
                        Text(
                            text = error ?: "没有可邀请的人：要么都已经在频道里，要么系统里还没有别的成员。",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        TextButton(onClick = onRetry, enabled = !loading) { Text("重新加载") }
                    }

                    matches.isEmpty() -> Text(
                        text = "没有匹配「${query.trim()}」的成员",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )

                    else -> matches.forEach { person ->
                        InviteCandidateRow(
                            person = person,
                            showEmail = inviteLabel(person) in duplicatedLabels,
                            busy = busy,
                            onInvite = { onInvite(person) },
                        )
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("完成") } },
    )
}

@Composable
private fun InviteCandidateRow(
    person: UserOption,
    showEmail: Boolean,
    busy: Boolean,
    onInvite: () -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Avatar(url = person.avatarUrl, name = inviteLabel(person), size = 36.dp)
        Column(modifier = Modifier.weight(1f).padding(start = 10.dp)) {
            Text(
                text = inviteLabel(person),
                style = MaterialTheme.typography.bodyMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (showEmail) {
                Text(
                    text = person.email,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        TextButton(onClick = onInvite, enabled = !busy) { Text("邀请") }
    }
}

/** 昵称重名时才需要额外信息，这里提前算出哪些标签是重复的。 */
internal fun duplicatedInviteLabels(candidates: List<UserOption>): Set<String> =
    candidates
        .groupingBy { inviteLabel(it).lowercase() }
        .eachCount()
        .filterValues { it > 1 }
        .keys
