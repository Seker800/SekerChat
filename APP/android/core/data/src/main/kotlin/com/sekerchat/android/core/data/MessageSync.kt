package com.sekerchat.android.core.data

import com.sekerchat.android.core.model.Message
import com.sekerchat.android.core.model.MessageEvent
import com.sekerchat.android.core.model.MessageList

/** Commit only after all intermediate pages succeeded. An interrupted sync remains retryable. */
internal suspend fun syncMessagePages(
    previous: Long?,
    fetch: suspend (String?) -> MessageList,
    advance: suspend (Long) -> Unit,
): String? {
    val latest = fetch(null)
    var cursor = latest.nextCursor
    if (previous != null) {
        while (cursor != null) {
            val oldest = cursor.toLong()
            if (oldest <= previous) break
            cursor = fetch(cursor).nextCursor
            check(cursor == null || cursor.toLong() < oldest) { "Non-decreasing message cursor" }
        }
    }
    val newest = latest.items.lastOrNull()?.eventSequence?.toLongOrNull()
    if (newest != null && newest > (previous ?: 0L)) advance(newest)
    return latest.nextCursor
}

internal suspend fun syncMessages(
    events: List<MessageEvent>,
    apply: suspend (List<Message>) -> Unit,
    refresh: suspend () -> Unit,
) {
    val messages = events.mapNotNull { it.message }
    if (messages.isNotEmpty()) apply(messages)
    if (messages.size != events.size) refresh()
}
