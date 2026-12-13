package com.sekerchat.android.core.model

import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.JsonNull

/** Realtime envelope version. Mirrors `packages/contracts/src/index.ts`. */
const val REALTIME_EVENT_VERSION = 1

sealed interface RealtimeEvent {
    val eventId: String
    val groupId: String
    val occurredAt: String
    val type: String
}

data class MessageEvent(
    override val eventId: String,
    override val groupId: String,
    override val occurredAt: String,
    override val type: String,
    val messageId: String,
    val senderId: String,
    val messageType: String,
    val mentionedUserIds: List<String>,
    val message: Message? = null,
) : RealtimeEvent

data class ReadCursorEvent(
    override val eventId: String,
    override val groupId: String,
    override val occurredAt: String,
    override val type: String,
    val userId: String,
    val lastReadEventSequence: String,
) : RealtimeEvent

data class GroupUpdatedEvent(
    override val eventId: String,
    override val groupId: String,
    override val occurredAt: String,
    override val type: String,
    val actorUserId: String?,
    val reason: String?,
) : RealtimeEvent

data class TaskEvent(
    override val eventId: String,
    override val groupId: String,
    override val occurredAt: String,
    override val type: String,
    val taskId: String,
) : RealtimeEvent

data class PresenceEvent(
    override val eventId: String,
    override val groupId: String,
    override val occurredAt: String,
    override val type: String,
    val userId: String,
    val online: Boolean,
    val isDnd: Boolean,
) : RealtimeEvent

data class SubscriptionEvent(
    override val eventId: String,
    override val groupId: String,
    override val occurredAt: String,
    override val type: String,
    val postId: String,
    val reason: String,
) : RealtimeEvent

data class ServerVisibilityEvent(
    override val eventId: String,
    override val groupId: String,
    override val occurredAt: String,
    override val type: String,
    val serverId: String,
    val hidden: Boolean,
) : RealtimeEvent

data class AlbumChangedEvent(
    override val eventId: String,
    override val groupId: String,
    override val occurredAt: String,
    override val type: String,
    val revision: String,
    val reason: String,
) : RealtimeEvent

/** Unknown-but-well-formed events are surfaced so callers can refresh without parsing them. */
data class UnknownRealtimeEvent(
    override val eventId: String,
    override val groupId: String,
    override val occurredAt: String,
    override val type: String,
) : RealtimeEvent

object RealtimeParser {
    private val subscriptionReasons = setOf("published", "updated", "withdrawn", "pinned", "deleted", "confirmed", "viewed")
    private val cursorPattern = Regex("[1-9][0-9]*")
    private val revisionPattern = Regex("[0-9]+")
    private val messageTypes = setOf("text", "image", "file", "system")

    /**
     * Returns null for anything that must not enter application state: wrong version,
     * missing envelope fields, or a payload that violates the shared contract.
     */
    fun parse(raw: String): RealtimeEvent? {
        val root = runCatching { SekerChatJson.parseToJsonElement(raw).jsonObject }.getOrNull() ?: return null
        if (root.int("eventVersion") != REALTIME_EVENT_VERSION) return null
        val eventId = root.string("eventId")?.takeIf { it.isNotBlank() } ?: return null
        val type = root.string("type")?.takeIf { it.isNotBlank() } ?: return null
        val groupId = root.string("groupId") ?: return null
        val occurredAt = root.string("occurredAt")?.takeIf { it.isNotBlank() } ?: return null
        val payload = root["payload"] as? JsonObject ?: return null

        if (runCatching { java.time.Instant.parse(occurredAt) }.isFailure) return null

        return when (type) {
            "message.created.v1", "message.updated.v1" -> {
                val messageId = payload.string("id")?.takeIf { it.isNotBlank() } ?: return null
                val senderId = payload.string("senderId")?.takeIf { it.isNotBlank() } ?: return null
                val messageType = payload.string("type") ?: return null
                if (messageType !in messageTypes) return null
                val mentioned = payload.stringList("mentionedUserIds") ?: return null
                if (groupId.isBlank() || payload.string("groupId") != groupId) return null
                // Older senders publish only an invalidation. Keep the HTTP fallback for them.
                val message = runCatching { SekerChatJson.decodeFromJsonElement<Message>(payload) }
                    .getOrNull()?.takeIf {
                        it.groupId == groupId && it.createdAt.isNotBlank() &&
                            it.eventSequence?.toLongOrNull()?.let { sequence -> sequence > 0 } == true &&
                            it.sender?.id == senderId &&
                            (it.type !in setOf("image", "file") || it.attachment != null || it.revokedAt != null)
                    }
                MessageEvent(eventId, groupId, occurredAt, type, messageId, senderId, messageType, mentioned, message)
            }

            "message.read-cursor.changed.v1" -> {
                val userId = payload.string("userId")?.takeIf { it.isNotBlank() } ?: return null
                val cursor = payload.string("lastReadEventSequence")?.takeIf { cursorPattern.matches(it) }
                    ?: return null
                ReadCursorEvent(eventId, groupId, occurredAt, type, userId, cursor)
            }

            "group.updated.v1" -> {
                if (groupId.isBlank() || payload.string("groupId") != groupId) return null
                if ("reason" in payload && payload.string("reason") == null) return null
                val actor = payload["actorUserId"]
                if (actor != null && actor != JsonNull && payload.string("actorUserId") == null) return null
                GroupUpdatedEvent(eventId, groupId, occurredAt, type, payload.string("actorUserId"), payload.string("reason"))
            }

            "task.created.v1", "task.updated.v1", "task.deleted.v1" -> {
                val id = payload.string("id")?.takeIf { it.isNotBlank() } ?: return null
                TaskEvent(eventId, groupId, occurredAt, type, id)
            }

            "presence.changed.v1" -> {
                val userId = payload.string("userId")?.takeIf { it.isNotBlank() } ?: return null
                val online = payload.boolean("online") ?: return null
                val isDnd = payload.boolean("isDnd") ?: return null
                PresenceEvent(eventId, groupId, occurredAt, type, userId, online, isDnd)
            }

            "subscription.changed.v1" -> {
                val postId = payload.string("postId")?.takeIf { it.isNotBlank() } ?: return null
                val reason = payload.string("reason") ?: return null
                if (reason !in subscriptionReasons) return null
                SubscriptionEvent(eventId, groupId, occurredAt, type, postId, reason)
            }

            "server.visibility.changed.v1" -> {
                val serverId = payload.string("serverId")?.takeIf { it.isNotBlank() } ?: return null
                val hidden = payload.boolean("hidden") ?: return null
                ServerVisibilityEvent(eventId, groupId, occurredAt, type, serverId, hidden)
            }

            "album.changed.v1" -> {
                val revision = payload.string("revision")?.takeIf(revisionPattern::matches) ?: return null
                val reason = payload.string("reason") ?: return null
                if (reason != "content" && reason != "thumbnail") return null
                AlbumChangedEvent(eventId, groupId, occurredAt, type, revision, reason)
            }

            else -> UnknownRealtimeEvent(eventId, groupId, occurredAt, type)
        }
    }
}

private fun JsonObject.string(key: String): String? =
    (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

private fun JsonObject.int(key: String): Int? =
    (this[key] as? JsonPrimitive)?.takeUnless { it.isString }?.content?.toIntOrNull()

private fun JsonObject.boolean(key: String): Boolean? =
    (this[key] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull

private fun JsonObject.stringList(key: String): List<String>? {
    val array = this[key] as? kotlinx.serialization.json.JsonArray ?: return null
    return array.map { value ->
        (value as? JsonPrimitive)?.takeIf { it.isString && it.content.isNotBlank() }?.content ?: return null
    }
}
