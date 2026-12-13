package com.sekerchat.android.core.data

import com.sekerchat.android.core.model.Message
import com.sekerchat.android.core.model.MessageEvent

/** Read backwards to the last cached sequence. Sequences are global, never assume +1. */
internal suspend fun bridgeMessageGap(previous: Long?, fetch: suspend (String?) -> String?) {
    var cursor = fetch(null)
    if (previous == null) return
    while (cursor != null) {
        val oldest = cursor.toLongOrNull() ?: return
        if (oldest <= previous) return
        cursor = fetch(cursor)
        if ((cursor?.toLongOrNull() ?: return) >= oldest) return
    }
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
