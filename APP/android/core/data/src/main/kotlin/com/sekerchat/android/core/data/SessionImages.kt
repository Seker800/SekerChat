package com.sekerchat.android.core.data

import kotlinx.coroutines.*
import okhttp3.Call
import okhttp3.HttpUrl
import okhttp3.Request
import java.io.IOException

/** One owner per login. A cancelled row must not cancel the same avatar in another row. */
class SessionImages(
    private val cache: ImageDiskCache,
    private val account: String,
    private val newCall: (Request) -> Call,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO.limitedParallelism(2))
    private val pending = mutableMapOf<HttpUrl, Deferred<ByteArray?>>()
    private val calls = mutableSetOf<Call>()

    suspend fun fetch(url: HttpUrl): ByteArray? {
        val request = synchronized(this) {
            if (!scope.isActive) return null
            pending[url] ?: scope.async(start = CoroutineStart.LAZY) { load(url) }.also { task ->
                pending[url] = task
                task.invokeOnCompletion { synchronized(this) { pending.remove(url, task) } }
            }
        }
        return request.await()
    }

    private fun load(url: HttpUrl): ByteArray? {
        val key = "$account\u0000$url"
        cache.read(key)?.let { return it }
        val call = newCall(Request.Builder().url(url).build())
        synchronized(this) {
            if (!scope.isActive) return null
            calls.add(call)
        }
        return try {
            call.execute().use { response ->
                if (!response.isSuccessful || response.body.contentLength() > MAX_IMAGE_BYTES) return null
                val bytes = response.body.byteStream().readBounded(MAX_IMAGE_BYTES) ?: return null
                synchronized(cache) {
                    if (!scope.isActive) return null
                    cache.write(key, bytes)
                }
                bytes
            }
        } catch (_: IOException) {
            null
        } finally {
            synchronized(this) { calls.remove(call) }
        }
    }

    fun close() {
        scope.cancel()
        synchronized(this) { calls.toList() }.forEach { it.cancel() }
    }
}
