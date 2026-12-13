package com.sekerchat.android.core.data

import com.sekerchat.android.core.model.MessageList
import com.sekerchat.android.core.model.MessageEvent
import com.sekerchat.android.core.model.RealtimeParser
import kotlinx.coroutines.flow.asFlow
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class MessageSyncTest {
    private fun event(n: Int, group: String = "a") = RealtimeParser.parse(
        """{"eventVersion":1,"eventId":"$n","type":"message.created.v1","groupId":"a","occurredAt":"2026-12-01T00:00:00Z",
        "payload":{"id":"$n","groupId":"$group","eventSequence":"$n","createdAt":"2026-12-01T00:00:00Z",
        "type":"text","text":"hello","senderId":"u","sender":{"id":"u"},"mentionedUserIds":[]}}""",
    ) as? MessageEvent

    @Test fun completeEventsDoNotReloadPagesAndLegacyBatchesReloadOnce() = runBlocking {
        assertNull(event(1, "other"))
        var requests = 0
        val ids = mutableListOf<String>()
        (1..1000).map { event(it)!! }.asFlow().consumeBatches({ batch ->
            syncMessages(batch, { items -> ids.addAll(items.map { it.id }) }, { requests++ })
        }, { fail() })
        assertEquals((1..1000).map { it.toString() }, ids)
        assertEquals(0, requests)
        val legacy = event(1)!!.copy(message = null)
        syncMessages(listOf(legacy, legacy), { fail() }, { requests++ })
        assertEquals(1, requests)
    }

    @Test fun reconnectRetriesTheWholeGapAndOnlyThenCommitsCoverage() = runBlocking {
        val calls = mutableListOf<String?>()
        var covered: Long? = 100
        var offline = true
        suspend fun sync() = syncMessagePages(covered, { cursor ->
            calls.add(cursor)
            if (offline && cursor == "160") error("offline")
            val next = when (cursor) {
                null -> "280"
                "280" -> "160"
                else -> "40"
            }
            MessageList("a", listOf(event(300)!!.message!!), next)
        }, { covered = it })
        assertTrue(runCatching { sync() }.isFailure)
        assertEquals(100L, covered)
        calls.clear()
        offline = false
        assertEquals("280", sync())
        assertEquals(listOf(null, "280", "160"), calls)
        assertEquals(300L, covered)
        calls.clear()
        covered = null
        sync()
        assertEquals(1, calls.size)
        assertTrue(runCatching {
            syncMessagePages(1, { MessageList("a", nextCursor = "200") }, { fail() })
        }.isFailure)
    }
}
