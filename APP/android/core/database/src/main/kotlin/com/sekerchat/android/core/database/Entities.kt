package com.sekerchat.android.core.database

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(tableName = "servers")
data class ServerEntity(
    @PrimaryKey val id: String,
    val name: String,
    val avatarUrl: String?,
    val archivedAt: String?,
    val updatedAt: String?,
)

@Entity(
    tableName = "groups",
    indices = [Index("serverId"), Index("updatedAt")],
)
data class GroupEntity(
    @PrimaryKey val id: String,
    val name: String,
    val category: String,
    val serverId: String?,
    val isDM: Boolean,
    val unreadCount: Int,
    val notificationsMuted: Boolean,
    val archivedAt: String?,
    val latestText: String?,
    val latestSenderId: String?,
    val latestType: String?,
    val currentUserRole: String,
    val memberCount: Int?,
    val serverAvatarUrl: String?,
    val updatedAt: String?,
    val membersJson: String?,
    val coverFileId: String? = null,
    val coverHasThumbnail: Boolean? = null,
)

@Entity(
    tableName = "messages",
    indices = [Index(value = ["groupId", "createdAt"]), Index(value = ["groupId", "eventSequence"])],
)
data class MessageEntity(
    @PrimaryKey val id: String,
    val groupId: String,
    val senderId: String,
    val senderName: String?,
    val senderAvatarUrl: String?,
    val type: String,
    val text: String,
    val revokedAt: String?,
    val editedAt: String?,
    val mentionedUserIds: String,
    val attachmentJson: String?,
    val replyToJson: String?,
    val readReceiptJson: String?,
    val createdAt: String,
    val eventSequence: String?,
)

@Entity(tableName = "read_cursors")
data class ReadCursorEntity(
    @PrimaryKey val groupId: String,
    val lastReadEventSequence: String,
)

/**
 * A message the user sent that the server has not confirmed yet.
 *
 * Kept separate from [MessageEntity] so a confirmed message and a pending send can never collide
 * on the same primary key.
 */
@Entity(tableName = "pending_sends", indices = [Index("groupId")])
data class PendingSendEntity(
    @PrimaryKey val clientMessageId: String,
    val groupId: String,
    val type: String,
    val text: String,
    val fileId: String?,
    val attachmentName: String?,
    val createdAt: String,
    val failed: Boolean,
    val error: String?,
    val attempts: Int,
    val replyToMessageId: String?,
)

@Entity(tableName = "current_user")
data class CurrentUserEntity(
    @PrimaryKey val id: String,
    val email: String,
    val displayName: String?,
    val avatarUrl: String?,
    val role: String?,
)
