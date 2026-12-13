package com.sekerchat.android.feature.messages

import com.sekerchat.android.core.data.TimelineItem
import com.sekerchat.android.core.ui.parseIso
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter

internal sealed interface Row {
    val key: String
    data class Item(val entry: TimelineItem, val showSender: Boolean) : Row {
        override val key get() = entry.key
    }
    data class Time(override val key: String, val label: String) : Row
}

private val clockFormatter = DateTimeFormatter.ofPattern("HH:mm")
private val dateFormatter = DateTimeFormatter.ofPattern("M月d日 HH:mm")
private const val TIME_GAP_MILLIS = 5 * 60 * 1000L

private val TimelineItem.timestamp: String
    get() = when (this) {
        is TimelineItem.Confirmed -> message.createdAt
        is TimelineItem.Pending -> pending.createdAt
    }

/** Newest first. Reuse the older neighbour's parsed timestamp on the next iteration. */
internal fun buildRows(items: List<TimelineItem>): List<Row> {
    val zone = ZoneId.systemDefault()
    val today = LocalDate.now(zone)
    val rows = ArrayList<Row>(items.size)
    var current = items.firstOrNull()?.let { parseIso(it.timestamp)?.atZone(zone) }
    items.forEachIndexed { index, item ->
        val older = items.getOrNull(index + 1)
        val previous = older?.let { parseIso(it.timestamp)?.atZone(zone) }
        val time = current
        val showTime = older == null || time?.toLocalDate() != previous?.toLocalDate() ||
            (time != null && previous != null &&
                time.toInstant().toEpochMilli() - previous.toInstant().toEpochMilli() >= TIME_GAP_MILLIS)
        val sender = (item as? TimelineItem.Confirmed)?.message?.senderId
        val showSender = when (older) {
            is TimelineItem.Confirmed -> sender != older.message.senderId
            is TimelineItem.Pending -> true
            null -> sender != null
        }
        rows += Row.Item(item, showSender)
        if (showTime) {
            val label = time?.let { formatChatTimeLabel(it, today) } ?: item.timestamp
            rows += Row.Time("time:${item.key}", label)
        }
        current = previous
    }
    return rows
}

private fun formatChatTimeLabel(time: ZonedDateTime, today: LocalDate): String =
    when (time.toLocalDate()) {
        today -> clockFormatter.format(time)
        today.minusDays(1) -> "昨天 ${clockFormatter.format(time)}"
        else -> dateFormatter.format(time)
    }
