package com.sekerchat.android.core.data

import com.sekerchat.android.core.database.MessageDao
import com.sekerchat.android.core.database.MessageEntity
import com.sekerchat.android.core.database.PendingSendDao
import com.sekerchat.android.core.database.PendingSendEntity
import com.sekerchat.android.core.database.ReadCursorDao
import com.sekerchat.android.core.database.ReadCursorEntity
import com.sekerchat.android.core.model.Attachment
import com.sekerchat.android.core.model.CreateMessageRequest
import com.sekerchat.android.core.model.EditMessageRequest
import com.sekerchat.android.core.model.Message
import com.sekerchat.android.core.model.MessageList
import com.sekerchat.android.core.model.MessageAttachmentRef
import com.sekerchat.android.core.model.MessageReply
import com.sekerchat.android.core.model.MessageSender
import com.sekerchat.android.core.model.ReadCursorRequest
import com.sekerchat.android.core.model.SekerChatJson
import com.sekerchat.android.core.network.SekerChatClient
import com.sekerchat.android.core.network.apiCall
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.CancellationException
import java.time.Instant
import java.util.UUID

data class PendingMessage(
    val clientMessageId: String,
    val groupId: String,
    val type: String,
    val text: String,
    val fileId: String?,
    val attachmentName: String?,
    val createdAt: String,
    val failed: Boolean,
    val error: String?,
)

sealed interface TimelineItem {
    val key: String

    data class Confirmed(val message: Message) : TimelineItem {
        override val key: String get() = "m:${message.id}"
    }

    data class Pending(val pending: PendingMessage) : TimelineItem {
        override val key: String get() = "p:${pending.clientMessageId}"
    }
}

/**
 * The one place message state changes.
 *
 * Server rows and local unsent rows never share a primary key; a pending send is replaced by the
 * confirmed message only after the server echoes it back.
 */
class MessagesRepository(
    private val client: SekerChatClient,
    private val messageDao: MessageDao,
    private val pendingDao: PendingSendDao,
    private val readCursorDao: ReadCursorDao,
) {
    fun observeTimeline(groupId: String, anchor: TimelineAnchor?): Flow<TimelineWindow> {
        val query = if (anchor == null) {
            messageDao.observeLatest(groupId, WINDOW_SIZE + 1)
        } else {
            messageDao.observeAt(groupId, anchor.createdAt, anchor.id, WINDOW_SIZE + 1)
        }
        val confirmed = query.distinctUntilChanged().map { rows ->
            TimelineWindow(
                items = rows.take(WINDOW_SIZE).map { TimelineItem.Confirmed(it.toMessage()) },
                hasOlderCached = rows.size > WINDOW_SIZE,
            )
        }
        if (anchor != null) return confirmed
        return combine(confirmed, pendingDao.observeForGroup(groupId).distinctUntilChanged()) { window, pending ->
            val unsent = pending.sortedByDescending { it.createdAt }.map { TimelineItem.Pending(it.toPending()) }
            window.copy(items = unsent + window.items)
        }
    }

    suspend fun newerAnchor(groupId: String, anchor: TimelineAnchor): TimelineAnchor? {
        val keys = messageDao.newerKeys(groupId, anchor.createdAt, anchor.id, PAGE_SIZE + 1)
        if (keys.size <= PAGE_SIZE) return null
        val next = keys[PAGE_SIZE - 1]
        return TimelineAnchor(next.createdAt, next.id)
    }

    suspend fun refreshLatest(groupId: String): String? = syncMessagePages(
        previous = messageDao.coveredSequence(groupId),
        fetch = { cursor -> fetchPage(groupId, cursor) },
        advance = { sequence -> messageDao.advanceCoverage(groupId, sequence) },
    )

    suspend fun loadOlder(groupId: String, cursor: String): String? = fetchPage(groupId, cursor).nextCursor

    private suspend fun fetchPage(groupId: String, cursor: String?): MessageList {
        val page = apiCall { client.api().listMessages(groupId, cursor = cursor, limit = PAGE_SIZE) }
        check(page.groupId == groupId && page.items.all { it.groupId == groupId })
        if (page.nextCursor != null) {
            check(page.items.isNotEmpty() && page.nextCursor != cursor) { "Invalid message cursor" }
        }
        messageDao.merge(page.items.map(::toEntity))
        return page
    }

    suspend fun applyIncoming(items: List<Message>) {
        messageDao.merge(items.map(::toEntity))
    }

    suspend fun sendText(
        groupId: String,
        text: String,
        replyToMessageId: String? = null,
    ): Result<Unit> = enqueue(
        groupId = groupId,
        type = "text",
        text = text,
        fileId = null,
        attachmentName = null,
        replyToMessageId = replyToMessageId,
    )

    suspend fun sendAttachment(
        groupId: String,
        fileId: String,
        fileName: String,
        kind: String,
        caption: String = "",
    ): Result<Unit> = enqueue(
        groupId = groupId,
        type = if (kind == "image") "image" else "file",
        text = caption,
        fileId = fileId,
        attachmentName = fileName,
    )

    suspend fun retry(clientMessageId: String): Result<Unit> {
        val pending = pendingDao.find(clientMessageId) ?: return Result.failure(IllegalStateException("这条消息已经发出去了。"))
        return deliver(pending)
    }

    suspend fun editMessage(groupId: String, messageId: String, text: String) {
        val updated = apiCall { client.api().editMessage(groupId, messageId, EditMessageRequest(text)) }
        messageDao.upsert(toEntity(updated))
    }

    suspend fun revokeMessage(groupId: String, messageId: String) {
        val updated = apiCall { client.api().revokeMessage(groupId, messageId) }
        messageDao.upsert(toEntity(updated))
    }

    /** Advances the read cursor only forward, matching the server rule. */
    suspend fun advanceReadCursor(groupId: String, eventSequence: String) {
        if (!eventSequence.matches(Regex("^[1-9]\\d*$"))) return
        val current = readCursorDao.cursorFor(groupId)
        if (current != null && compareSequence(current, eventSequence) >= 0) return
        readCursorDao.set(ReadCursorEntity(groupId, eventSequence))
        runCatching { apiCall { client.api().advanceReadCursor(groupId, ReadCursorRequest(eventSequence)) } }
    }

    /** Reads one cached message; used to build a notification preview without an extra request. */
    suspend fun cachedMessages(groupId: String, ids: List<String>): Map<String, Message> =
        messageDao.existing(ids).filter { it.groupId == groupId }.associate { it.id to it.toMessage() }

    private suspend fun enqueue(
        groupId: String,
        type: String,
        text: String,
        fileId: String?,
        attachmentName: String?,
        replyToMessageId: String? = null,
    ): Result<Unit> {
        val entity = PendingSendEntity(
            clientMessageId = UUID.randomUUID().toString(),
            groupId = groupId,
            type = type,
            text = text,
            fileId = fileId,
            attachmentName = attachmentName,
            createdAt = Instant.now().toString(),
            failed = false,
            error = null,
            attempts = 0,
            replyToMessageId = replyToMessageId,
        )
        pendingDao.upsert(entity)
        return deliver(entity)
    }

    private suspend fun deliver(pending: PendingSendEntity): Result<Unit> = try {
        val created = apiCall {
            client.api().createMessage(
                pending.groupId,
                CreateMessageRequest(
                    type = pending.type,
                    clientMessageId = pending.clientMessageId,
                    text = pending.text.ifBlank { null },
                    attachment = pending.fileId?.let { MessageAttachmentRef(it) },
                    replyToMessageId = pending.replyToMessageId,
                ),
            )
        }
        messageDao.upsert(toEntity(created))
        pendingDao.remove(pending.clientMessageId)
        Result.success(Unit)
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (error: Exception) {
        pendingDao.markFailed(pending.clientMessageId, error.message ?: "发送失败")
        Result.failure(error)
    }

    private fun toEntity(message: Message): MessageEntity = MessageEntity(
        id = message.id,
        groupId = message.groupId,
        senderId = message.senderId,
        senderName = message.sender?.displayName,
        senderAvatarUrl = message.sender?.avatarUrl,
        type = message.type,
        text = message.text,
        revokedAt = message.revokedAt,
        editedAt = message.editedAt,
        mentionedUserIds = message.mentionedUserIds.joinToString(","),
        attachmentJson = message.attachment?.let { SekerChatJson.encodeToString(Attachment.serializer(), it) },
        replyToJson = message.replyTo?.let { SekerChatJson.encodeToString(MessageReply.serializer(), it) },
        readReceiptJson = message.readReceipt?.let {
            SekerChatJson.encodeToString(com.sekerchat.android.core.model.MessageReadReceipt.serializer(), it)
        },
        createdAt = message.createdAt,
        eventSequence = message.eventSequence,
    )

    private fun MessageEntity.toMessage(): Message = Message(
        id = id,
        eventSequence = eventSequence,
        groupId = groupId,
        senderId = senderId,
        type = type,
        text = text,
        revokedAt = revokedAt,
        editedAt = editedAt,
        mentionedUserIds = mentionedUserIds.split(',').filter { it.isNotBlank() },
        attachment = attachmentJson?.let {
            runCatching { SekerChatJson.decodeFromString(Attachment.serializer(), it) }.getOrNull()
        },
        replyTo = replyToJson?.let {
            runCatching { SekerChatJson.decodeFromString(MessageReply.serializer(), it) }.getOrNull()
        },
        readReceipt = readReceiptJson?.let {
            runCatching {
                SekerChatJson.decodeFromString(
                    com.sekerchat.android.core.model.MessageReadReceipt.serializer(),
                    it,
                )
            }.getOrNull()
        },
        createdAt = createdAt,
        sender = MessageSender(
            id = senderId,
            displayName = senderName,
            avatarUrl = senderAvatarUrl,
        ),
    )

    private fun PendingSendEntity.toPending(): PendingMessage = PendingMessage(
        clientMessageId = clientMessageId,
        groupId = groupId,
        type = type,
        text = text,
        fileId = fileId,
        attachmentName = attachmentName,
        createdAt = createdAt,
        failed = failed,
        error = error,
    )

    private fun compareSequence(left: String, right: String): Int {
        val a = left.toBigIntegerOrNull() ?: return -1
        val b = right.toBigIntegerOrNull() ?: return -1
        return a.compareTo(b)
    }

    companion object {
        const val PAGE_SIZE = 50
        const val WINDOW_SIZE = PAGE_SIZE * 4
    }
}
