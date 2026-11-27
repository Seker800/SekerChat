package com.sekerchat.android.feature.settings

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.sekerchat.android.core.ui.SlideAlertDialog

@Composable
fun PasswordDialog(
    busy: Boolean,
    error: String?,
    changed: Boolean,
    onSubmit: (current: String, next: String) -> Unit,
    onDismiss: () -> Unit,
) {
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    val mismatch = confirm.isNotEmpty() && confirm != next

    SlideAlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (changed) "密码已修改" else "修改密码") },
        text = {
            if (changed) {
                Text("下次登录请使用新密码。")
            } else {
                Column {
                    OutlinedTextField(
                        value = current,
                        onValueChange = { current = it },
                        label = { Text("当前密码") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = next,
                        onValueChange = { next = it },
                        label = { Text("新密码（至少 8 位）") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                    )
                    OutlinedTextField(
                        value = confirm,
                        onValueChange = { confirm = it },
                        label = { Text("确认新密码") },
                        singleLine = true,
                        isError = mismatch,
                        visualTransformation = PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                    )
                    val hint = when {
                        mismatch -> "两次输入的新密码不一致"
                        error != null -> error
                        else -> null
                    }
                    if (hint != null) {
                        Text(
                            text = hint,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.error,
                            modifier = Modifier.padding(top = 8.dp),
                        )
                    }
                }
            }
        },
        confirmButton = {
            TextButton(
                onClick = {
                    if (changed) onDismiss() else onSubmit(current, next)
                },
                enabled = !busy && (changed || (next.isNotBlank() && next == confirm)),
            ) { Text(if (changed) "知道了" else if (busy) "提交中…" else "确定") }
        },
        dismissButton = if (changed) {
            null
        } else {
            { TextButton(onClick = onDismiss) { Text("取消") } }
        },
    )
}
