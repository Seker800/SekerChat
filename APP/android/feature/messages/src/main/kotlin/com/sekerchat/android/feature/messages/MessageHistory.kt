package com.sekerchat.android.feature.messages

import com.sekerchat.android.core.data.TimelineAnchor
import com.sekerchat.android.core.data.TimelineWindow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow

/** HTTP history and the visible Room window progress independently. */
internal class MessageHistory {
    private val position = MutableStateFlow<TimelineAnchor?>(null)
    val anchor = position.asStateFlow()
    private var cursor: String? = null
    private var paged = false
    private var window = TimelineWindow(emptyList(), false)
    val hasMore get() = window.hasOlderCached || cursor != null

    fun onRefresh(next: String?) {
        if (!paged) cursor = next
    }

    fun onWindow(value: TimelineWindow) {
        window = value
    }

    fun latest() {
        position.value = null
    }

    suspend fun loadNewer(lookup: suspend (TimelineAnchor) -> TimelineAnchor?) {
        val start = position.value ?: return
        position.compareAndSet(start, lookup(start))
    }

    suspend fun loadOlder(fetch: suspend (String) -> String?) {
        val start = position.value
        val visible = window
        if (!visible.hasOlderCached) {
            val current = cursor ?: return
            val next = fetch(current)
            check(next == null || next.toLong() < current.toLong()) { "Invalid message cursor" }
            paged = true
            cursor = next
            // A full window moves only after Room confirms there are older rows.
            return
        }
        val next = visible.olderAnchor() ?: return
        position.compareAndSet(start, next)
    }
}
