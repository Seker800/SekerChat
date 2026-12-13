package com.sekerchat.android.core.data

import java.io.InputStream
import java.io.File
import java.security.MessageDigest

/**
 * Small on-disk cache for downloaded images.
 *
 * Without it, scrolling a conversation back and forth re-downloads every thumbnail, and a cold
 * start does it all again. Entries expire and the directory is pruned to a fixed budget.
 */
class ImageDiskCache(
    cacheDir: File,
    // A few hundred megabytes is cheap next to re-downloading the same media over mobile data.
    private val maxBytes: Long = 256L * 1024 * 1024,
    private val maxAgeMillis: Long = 30L * 24 * 60 * 60 * 1000,
) {
    private val directory = File(cacheDir, "image-cache").apply { mkdirs() }

    private var totalBytes: Long? = null

    @Synchronized
    fun read(url: String): ByteArray? {
        val file = fileFor(url)
        if (!file.isFile) return null
        val now = System.currentTimeMillis()
        if (now - file.lastModified() > maxAgeMillis || file.length() > MAX_IMAGE_BYTES) {
            if (file.delete()) totalBytes = null
            return null
        }
        return runCatching {
            file.setLastModified(now)
            file.readBytes()
        }.getOrNull()
    }

    @Synchronized
    fun write(url: String, bytes: ByteArray) {
        if (bytes.size > minOf(maxBytes, MAX_IMAGE_BYTES)) return
        val target = fileFor(url)
        val temp = File(directory, "${target.name}.tmp")
        runCatching {
            val previous = target.length()
            directory.mkdirs()
            temp.writeBytes(bytes)
            if (temp.renameTo(target)) {
                totalBytes = totalBytes?.let { it - previous + bytes.size }
                if ((totalBytes ?: Long.MAX_VALUE) > maxBytes) prune()
            }
        }
        temp.delete()
    }

    @Synchronized
    fun clear() {
        directory.listFiles()?.forEach { it.delete() }
        totalBytes = null
    }

    @Synchronized
    fun prune() {
        val files = directory.listFiles()?.filter { it.isFile } ?: return
        val cutoff = System.currentTimeMillis() - maxAgeMillis
        val retained = files.filterNot {
            (it.name.endsWith(".tmp") || it.lastModified() < cutoff) && it.delete()
        }
        var total = retained.sumOf { it.length() }
        if (total > maxBytes) {
            // Reclaim headroom so every new avatar does not trigger a directory scan.
            val target = maxBytes - maxBytes / 10
            for (file in retained.sortedBy { it.lastModified() }) {
                if (total <= target) break
                val size = file.length()
                if (file.delete()) total -= size
            }
        }
        totalBytes = total
    }

    private fun fileFor(url: String): File {
        val digest = MessageDigest.getInstance("SHA-256").digest(url.toByteArray())
        val name = digest.joinToString("") { "%02x".format(it) }.take(40)
        return File(directory, name)
    }
}

// Encoded preview budget. Original files remain available through streaming downloads.
internal const val MAX_IMAGE_BYTES = 32L * 1024 * 1024

internal fun InputStream.readBounded(limit: Long): ByteArray? {
    require(limit in 0 until Int.MAX_VALUE.toLong())
    val bytes = okio.Buffer()
    val chunk = ByteArray(DEFAULT_BUFFER_SIZE)
    while (bytes.size <= limit) {
        val count = read(chunk, 0, minOf(chunk.size.toLong(), limit + 1 - bytes.size).toInt())
        if (count < 0) return bytes.readByteArray()
        if (count == 0) return null
        bytes.write(chunk, 0, count)
    }
    return null
}
