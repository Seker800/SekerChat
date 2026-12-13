package com.sekerchat.android.core.data

import com.sekerchat.android.core.model.GroupUpdatedEvent
import com.sekerchat.android.core.model.Message
import com.sekerchat.android.core.model.MessageEvent
import com.sekerchat.android.core.model.PresenceEvent
import com.sekerchat.android.core.model.ReadCursorEvent
import com.sekerchat.android.core.model.RealtimeEvent
import com.sekerchat.android.core.model.UnknownRealtimeEvent
import com.sekerchat.android.core.realtime.RealtimeClient
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** A message worth telling the user about. The notification layer decides how loud to be. */
data class IncomingNotice(
    val groupId: String,
    val groupName: String,
    val messageId: String,
    val senderId: String,
    val senderName: String?,
    val type: String,
    val mentioned: Boolean,
    val preview: String,
)

/** Tracks which conversation is on screen so its own messages never raise a notification. */
class ActiveGroupTracker {
    private val _groupId = MutableStateFlow<String?>(null)
    val groupId: StateFlow<String?> = _groupId.asStateFlow()

    private var owner: Any? = null

    @Synchronized
    fun set(groupId: String?) {
        owner = null
        _groupId.value = groupId
    }

    /** An outgoing screen can pause after its replacement has already resumed. */
    @Synchronized
    fun enter(groupId: String): () -> Unit {
        val token = Any()
        owner = token
        _groupId.value = groupId
        return { synchronized(this) { if (owner === token) set(null) } }
    }
}

/**
 * Translates realtime events into cache refreshes.
 *
 * Realtime stays an optimisation: every branch here is safe to skip, because a later sync or a
 * reconnect pulls the same facts over HTTP.
 */
class RealtimeCoordinator(
    private val realtime: RealtimeClient,
    private val messages: MessagesRepository,
    private val groups: GroupsRepository,
    private val activeGroup: ActiveGroupTracker,
    private val currentUserId: () -> String?,
    private val isAppForeground: () -> Boolean,
    private val scope: CoroutineScope,
) {
    private val _notices = MutableSharedFlow<IncomingNotice>(extraBufferCapacity = 32)
    val notices: SharedFlow<IncomingNotice> = _notices.asSharedFlow()

    private var job: Job? = null
    private var catchUpJob: Job? = null

    fun start() {
        if (job?.isActive != true) {
            job = scope.launch {
                realtime.events.consumeBatches(::handleMessages, ::handle)
            }
        }
        if (catchUpJob?.isActive != true) {
            catchUpJob = scope.launch { catchUpAfterReconnect() }
        }
        realtime.start()
    }

    /**
     * 断线期间的消息服务端不会重放，所以连接一恢复就用 HTTP 回源一次。
     *
     * 否则用户只能靠下拉刷新或重新进频道才看得到断线期间的消息——看起来就像"刷新没反应"。
     */
    private suspend fun catchUpAfterReconnect() {
        var wasConnected = false
        realtime.state.collect { state ->
            val connected = state == com.sekerchat.android.core.realtime.RealtimeState.Connected
            if (connected && !wasConnected) {
                activeGroup.groupId.value?.let { groupId ->
                    bestEffort { messages.refreshLatest(groupId) }
                }
                bestEffort { groups.syncAll(force = false) }
            }
            wasConnected = connected
        }
    }

    fun stop() {
        job?.cancel()
        job = null
        catchUpJob?.cancel()
        catchUpJob = null
        realtime.stop()
    }

    private suspend fun handleMessages(events: List<MessageEvent>) {
        val groupId = events.first().groupId
        // A transient failure loading the badge must not discard message contents.
        bestEffort {
            syncMessages(events, messages::applyIncoming) { messages.refreshLatest(groupId) }
        }
        val group = bestEffort { groups.refreshGroup(groupId) } ?: return
        if (group.notificationsMuted || (activeGroup.groupId.value == groupId && isAppForeground())) return
        val incoming = events.distinctBy { it.eventId }
            .filter { it.type == "message.created.v1" && it.senderId != currentUserId() }
        if (incoming.isEmpty()) return
        // Read after merging, so a later revocation wins over the original payload.
        val previews = bestEffort { messages.cachedMessages(groupId, incoming.map { it.messageId }) }
        for (event in incoming) {
            if (activeGroup.groupId.value == groupId && isAppForeground()) break
            notifyIncoming(event, group.name, previews?.get(event.messageId))
        }
    }

    private suspend fun notifyIncoming(event: MessageEvent, groupName: String, cached: Message?) {
        if (cached?.revokedAt != null) return
        val preview = cached?.text?.takeIf { it.isNotBlank() }
            ?: previewFor(event.messageType)
        val mentioned = currentUserId()?.let { it in event.mentionedUserIds } == true

        _notices.emit(
            IncomingNotice(
                groupId = event.groupId,
                groupName = groupName,
                messageId = event.messageId,
                senderId = event.senderId,
                senderName = cached?.sender?.displayName ?: cached?.sender?.email,
                type = event.messageType,
                mentioned = mentioned,
                preview = preview,
            ),
        )
    }

    private suspend fun <T> bestEffort(action: suspend () -> T): T? = try {
        action()
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: Exception) {
        null
    }

    private suspend fun handle(event: RealtimeEvent) {
        when (event) {
            is GroupUpdatedEvent -> {
                bestEffort { groups.refreshGroup(event.groupId) }
            }

            is ReadCursorEvent -> Unit

            is PresenceEvent -> Unit

            is UnknownRealtimeEvent -> {
                // A newer server event this client does not understand: refresh the safe surface.
                bestEffort { groups.syncAll() }
            }

            else -> Unit
        }
    }

    private fun previewFor(type: String): String = when (type) {
        "image" -> "[图片]"
        "file" -> "[文件]"
        "system" -> ""
        else -> ""
    }
}
