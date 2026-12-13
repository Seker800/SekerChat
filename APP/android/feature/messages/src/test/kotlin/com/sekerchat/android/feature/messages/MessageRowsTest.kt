package com.sekerchat.android.feature.messages

import com.sekerchat.android.core.data.TimelineItem
import com.sekerchat.android.core.model.Message
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId

class MessageRowsTest {
    private fun item(id: String, minutes: Long): TimelineItem {
        val time = LocalDate.of(2026, 1, 2).atStartOfDay(ZoneId.systemDefault()).plusMinutes(minutes)
        return TimelineItem.Confirmed(Message(id, groupId = "g", senderId = "u", createdAt = time.toInstant().toString()))
    }

    @Test fun separatesFiveMinuteGapsAndMidnightWithUniqueKeys() {
        val rows = buildRows(listOf(item("a", 10), item("b", 5), item("c", 1), item("d", -1)))
        assertEquals(listOf("m:a", "time:m:a", "m:b", "m:c", "time:m:c", "m:d", "time:m:d"), rows.map { it.key })
        assertEquals(listOf(false, false, false, true), rows.filterIsInstance<Row.Item>().map { it.showSender })
    }

    @Test fun prependingALiveMessageKeepsExistingKeys() {
        val history = listOf(item("a", 10), item("b", 5))
        assertEquals(buildRows(history), buildRows(listOf(item("new", 11)) + history).drop(1))
    }
}
