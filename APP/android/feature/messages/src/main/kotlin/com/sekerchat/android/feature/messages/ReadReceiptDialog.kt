package com.sekerchat.android.feature.messages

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
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.sekerchat.android.core.ui.SlideAlertDialog
import com.sekerchat.android.core.ui.Avatar
import com.sekerchat.android.core.ui.Avatar

@Composable
internal fun ReadReceiptDialog(
    receipt: com.sekerchat.android.core.model.MessageReadReceipt,
    onDismiss: () -> Unit,
) {
    com.sekerchat.android.core.ui.SlideAlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("已读回执") },
        text = {
            Column(
                modifier = Modifier
                    .heightIn(max = 320.dp)
                    .verticalScroll(rememberScrollState()),
            ) {
                Text(
                    text = "已读 ${receipt.readCount}/${receipt.totalRecipients}",
                    style = MaterialTheme.typography.bodyMedium,
                )
                Spacer(Modifier.height(8.dp))
                receipt.readBy.forEach { member ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Avatar(
                            url = member.avatarUrl,
                            name = member.displayName.ifBlank { member.email },
                            size = 28.dp,
                        )
                        Spacer(Modifier.width(10.dp))
                        Text(
                            text = member.displayName.ifBlank { member.email },
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                }
                if (receipt.unreadCount > 0) {
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = "还有 ${receipt.unreadCount} 人未读",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text("关闭") }
        },
    )
}
