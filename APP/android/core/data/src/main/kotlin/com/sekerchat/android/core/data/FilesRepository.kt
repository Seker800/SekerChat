package com.sekerchat.android.core.data

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import com.sekerchat.android.core.model.Attachment
import com.sekerchat.android.core.model.CompleteUploadPart
import com.sekerchat.android.core.model.CompleteUploadRequest
import com.sekerchat.android.core.model.InitiateUploadRequest
import com.sekerchat.android.core.network.ApiException
import com.sekerchat.android.core.network.SekerChatClient
import com.sekerchat.android.core.network.apiCall
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okio.BufferedSink
import java.io.File
import java.io.InputStream

/**
 * Uploads go through the same resumable multipart session the web client uses, so a phone on a
 * flaky network can retry individual parts instead of restarting the file.
 */
class FilesRepository(
    private val context: Context,
    private val client: SekerChatClient,
) {

    data class PickedFile(val uri: Uri, val name: String, val mimeType: String, val size: Long)

    fun describe(uri: Uri): PickedFile? {
        val resolver = context.contentResolver
        val mime = resolver.getType(uri) ?: "application/octet-stream"
        var name = uri.lastPathSegment?.substringAfterLast('/') ?: "file"
        var size = -1L
        runCatching {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)
                ?.use { cursor ->
                    if (cursor.moveToFirst()) {
                        val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
                        if (nameIndex >= 0 && !cursor.isNull(nameIndex)) name = cursor.getString(nameIndex)
                        if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) size = cursor.getLong(sizeIndex)
                    }
                }
        }
        if (size < 0) {
            size = runCatching {
                resolver.openAssetFileDescriptor(uri, "r")?.use { it.length }
            }.getOrNull() ?: return null
        }
        if (size <= 0) return null
        return PickedFile(uri, name, mime, size)
    }

    /** Streams the picked file to the server and returns the attachment the message refers to. */
    suspend fun upload(
        groupId: String,
        file: PickedFile,
        onProgress: (sent: Long, total: Long) -> Unit = { _, _ -> },
    ): Result<Attachment> = withContext(Dispatchers.IO) {
        runCatching {
            val session = apiCall {
                client.api().initiateUpload(
                    InitiateUploadRequest(
                        kind = "CHAT_ATTACHMENT",
                        groupId = groupId,
                        fileName = file.name,
                        mimeType = file.mimeType,
                        size = file.size,
                    ),
                )
            }

            val partSize = if (session.partSizeBytes > 0) session.partSizeBytes else DEFAULT_PART_SIZE
            val partCount = ((file.size + partSize - 1) / partSize).toInt()
            val completed = mutableListOf<CompleteUploadPart>()

            try {
            for (partIndex in 0 until partCount) {
                val partNumber = partIndex + 1
                val start = partIndex * partSize
                val length = minOf(partSize, file.size - start)
                val body = StreamRangeRequestBody(
                    openStream = { context.contentResolver.openInputStream(file.uri) ?: error("无法读取文件") },
                    start = start,
                    length = length,
                    progress = { read -> onProgress(start + read, file.size) },
                )
                val part = apiCall { client.api().uploadPart(session.id, partNumber, body) }
                completed += CompleteUploadPart(part.partNumber, part.etag)
            }

            val finalized = apiCall {
                client.api().completeUpload(session.id, CompleteUploadRequest(completed))
            }
            finalized.file
            } catch (error: Exception) {
                // A half-finished session is useless to keep; the next attempt starts clean.
                runCatching { client.api().abortUpload(session.id) }
                throw error
            }
        }
    }

    /**
     * Downloads to app storage. Returns the local file ready for the system share sheet.
     *
     * When the expected size matches an existing copy the network call is skipped, so tapping the
     * same attachment twice never downloads it twice.
     */
    suspend fun download(
        groupId: String,
        fileId: String,
        fileName: String,
        expectedBytes: Long? = null,
    ): Result<File> =
        withContext(Dispatchers.IO) {
            runCatching {
                val existing = File(downloadDirectory(), safeName(fileName))
                if (expectedBytes != null && expectedBytes > 0 &&
                    existing.isFile && existing.length() == expectedBytes
                ) {
                    return@runCatching existing
                }

                // Stream through the authenticated content route instead of a presigned object URL:
                // the presigned host (S3_PUBLIC_ENDPOINT) often points at localhost or an internal
                // address a phone cannot reach, and rebasing it would break the signature.
                val origin = client.address.origin
                val url = "$origin/api/groups/$groupId/files/$fileId/content"
                val request = Request.Builder().url(url).get().build()

                client.rawClient.newCall(request).execute().use { response ->
                    if (!response.isSuccessful) throw ApiException(response.code, "HTTP_${response.code}", "下载失败（${response.code}）")
                    val target = File(downloadDirectory(), safeName(fileName))
                    target.outputStream().use { output ->
                        response.body.byteStream().use { input -> input.copyTo(output) }
                    }
                    target
                }
            }
        }

    fun downloadDirectory(): File =
        File(context.filesDir, "downloads").apply { mkdirs() }

    /** Removes downloaded attachments; called on sign-out. */
    fun clearDownloads() {
        runCatching { downloadDirectory().listFiles()?.forEach { it.delete() } }
    }

    /**
     * Rebases API-owned URLs onto the configured origin.
     *
     * Stored avatar and attachment URLs may carry the host they were created with (`localhost:5173`
     * in development, or an old public host). Only paths under `/api/` are rebased; signed object
     * storage URLs keep their own host so the signature stays valid. Mirrors the web client's
     * `resolveApiResourceUrl`.
     */
    /** Reads a picked image fully into memory for avatar/icon uploads, refusing oversized files. */
    fun readBytes(uri: Uri, maxBytes: Long = 5L * 1024 * 1024): ByteArray? = runCatching {
        context.contentResolver.openInputStream(uri)?.use { input ->
            val bytes = input.readBytes()
            if (bytes.size > maxBytes) null else bytes
        }
    }.getOrNull()

    fun resolveUrl(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        val origin = client.address.origin
        if (raw.startsWith("/")) return if (origin.isEmpty()) null else "$origin$raw"
        if (!raw.startsWith("http://") && !raw.startsWith("https://")) {
            return if (origin.isEmpty()) null else "$origin/$raw"
        }

        val parsed = runCatching { java.net.URI(raw) }.getOrNull() ?: return raw
        val path = parsed.rawPath ?: return raw
        if (!path.startsWith("/api/")) return raw
        if (origin.isEmpty()) return raw
        val query = parsed.rawQuery?.let { "?$it" }.orEmpty()
        return "$origin$path$query"
    }

    private fun safeName(name: String): String =
        name.replace(Regex("[/\\\\:*?\"<>|]"), "_").take(120).ifBlank { "file" }

    private companion object {
        const val DEFAULT_PART_SIZE = 32L * 1024 * 1024
    }
}

/** Streams exactly [length] bytes starting at [start] without loading the file into memory. */
private class StreamRangeRequestBody(
    private val openStream: () -> InputStream,
    private val start: Long,
    private val length: Long,
    private val progress: (Long) -> Unit,
) : RequestBody() {

    override fun contentType() = "application/octet-stream".toMediaTypeOrNull()

    override fun contentLength(): Long = length

    override fun writeTo(sink: BufferedSink) {
        openStream().use { input ->
            var skipped = 0L
            while (skipped < start) {
                val step = input.skip(start - skipped)
                if (step <= 0) break
                skipped += step
            }
            val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
            var remaining = length
            var sent = 0L
            while (remaining > 0) {
                val read = input.read(buffer, 0, minOf(buffer.size.toLong(), remaining).toInt())
                if (read < 0) break
                sink.write(buffer, 0, read)
                remaining -= read
                sent += read
                progress(sent)
            }
            check(remaining == 0L) { "文件在上传过程中被截断了。" }
        }
    }
}

