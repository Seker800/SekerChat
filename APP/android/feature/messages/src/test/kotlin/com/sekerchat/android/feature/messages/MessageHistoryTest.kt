package com.sekerchat.android.feature.messages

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
        assertTrue(history.limit.value >= 250)
        assertFalse(history.hasMore)
    }

    @Test fun failedPageCanBeRetriedWithoutAdvancing() = runBlocking {
        val history = MessageHistory()
        history.onRefresh("81")
        val before = history.limit.value
        try {
            history.loadOlder { throw java.io.IOException() }
            fail()
        } catch (_: java.io.IOException) {
            assertEquals(before, history.limit.value)
        }
        history.loadOlder { assertEquals("81", it); "31" }
        assertTrue(history.hasMore)
        assertFalse(MessageHistory().hasMore)
    }
}
