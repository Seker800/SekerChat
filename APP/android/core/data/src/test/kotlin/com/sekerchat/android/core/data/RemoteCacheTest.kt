package com.sekerchat.android.core.data

import com.sekerchat.android.core.database.RemoteSnapshotDao
import com.sekerchat.android.core.database.RemoteSnapshotEntity
import com.sekerchat.android.core.network.ApiException
import com.sekerchat.android.core.network.NetworkException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.builtins.serializer
import org.junit.Assert.*
import org.junit.Test

class RemoteCacheTest {
    private val rows = mutableMapOf<String, RemoteSnapshotEntity>()
    private val cache = RemoteCache(object : RemoteSnapshotDao {
        override suspend fun body(key: String) = rows[key]?.body
        override suspend fun fetchedAt(key: String) = rows[key]?.fetchedAt
        override suspend fun put(snapshot: RemoteSnapshotEntity) { rows[snapshot.key] = snapshot }
        override suspend fun remove(key: String) { rows.remove(key) }
        override suspend fun clear() = rows.clear()
    })

    @Test fun offlineCanReadButRevocationEvicts() = runBlocking {
        for (status in listOf(401, 403, 404, 410)) {
            cache.load("a", String.serializer()) { "private" }
            val offline = cache.load("a", String.serializer()) { throw NetworkException("offline") }
            assertEquals(Cached("private", true), offline)
            val denied = ApiException(status, "denied", "denied")
            assertSame(denied, runCatching { cache.loadRaw("a") { throw denied } }.exceptionOrNull())
            assertTrue(rows.isEmpty())
        }
    }

    @Test fun logoutRejectsLateResponsesAndClearsDrafts() = runBlocking {
        val drafts = DraftStore()
        drafts.set("a", "private")
        drafts.clearAll()
        assertEquals("", drafts.get("a"))
        cache.loadRaw("a") { "first" }
        val late = runCatching { cache.loadRaw("a") { cache.clear(); "late" } }
        assertTrue(late.exceptionOrNull() is CancellationException)
        assertTrue(rows.isEmpty())
    }

    @Test fun cancellationNeverReturnsStaleData() = runBlocking {
        cache.loadRaw("a") { "first" }
        val cancelled = runCatching { cache.loadRaw("a") { throw CancellationException() } }
        assertTrue(cancelled.exceptionOrNull() is CancellationException)
    }
}
