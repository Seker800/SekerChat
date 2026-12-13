package com.sekerchat.android.core.data

import com.sekerchat.android.core.model.GroupUpdatedEvent
import com.sekerchat.android.core.model.MessageEvent
import kotlinx.coroutines.flow.asFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.*
import org.junit.Test

class RealtimeBatchTest {
    private fun message(id: Int, group: String = "a") =
        MessageEvent("$id", group, "", "message.created", "$id", "sender", "text", emptyList())

    @Test fun burstKeepsEveryEventInOrderAndBoundsRefreshes() = runBlocking {
        val input = (1..100).map { message(it) }
        val batches = mutableListOf<List<MessageEvent>>()
        input.asFlow().consumeBatches({ batches.add(it); yield() }, { fail() })
        assertEquals(input, batches.flatten())
        assertTrue(batches.all { it.size <= MessagesRepository.PAGE_SIZE })
        assertTrue(batches.size <= 4)
        println("100 events: " + batches.map { it.size })
    }

    @Test fun groupAndSettingsChangesAreBarriers() = runBlocking {
        val order = mutableListOf<String>()
        flowOf(
            message(1), message(2, "b"),
            GroupUpdatedEvent("3", "b", "", "group.updated", null, null),
            message(4, "b"),
        ).consumeBatches(
            { batch -> order.add(batch.joinToString { it.messageId }) },
            { order.add(it.eventId) },
        )
        assertEquals(listOf("1", "2", "3", "4"), order)
    }
}
