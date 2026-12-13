package com.sekerchat.android.feature.messages

import com.sekerchat.android.core.data.MessagesRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow

/** Owned by one open conversation. Realtime and reconnect refreshes only write to Room. */
internal class MessageHistory {
    private val window = MutableStateFlow(MessagesRepository.PAGE_SIZE * 4)
    val limit = window.asStateFlow()
    private var cursor: String? = null
    private var paged = false
    val hasMore get() = cursor != null

    fun onRefresh(next: String?) {
        if (!paged) cursor = next
    }

    suspend fun loadOlder(fetch: suspend (String) -> String?) {
        val current = cursor ?: return
        // Commit only after a successful fetch. Failures leave the same page retryable.
        val next = fetch(current)
        paged = true
        cursor = next
        window.value += MessagesRepository.PAGE_SIZE
    }
}
