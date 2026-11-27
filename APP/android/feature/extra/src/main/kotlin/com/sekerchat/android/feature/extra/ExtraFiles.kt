package com.sekerchat.android.feature.extra

import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.network.ApiException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request
import java.io.File

/** Characters the app strips when it turns a server-provided name into a local file name. */
private const val ILLEGAL_NAME_CHARS = "/\\:*?\"<>|"

internal fun safeDownloadName(originalName: String): String {
    val cleaned = originalName
        .map { char -> if (char in ILLEGAL_NAME_CHARS || char.code < 0x20) '_' else char }
        .joinToString("")
        .trim()
        .take(120)
    return cleaned.ifBlank { "artifact" }
}

/**
 * Downloads an artifact's bytes into the app's downloads directory.
 *
 * The authenticated `/content` route is used instead of `/download-url`: the presigned object URL
 * points at the storage endpoint (`S3_PUBLIC_ENDPOINT`), which is frequently unreachable from a
 * phone, and rebasing it would break the signature. Same reasoning as `FilesRepository.download`.
 *
 * An existing file of the same name with the same size is reused, so tapping twice on a flaky
 * network does not re-download.
 */
internal suspend fun downloadArtifact(
    container: AppContainer,
    groupId: String,
    artifact: ExtraArtifact,
): File = withContext(Dispatchers.IO) {
    val directory = container.files.downloadDirectory()
    val target = File(directory, safeDownloadName(artifact.originalName))

    if (artifact.size > 0L && target.isFile && target.length() == artifact.size) {
        return@withContext target
    }

    val url = resolveArtifactContentUrl(container, groupId, artifact)
    val request = Request.Builder().url(url).get().build()

    container.client.rawClient.newCall(request).execute().use { response ->
        if (!response.isSuccessful) {
            throw ApiException(
                status = response.code,
                code = "HTTP_${response.code}",
                message = if (response.code == 404) {
                    "文件在服务器上已不存在。"
                } else {
                    "下载失败（${response.code}）。"
                },
            )
        }

        val temporary = File(directory, "${target.name}.part")
        response.body.byteStream().use { input ->
            temporary.outputStream().use { output -> input.copyTo(output) }
        }
        if (temporary.length() <= 0L) {
            temporary.delete()
            throw IllegalStateException("下载失败：服务器返回了空文件。")
        }
        if (target.exists()) target.delete()
        if (!temporary.renameTo(target)) {
            temporary.copyTo(target, overwrite = true)
            temporary.delete()
        }
        target
    }
}

private fun resolveArtifactContentUrl(
    container: AppContainer,
    groupId: String,
    artifact: ExtraArtifact,
): String {
    // `contentUrl` from the API is rebased onto the configured origin by FilesRepository.
    container.files.resolveUrl(artifact.contentUrl)?.let { return it }

    val origin = container.client.address.origin
    check(origin.isNotEmpty()) { "服务器地址尚未配置。" }
    return "$origin/api/groups/$groupId/artifacts/${artifact.id}/content"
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
