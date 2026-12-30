package com.sekerchat.android.feature.messages

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sekerchat.android.core.model.GroupMember
import com.sekerchat.android.core.ui.Avatar
import com.sekerchat.android.core.ui.ChatIcons
import com.sekerchat.android.core.ui.GlassButton

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun Composer(
    modifier: Modifier = Modifier,
    draft: String,
    onDraftChange: (String) -> Unit,
    onCaretChange: (Int) -> Unit = {},
    onSend: () -> Unit,
    onAttach: () -> Unit,
    uploadLabel: String?,
    enabled: Boolean,
) {
    Surface(
        color = MaterialTheme.colorScheme.background,
        tonalElevation = 0.dp,
        modifier = modifier,
    ) {
        Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp)) {
            if (uploadLabel != null) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 1.5.dp)
                    Spacer(Modifier.width(8.dp))
                    Text(uploadLabel, style = MaterialTheme.typography.labelSmall)
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                GlassButton(ChatIcons.add, "添加附件", onAttach)
                Spacer(Modifier.width(6.dp))
                // TextFieldValue keeps the caret; the draft itself stays a plain String upstream.
                val field = remember { mutableStateOf(TextFieldValue(draft)) }
                LaunchedEffect(draft) {
                    if (field.value.text != draft) {
                        field.value = field.value.copy(text = draft)
                    }
                }
                val colors = MaterialTheme.colorScheme
                val shape = RoundedCornerShape(25.dp)
                val canSend = enabled && draft.isNotBlank()
                Row(
                    Modifier.weight(1f).shadow(4.dp, shape, spotColor = Color(0x30334362))
                        .background(colors.surface, shape)
                        .border(0.5.dp, colors.onSurface.copy(alpha = 0.09f), shape)
                        .padding(start = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    BasicTextField(
                        value = field.value,
                        onValueChange = { value ->
                            field.value = value
                            onDraftChange(value.text)
                            onCaretChange(value.selection.start)
                        },
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp, max = 160.dp),
                        textStyle = MaterialTheme.typography.bodyLarge.copy(color = colors.onSurface),
                        cursorBrush = SolidColor(colors.primary),
                        maxLines = 5,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                        keyboardActions = KeyboardActions(onSend = { if (canSend) onSend() }),
                        decorationBox = { input ->
                            Box(Modifier.padding(vertical = 10.dp), contentAlignment = Alignment.CenterStart) {
                                if (field.value.text.isEmpty()) {
                                    Text("发消息…", color = colors.onSurfaceVariant, fontSize = 16.sp)
                                }
                                input()
                            }
                        },
                    )
                    IconButton(onClick = onSend, enabled = canSend) {
                        Box(
                            Modifier.size(34.dp).background(
                                if (canSend) colors.primary else colors.onSurface.copy(alpha = 0.10f),
                                CircleShape,
                            ),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                ChatIcons.send, "发送", Modifier.size(21.dp),
                                tint = if (canSend) colors.onPrimary else colors.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }
    }
}

private val mentionPattern = Regex("(?:^|\\s)@([^\\s@]*)$")

/** Members matching the `@` token that is currently being typed (caret assumed at the end). */
internal fun mentionSuggestions(
    text: String,
    members: List<GroupMember>,
    caret: Int = text.length,
): List<GroupMember> {
    val prefix = text.take(caret.coerceIn(0, text.length))
    val query = mentionPattern.find(prefix)?.groupValues?.get(1)?.lowercase() ?: return emptyList()
    return members
        .filter { member ->
            val label = (member.displayName ?: member.email).lowercase()
            label.contains(query) || member.email.lowercase().contains(query)
        }
        .take(6)
}

/** Replaces the in-progress `@token` with the picked member, matching the web client's rule. */
internal fun insertMention(text: String, member: GroupMember): String {
    val at = text.lastIndexOf('@')
    if (at < 0) return text
    val label = member.displayName?.trim().orEmpty().ifEmpty { member.email }
    val ambiguous = label.any { it.isWhitespace() } || label.contains('@')
    val token = if (ambiguous) member.email else label
    return text.substring(0, at) + "@" + token + " "
}

@Composable
internal fun MentionSuggestionList(members: List<GroupMember>, onPick: (GroupMember) -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.surface)
            .heightIn(max = 240.dp)
            .verticalScroll(rememberScrollState()),
    ) {
        members.forEach { member ->
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onPick(member) }
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Avatar(
                    url = member.avatarUrl,
                    name = member.displayName ?: member.email,
                    size = 28.dp,
                    shape = CircleShape,
                )
                Spacer(Modifier.width(10.dp))
                Text(
                    text = member.displayName ?: member.email,
                    style = MaterialTheme.typography.bodyMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = member.email,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
internal fun ReplyPreviewBar(name: String, preview: String, onCancel: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.surface)
            .padding(start = 16.dp, end = 4.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = "回复 $name",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.primary,
            )
            Text(
                text = preview.ifBlank { "[附件]" },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        IconButton(onClick = onCancel) {
            Icon(Icons.Default.Close, contentDescription = "取消引用")
        }
    }
}
