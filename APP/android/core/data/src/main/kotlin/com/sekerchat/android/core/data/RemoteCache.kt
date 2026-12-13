package com.sekerchat.android.core.data

import com.sekerchat.android.core.database.RemoteSnapshotDao
import com.sekerchat.android.core.database.RemoteSnapshotEntity
import com.sekerchat.android.core.model.SekerChatJson
import com.sekerchat.android.core.network.ApiException
import com.sekerchat.android.core.network.NetworkException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.KSerializer

/**
 * Cached result plus how fresh it is.
 *
 * [stale] means the network call failed and this is the last good snapshot, so the screen can show
 * an "offline" hint instead of an empty error state.
 */
data class Cached<T>(val value: T, val stale: Boolean)

/**
 * The single seam that gives read-only screens offline behaviour.
 *
 * Pages call `load(key, serializer) { apiCall { … } }`; there is no per-screen cache code, no
 * per-screen DAO, and the table is shared by every endpoint.
 */
class RemoteCache(
    private val dao: RemoteSnapshotDao,
) {
    private val lock = Mutex()
    private var generation = 0L

    suspend fun <T> load(key: String, serializer: KSerializer<T>, fetch: suspend () -> T): Cached<T> =
        snapshot(key, fetch, { SekerChatJson.encodeToString(serializer, it) },
            { SekerChatJson.decodeFromString(serializer, it) })

    suspend fun loadRaw(key: String, fetch: suspend () -> String): Cached<String> =
        snapshot(key, fetch, { it }, { it })

    // Network work stays concurrent. Only commit/read and session invalidation are serialized.
    private suspend fun <T> snapshot(
        key: String,
        fetch: suspend () -> T,
        encode: (T) -> String,
        decode: (String) -> T,
    ): Cached<T> {
        val start = lock.withLock { generation }
        val result = runCatching { fetch() }
        return lock.withLock {
            if (generation != start) throw CancellationException("Session changed")
            val value = result.getOrElse { error ->
                if (error is ApiException && error.status in setOf(401, 403, 404, 410)) {
                    dao.remove(key)
                }
                if (!error.permitsOfflineRead()) {
                    throw error
                }
                val body = dao.body(key) ?: throw error
                return@withLock Cached(decode(body), stale = true)
            }
            try {
                dao.put(RemoteSnapshotEntity(key, encode(value), System.currentTimeMillis()))
            } catch (error: android.database.sqlite.SQLiteException) {
                // A full disk must not turn a successful network read into a failure.
                android.util.Log.w("RemoteCache", "Snapshot write failed")
            }
            Cached(value, stale = false)
        }
    }

    suspend fun clear() = lock.withLock {
        generation++
        dao.clear()
    }
}

internal fun Throwable.permitsOfflineRead(): Boolean =
    this is NetworkException || (this is ApiException && status in 500..599)
