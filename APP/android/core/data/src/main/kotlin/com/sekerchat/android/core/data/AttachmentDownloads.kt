package com.sekerchat.android.core.data

import com.sekerchat.android.core.network.ApiException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.security.MessageDigest

/** Keep the human-readable filename for FileProvider, with identity in its parent directory. */
internal class AttachmentDownloads(private val root: File, private val client: Call.Factory) {
    private val active = mutableSetOf<Call>()
    private var generation = 0L

    suspend fun fetch(account: String, url: String, name: String, expected: Long?): File {
        val session = synchronized(this) { generation }
        return withContext(Dispatchers.IO) {
            val request = Request.Builder().url(url).build()
            val id = MessageDigest.getInstance("SHA-256")
                .digest("$account\u0000${request.url}".toByteArray())
                .joinToString("") { "%02x".format(it) }
            val directory = File(root, id)
            val target = File(directory, safeName(name))
            val call = client.newCall(request)
            val temp = synchronized(this@AttachmentDownloads) {
                if (generation != session) throw CancellationException()
                if (expected != null && expected > 0 && target.isFile && target.length() == expected) {
                    return@withContext target
                }
                directory.mkdirs()
                File.createTempFile("transfer-", ".part", directory).also { active.add(call) }
            }
            try {
                call.execute().use { response ->
                    if (!response.isSuccessful) {
                        val message = if (response.code == 404) "文件在服务器上已不存在。" else "下载失败（${response.code}）。"
                        throw ApiException(response.code, "HTTP_${response.code}", message)
                    }
                    val context = currentCoroutineContext()
                    val input = response.body.byteStream()
                    temp.outputStream().buffered().use { output ->
                        val buffer = ByteArray(64 * 1024)
                        var total = 0L
                        while (true) {
                            context.ensureActive()
                            val count = input.read(buffer)
                            if (count < 0) break
                            total += count
                            if (expected != null && expected > 0 && total > expected) throw IOException("下载文件大小不符。")
                            output.write(buffer, 0, count)
                        }
                        if (expected != null && expected > 0 && total != expected) throw IOException("下载文件不完整。")
                    }
                    synchronized(this@AttachmentDownloads) {
                        context.ensureActive()
                        if (generation != session) throw CancellationException()
                        if (!temp.renameTo(target)) throw IOException("无法保存下载文件。")
                    }
                    target
                }
            } finally {
                temp.delete()
                synchronized(this@AttachmentDownloads) { active.remove(call) }
            }
        }
    }

    @Synchronized
    fun clear() {
        generation++
        active.forEach { it.cancel() }
        root.deleteRecursively()
    }

    private fun safeName(name: String): String {
        val cleaned = name.map { if (it in "/\\:*?\"<>|" || it.isISOControl()) '_' else it }
            .joinToString("").trim()
        if (cleaned.length > 120 || cleaned.toByteArray().size > 240) {
            val extension = cleaned.substringAfterLast('.', "").take(16)
            return cleaned.take(60) + if (extension.isEmpty()) "" else ".$extension"
        }
        return cleaned.takeUnless { it.isBlank() || it == "." || it == ".." } ?: "file"
    }
}
