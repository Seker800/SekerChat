package com.sekerchat.android.core.data

import com.sekerchat.android.core.model.MessageEvent
import com.sekerchat.android.core.model.RealtimeEvent
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.produceIn

/**
 * Drain only the backlog already waiting behind a slow HTTP refresh. Never delay the first
 * event, reorder channels or merge across a membership/mute change.
 */
internal suspend fun Flow<RealtimeEvent>.consumeBatches(
    messages: suspend (List<MessageEvent>) -> Unit,
    other: suspend (RealtimeEvent) -> Unit,
) = coroutineScope {
    val queue = produceIn(this)
    val iterator = queue.iterator()
    var pending: RealtimeEvent? = null
    while (pending != null || iterator.hasNext()) {
        val first = pending ?: iterator.next()
        pending = null
        if (first !is MessageEvent) {
            other(first)
            continue
        }

        val batch = mutableListOf(first)
        while (batch.size < MessagesRepository.PAGE_SIZE) {
            val next = queue.tryReceive().getOrNull() ?: break
            if (next !is MessageEvent || next.groupId != first.groupId) {
                pending = next
                break
            }
            batch.add(next)
        }
        messages(batch)
    }
}
