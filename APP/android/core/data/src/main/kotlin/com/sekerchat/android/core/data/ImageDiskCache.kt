package com.sekerchat.android.core.data

import android.content.Context
import java.io.File
import java.security.MessageDigest

/**
 * Small on-disk cache for downloaded images.
 *
 * Without it, scrolling a conversation back and forth re-downloads every thumbnail, and a cold
 * start does it all again. Entries expire and the directory is pruned to a fixed budget.
 */
class ImageDiskCache(
    context: Context,
    // A few hundred megabytes is cheap next to re-downloading the same media over mobile data.
    private val maxBytes: Long = 256L * 1024 * 1024,
    private val maxAgeMillis: Long = 30L * 24 * 60 * 60 * 1000,
) {
    private val directory = File(context.cacheDir, "image-cache").apply { mkdirs() }

    fun read(url: String): ByteArray? {
        val file = fileFor(url)
        if (!file.isFile) return null
        if (System.currentTimeMillis() - file.lastModified() > maxAgeMillis) {
            file.delete()
            return null
        }
        return runCatching {
            file.setLastModified(System.currentTimeMillis())
            file.readBytes()
        }.getOrNull()
    }

    fun write(url: String, bytes: ByteArray) {
        runCatching {
            val target = fileFor(url)
            val temp = File(target.parentFile, "${target.name}.tmp")
            temp.writeBytes(bytes)
            if (!temp.renameTo(target)) {
                temp.copyTo(target, overwrite = true)
                temp.delete()
            }
        }
    }

    /** Drops everything; called on sign-out so cached media does not outlive the session. */
    fun clear() {
        runCatching { directory.listFiles()?.forEach { it.delete() } }
    }

    /** Deletes least-recently-used entries until the directory fits the budget. */
    fun prune() {
        runCatching {
            val files = directory.listFiles()?.filter { it.isFile } ?: return
            var total = files.sumOf { it.length() }
            if (total <= maxBytes) return
            files.sortedBy { it.lastModified() }.forEach { file ->
                if (total <= maxBytes) return@forEach
                total -= file.length()
                file.delete()
            }
        }
    }

    private fun fileFor(url: String): File {
        val digest = MessageDigest.getInstance("SHA-256").digest(url.toByteArray())
        val name = digest.joinToString("") { "%02x".format(it) }.take(40)
        return File(directory, name)
    }
}
