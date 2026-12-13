package com.sekerchat.android.core.data

/** Same total ordering as the Room query. Never use an offset that shifts on live inserts. */
data class TimelineAnchor(val createdAt: String, val id: String)

data class TimelineWindow(val items: List<TimelineItem>, val hasOlderCached: Boolean) {
    fun olderAnchor(): TimelineAnchor? {
        val confirmed = items.asSequence().filterIsInstance<TimelineItem.Confirmed>()
        if (confirmed.count() < MessagesRepository.WINDOW_SIZE) return null
        val next = confirmed.elementAt(MessagesRepository.PAGE_SIZE).message
        return TimelineAnchor(next.createdAt, next.id)
    }
}
