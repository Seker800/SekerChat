package com.sekerchat.android.core.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RealtimeParserTest {

    private fun envelope(
        type: String,
        payload: String,
        version: Int = 1,
        eventId: String = "evt-1",
        groupId: String = "group-1",
    ): String = """
        {
          "eventVersion": $version,
          "eventId": "$eventId",
          "type": "$type",
          "groupId": "$groupId",
          "occurredAt": "2026-11-27T03:00:00.000Z",
          "payload": $payload
        }
    """.trimIndent()

    @Test
    fun `parses a message created event`() {
        val event = RealtimeParser.parse(
            envelope(
                "message.created.v1",
                """{"id":"m1","groupId":"group-1","senderId":"u1","type":"text","mentionedUserIds":["u2"]}""",
            ),
        )

        assertTrue(event is MessageEvent)
        event as MessageEvent
        assertEquals("m1", event.messageId)
        assertEquals("u1", event.senderId)
        assertEquals(listOf("u2"), event.mentionedUserIds)
    }

    @Test
    fun `keeps unknown but well formed events so callers can resync`() {
        val event = RealtimeParser.parse(envelope("message.pinned.v9", "{}"))

        assertTrue(event is UnknownRealtimeEvent)
        assertEquals("message.pinned.v9", event?.type)
    }

    @Test
    fun `rejects a different envelope version`() {
        val event = RealtimeParser.parse(
            envelope(
                "message.created.v1",
                """{"id":"m1","groupId":"g","senderId":"u1","type":"text","mentionedUserIds":[]}""",
                version = 2,
            ),
        )

        assertNull(event)
    }

    @Test
    fun `rejects a payload that violates the contract`() {
        // message.created requires a non-blank senderId.
        val event = RealtimeParser.parse(
            envelope(
                "message.created.v1",
                """{"id":"m1","groupId":"g","senderId":"","type":"text","mentionedUserIds":[]}""",
            ),
        )

        assertNull(event)
    }

    @Test
    fun `rejects malformed json`() {
        assertNull(RealtimeParser.parse("{not json"))
        assertNull(RealtimeParser.parse("[]"))
    }

    @Test
    fun `parses a read cursor event only with a positive sequence`() {
        val valid = RealtimeParser.parse(
            envelope(
                "message.read-cursor.changed.v1",
                """{"userId":"u1","lastReadEventSequence":"42"}""",
            ),
        )
        assertTrue(valid is ReadCursorEvent)

        val invalid = RealtimeParser.parse(
            envelope(
                "message.read-cursor.changed.v1",
                """{"userId":"u1","lastReadEventSequence":"0"}""",
            ),
        )
        assertNull(invalid)
    }
}
