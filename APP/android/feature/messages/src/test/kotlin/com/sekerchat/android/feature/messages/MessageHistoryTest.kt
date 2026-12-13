package com.sekerchat.android.feature.messages

import com.sekerchat.android.core.data.TimelineAnchor
import com.sekerchat.android.core.data.TimelineItem
import com.sekerchat.android.core.data.TimelineWindow
import com.sekerchat.android.core.model.Message
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class MessageHistoryTest {
    @Test fun refreshDoesNotRewindHistoryOrReopenTheLastPage() = runBlocking {
        val history = MessageHistory()
        history.onRefresh("201")
        val seen = mutableListOf<String>()
        for (next in listOf("151", "101", "51", null)) {
            history.loadOlder { seen.add(it); next }
            history.onRefresh("210")
        }
        history.loadOlder { error("already exhausted") }
        assertEquals(listOf("201", "151", "101", "51"), seen)
        assertNull(history.anchor.value)
        assertFalse(history.hasMore)
    }

    @Test fun failedPageCanBeRetriedWithoutAdvancing() = runBlocking {
        val history = MessageHistory()
        history.onRefresh("81")
        val before = history.anchor.value
        try {
            history.loadOlder { throw java.io.IOException() }
            fail()
        } catch (_: java.io.IOException) {
            assertEquals(before, history.anchor.value)
        }
        history.loadOlder { assertEquals("81", it); "31" }
        assertTrue(history.hasMore)
        assertFalse(MessageHistory().hasMore)
    }

    @Test fun cachedWindowsOverlapAndReturnToLiveWithoutNetwork() = runBlocking {
        val history = MessageHistory()
        val messages = (600 downTo 1).map { number ->
            TimelineItem.Confirmed(Message(number.toString(), groupId = "a", senderId = "u", createdAt = "same"))
        }
        repeat(9) { page ->
            val start = page * 50
            history.onWindow(TimelineWindow(messages.subList(start, start + 200), start < 400))
            history.loadOlder { error("cached or exhausted") }
            assertEquals((600 - minOf(start + 50, 400)).toString(), history.anchor.value?.id)
        }
        assertFalse(history.hasMore)
        repeat(8) {
            history.loadNewer { key ->
                val newer = key.id.toInt() + 50
                if (newer == 600) null else TimelineAnchor("same", newer.toString())
            }
        }
        assertNull(history.anchor.value)
    }
}
