package com.sekerchat.android.core.data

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

    @Test fun reconnectFollowsDecreasingGlobalSequencesUntilOverlap() = runBlocking {
        val calls = mutableListOf<String?>()
        val next = listOf("280", "160", "40")
        bridgeMessageGap(100) { calls.add(it); next[calls.lastIndex] }
        assertEquals(listOf(null, "280", "160"), calls)
        calls.clear()
        bridgeMessageGap(null) { calls.add(it); "200" }
        assertEquals(1, calls.size)
        calls.clear()
        bridgeMessageGap(1) { calls.add(it); "200" }
        assertEquals(2, calls.size)
    }
}
