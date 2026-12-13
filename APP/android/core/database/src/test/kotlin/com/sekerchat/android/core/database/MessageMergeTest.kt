package com.sekerchat.android.core.database

import org.junit.Assert.*
import org.junit.Test

class MessageMergeTest {
    private val row = MessageEntity(
        id = "m", groupId = "g", senderId = "s", senderName = null, senderAvatarUrl = null,
        type = "text", text = "new", editedAt = "2026-01-02", revokedAt = null,
        mentionedUserIds = "", attachmentJson = null, replyToJson = null,
        readReceiptJson = "receipt", createdAt = "2026-01-01", eventSequence = "1",
    )

    @Test fun replayDoesNotRewriteOrUndoNewerData() {
        val echo = row.copy(readReceiptJson = null)
        val stale = echo.copy(text = "stale", editedAt = null)
        val removed = row.copy(revokedAt = "2026-01-03", text = "")
        assertTrue(changedMessages(mapOf("m" to row), listOf(echo, stale)).isEmpty())
        assertEquals(listOf(removed), changedMessages(emptyMap(), listOf(row, removed, echo)))
        assertTrue(changedMessages(mapOf("m" to row), listOf(row.copy(groupId = "other"))).isEmpty())
    }
}
