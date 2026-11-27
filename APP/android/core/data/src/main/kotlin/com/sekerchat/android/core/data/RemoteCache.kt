package com.sekerchat.android.core.data

import com.sekerchat.android.core.database.RemoteSnapshotDao
import com.sekerchat.android.core.database.RemoteSnapshotEntity
import com.sekerchat.android.core.model.SekerChatJson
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
    suspend fun <T> load(
        key: String,
        serializer: KSerializer<T>,
        fetch: suspend () -> T,
    ): Cached<T> {
        val fresh = runCatching { fetch() }
        fresh.onSuccess { value ->
            runCatching {
                dao.put(
                    RemoteSnapshotEntity(
                        key = key,
                        body = SekerChatJson.encodeToString(serializer, value),
                        fetchedAt = System.currentTimeMillis(),
                    ),
                )
            }
            return Cached(value, stale = false)
        }

        val cached = dao.body(key)
        if (cached != null) {
            val decoded = runCatching { SekerChatJson.decodeFromString(serializer, cached) }
            decoded.onSuccess { return Cached(it, stale = true) }
        }
        throw fresh.exceptionOrNull() ?: IllegalStateException("加载失败")
    }

    /**
     * Raw-payload variant for endpoints whose screens still parse JSON by hand.
     *
     * Caching at the transport layer lets those screens get offline behaviour without first
     * migrating their DTOs; when they move to typed DTOs this call is swapped for [load].
     */
    suspend fun loadRaw(key: String, fetch: suspend () -> String): Cached<String> {
        val fresh = runCatching { fetch() }
        fresh.onSuccess { body ->
            runCatching {
                dao.put(RemoteSnapshotEntity(key = key, body = body, fetchedAt = System.currentTimeMillis()))
            }
            return Cached(body, stale = false)
        }
        dao.body(key)?.let { return Cached(it, stale = true) }
        throw fresh.exceptionOrNull() ?: IllegalStateException("加载失败")
    }

    /** Drops every snapshot; called on sign-out so cached server content does not outlive the session. */
    suspend fun clear() {
        dao.clear()
    }
}
