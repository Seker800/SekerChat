package com.sekerchat.android.core.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Share only an overlapping successful load. No TTL, detached job or cached permissions. */
internal class GroupSync {
    private val mutex = Mutex()
    private val writes = Mutex()
    @Volatile private var revision = 0L
    @Volatile private var account = 0L

    suspend fun reset() { writes.withLock { account++ } }

    suspend fun <T> run(force: Boolean, load: suspend () -> T, publish: suspend (T) -> Unit) {
        val session = account
        val observed = revision
        mutex.withLock {
            if (session != account) throw CancellationException()
            if (!force && revision != observed) return
            val data = load()
            writes.withLock {
                if (session != account) throw CancellationException()
                publish(data)
                revision++
            }
        }
    }
}

inline fun <T> operationResult(block: () -> T): Result<T> = try {
    Result.success(block())
} catch (cancelled: CancellationException) {
    throw cancelled
} catch (error: Exception) {
    Result.failure(error)
}
