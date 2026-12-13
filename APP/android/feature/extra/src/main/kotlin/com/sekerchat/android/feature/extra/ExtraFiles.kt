package com.sekerchat.android.feature.extra

import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import com.sekerchat.android.core.data.AppContainer
import java.io.File

internal suspend fun downloadArtifact(
    container: AppContainer,
    groupId: String,
    artifact: ExtraArtifact,
): File {
    val url = artifact.contentUrl.takeIf { it.isNotBlank() }
        ?: "/api/groups/$groupId/artifacts/${artifact.id}/content"
    return container.files.downloadContent(url, artifact.originalName, artifact.size).getOrThrow()
}

/** Hands a downloaded file to whichever app claims its MIME type. Returns false when none does. */
internal fun openArtifactFile(context: Context, file: File, mimeType: String): Boolean = runCatching {
    val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
    val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, mimeType.ifBlank { "*/*" })
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    context.startActivity(Intent.createChooser(intent, "打开文件").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    true
}.getOrDefault(false)
