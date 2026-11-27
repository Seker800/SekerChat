package com.sekerchat.android.feature.messages

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.model.Attachment
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import java.io.File

/**
 * Writes a downloaded image into the system gallery.
 *
 * API 29+ goes through MediaStore so the file is visible in Photos immediately; older devices
 * fall back to the app's external pictures folder (still reachable through the share sheet).
 */
fun saveImageToGallery(context: Context, file: File, displayName: String, mimeType: String): Boolean =
    runCatching {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = context.contentResolver
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, displayName)
                put(MediaStore.MediaColumns.MIME_TYPE, mimeType.ifBlank { "image/jpeg" })
                put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/SekerChat")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                ?: return false
            resolver.openOutputStream(uri)?.use { output ->
                file.inputStream().use { input -> input.copyTo(output) }
            } ?: return false
            values.clear()
            values.put(MediaStore.MediaColumns.IS_PENDING, 0)
            resolver.update(uri, values, null, null)
            true
        } else {
            val dir = File(context.getExternalFilesDir(Environment.DIRECTORY_PICTURES), "SekerChat")
                .apply { mkdirs() }
            file.copyTo(File(dir, displayName), overwrite = true)
            true
        }
    }.getOrDefault(false)

/** Two explicit choices instead of one picker that opens a file browser. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AttachChoiceSheet(
    onPickPhoto: () -> Unit,
    onPickFile: () -> Unit,
    onDismiss: () -> Unit,
) {
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(modifier = Modifier.fillMaxWidth().padding(bottom = 24.dp)) {
            Text(
                text = "发送",
                style = MaterialTheme.typography.titleSmall,
                modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp),
            )
            SheetRow("照片") {
                onDismiss()
                onPickPhoto()
            }
            SheetRow("文件") {
                onDismiss()
                onPickFile()
            }
        }
    }
}

/**
 * Long-press actions for any attachment.
 *
 * Images offer gallery save + share; other files offer open, save-to-device (SAF) and share.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AttachmentActionSheet(
    attachment: Attachment,
    container: AppContainer,
    groupId: String,
    context: Context,
    scope: CoroutineScope,
    onSaveToDevice: (File, String) -> Unit,
    onDismiss: () -> Unit,
) {
    fun fetchThen(action: (File) -> Unit, failure: String) {
        scope.launch {
            container.files.download(
                groupId,
                attachment.fileId.ifBlank { attachment.id },
                attachment.originalName,
                attachment.size,
            )
                .onSuccess(action)
                .onFailure { error ->
                    android.widget.Toast.makeText(
                        context,
                        error.message ?: failure,
                        android.widget.Toast.LENGTH_LONG,
                    ).show()
                }
        }
    }

    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(modifier = Modifier.fillMaxWidth().padding(bottom = 24.dp)) {
            Text(
                text = attachment.originalName,
                style = MaterialTheme.typography.titleSmall,
                maxLines = 1,
                modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp),
            )

            if (attachment.isImage) {
                SheetRow("保存到相册") {
                    onDismiss()
                    fetchThen(
                        action = { file ->
                            val saved = saveImageToGallery(
                                context,
                                file,
                                attachment.originalName.ifBlank { "image.jpg" },
                                attachment.mimeType,
                            )
                            android.widget.Toast.makeText(
                                context,
                                if (saved) "已保存到相册" else "保存失败",
                                android.widget.Toast.LENGTH_SHORT,
                            ).show()
                        },
                        failure = "下载失败，请稍后再试。",
                    )
                }
            } else {
                SheetRow("打开") {
                    onDismiss()
                    fetchThen(
                        action = { file -> openFile(context, file, attachment.mimeType) },
                        failure = "下载失败，请稍后再试。",
                    )
                }
                SheetRow("保存到手机") {
                    onDismiss()
                    fetchThen(
                        action = { file -> onSaveToDevice(file, attachment.originalName) },
                        failure = "下载失败，请稍后再试。",
                    )
                }
            }

            SheetRow("转发到其他应用") {
                onDismiss()
                fetchThen(
                    action = { file -> shareFile(context, file, attachment.mimeType) },
                    failure = "下载失败，请稍后再试。",
                )
            }
        }
    }
}

/** Opens a downloaded attachment with whichever app handles its type. */
fun openFile(context: Context, file: File, mimeType: String) {
    val uri = androidx.core.content.FileProvider.getUriForFile(
        context,
        "${context.packageName}.fileprovider",
        file,
    )
    val intent = android.content.Intent(android.content.Intent.ACTION_VIEW).apply {
        setDataAndType(uri, mimeType.ifBlank { "*/*" })
        addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    runCatching { context.startActivity(android.content.Intent.createChooser(intent, "打开文件")) }
}

@Composable
private fun SheetRow(label: String, onClick: () -> Unit) {
    TextButton(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp),
    ) {
        Text(
            text = label,
            color = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}
