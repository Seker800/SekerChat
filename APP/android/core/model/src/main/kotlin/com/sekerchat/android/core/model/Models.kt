package com.sekerchat.android.core.model

import kotlinx.serialization.json.Json

/** Shared JSON policy: unknown server fields never break an older client. */
val SekerChatJson: Json = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    isLenient = false
    encodeDefaults = true
    // Server payloads legitimately carry nulls in optional fields; treat them as absent.
    coerceInputValues = true
}

@kotlinx.serialization.Serializable
data class AuthUser(
    val id: String,
    val email: String,
    val displayName: String? = null,
    val role: String? = null,
    val mustChangePassword: Boolean? = null,
)

@kotlinx.serialization.Serializable
data class TokenSession(
    val user: AuthUser,
    val accessToken: String,
    val refreshToken: String,
)

@kotlinx.serialization.Serializable
data class RequestCodeResponse(
    val sent: Boolean? = null,
    val expiresInSeconds: Long? = null,
    val debugCode: String? = null,
)

@kotlinx.serialization.Serializable
data class GroupMember(
    val userId: String,
    val email: String = "",
    val displayName: String? = null,
    val avatarUrl: String? = null,
    val role: String = "MEMBER",
    val joinedAt: String? = null,
    val isOnline: Boolean = false,
    val isDnd: Boolean = false,
)

@kotlinx.serialization.Serializable
data class MessagePreview(
    val text: String? = null,
    val senderId: String? = null,
    val type: String? = null,
)

@kotlinx.serialization.Serializable
data class GroupCover(val fileId: String, val hasThumbnail: Boolean = false)

@kotlinx.serialization.Serializable
data class Group(
    val id: String,
    val name: String = "",
    val category: String = "",
    val serverId: String? = null,
    val isDM: Boolean = false,
    val latestMessage: MessagePreview? = null,
    val serverAvatarUrl: String? = null,
    val archivedAt: String? = null,
    val createdAt: String? = null,
    val updatedAt: String? = null,
    val createdById: String? = null,
    val currentUserRole: String = "MEMBER",
    val unreadCount: Int = 0,
    val notificationsMuted: Boolean = false,
    val memberCount: Int? = null,
    val isMember: Boolean = true,
    val members: List<GroupMember> = emptyList(),
    val coverImage: GroupCover? = null,
) {
    val isArchived: Boolean get() = archivedAt != null
    val isAdmin: Boolean get() = currentUserRole == "ADMIN"
}

@kotlinx.serialization.Serializable
data class Server(
    val id: String,
    val name: String = "",
    val avatarUrl: String? = null,
    val archivedAt: String? = null,
    val createdAt: String? = null,
    val updatedAt: String? = null,
    val isMember: Boolean = true,
) {
    val isArchived: Boolean get() = archivedAt != null
}

@kotlinx.serialization.Serializable
data class MessageSender(
    val id: String,
    val email: String = "",
    val displayName: String? = null,
    val avatarUrl: String? = null,
)

@kotlinx.serialization.Serializable
data class Attachment(
    val id: String = "",
    val fileId: String = "",
    val groupId: String = "",
    val originalName: String = "",
    val mimeType: String = "application/octet-stream",
    val size: Long = 0L,
    val width: Int? = null,
    val height: Int? = null,
    val createdAt: String? = null,
    val contentUrl: String = "",
    val metadataUrl: String? = null,
    val uploaderId: String = "",
    val kind: String = "file",
    @kotlinx.serialization.SerialName("kindLabel")
    val kindLabel: String? = null,
    val thumbnailUrl: String? = null,
    val thumbnailDirectUrl: String? = null,
    val thumbnailStatus: String? = null,
    val thumbnailError: String? = null,
    val isSharing: Boolean? = null,
) {
    /** Finalized uploads report `kindLabel`; stored message attachments report `kind`. */
    val resolvedKind: String get() = kindLabel ?: kind

    val isImage: Boolean get() = resolvedKind == "image"
}

@kotlinx.serialization.Serializable
data class MessageReply(
    val id: String,
    val senderId: String = "",
    val type: String = "text",
    val textPreview: String = "",
    val sender: MessageSender? = null,
    val attachment: Attachment? = null,
)

@kotlinx.serialization.Serializable
data class Message(
    val id: String,
    val eventSequence: String? = null,
    val groupId: String,
    val senderId: String,
    val type: String = "text",
    val text: String = "",
    val revokedAt: String? = null,
    val editedAt: String? = null,
    val mentionedUserIds: List<String> = emptyList(),
    val attachment: Attachment? = null,
    val replyTo: MessageReply? = null,
    val readReceipt: MessageReadReceipt? = null,
    val createdAt: String,
    val sender: MessageSender? = null,
) {
    val isRevoked: Boolean get() = revokedAt != null
    val isEdited: Boolean get() = editedAt != null
}

@kotlinx.serialization.Serializable
data class MessageList(
    val groupId: String,
    val items: List<Message> = emptyList(),
    val nextCursor: String? = null,
)

@kotlinx.serialization.Serializable
data class CreateMessageRequest(
    val type: String,
    val clientMessageId: String? = null,
    val text: String? = null,
    val replyToMessageId: String? = null,
    val attachment: MessageAttachmentRef? = null,
)

@kotlinx.serialization.Serializable
data class MessageAttachmentRef(val fileId: String)

@kotlinx.serialization.Serializable
data class EditMessageRequest(val text: String)

@kotlinx.serialization.Serializable
data class ReadCursorRequest(val eventSequence: String)

@kotlinx.serialization.Serializable
data class NotificationPreference(
    val groupId: String,
    val notificationsMuted: Boolean,
)

@kotlinx.serialization.Serializable
data class UpdateNotificationsRequest(val notificationsMuted: Boolean)

@kotlinx.serialization.Serializable
data class CreateGroupRequest(
    val name: String,
    val category: String? = null,
    val serverId: String? = null,
)

@kotlinx.serialization.Serializable
data class UpdateGroupRequest(
    val name: String? = null,
    val category: String? = null,
    val serverId: String? = null,
)

@kotlinx.serialization.Serializable
data class ArchiveGroupRequest(val archive: Boolean)

@kotlinx.serialization.Serializable
data class InviteMemberRequest(val email: String)

@kotlinx.serialization.Serializable
data class UpdateMemberRoleRequest(val role: String)

@kotlinx.serialization.Serializable
data class UserOption(
    val id: String,
    val email: String = "",
    val displayName: String? = null,
    val role: String? = null,
    val avatarUrl: String? = null,
)

@kotlinx.serialization.Serializable
data class InitiateUploadRequest(
    val kind: String,
    val groupId: String? = null,
    val fileName: String,
    val mimeType: String,
    val size: Long,
)

@kotlinx.serialization.Serializable
data class UploadSession(
    val id: String,
    val kind: String = "CHAT_ATTACHMENT",
    val status: String = "INITIATED",
    val groupId: String = "",
    val originalName: String = "",
    val mimeType: String = "",
    val size: Long = 0L,
    val multipartUploadId: String = "",
    val partSizeBytes: Long = 0L,
    val createdAt: String? = null,
)

@kotlinx.serialization.Serializable
data class UploadedPart(
    val partNumber: Int,
    val etag: String,
    val size: Long = 0L,
)

@kotlinx.serialization.Serializable
data class UploadedParts(
    val uploadSessionId: String,
    val partSizeBytes: Long = 0L,
    val parts: List<UploadedPart> = emptyList(),
)

@kotlinx.serialization.Serializable
data class UploadPartResponse(
    val uploadSessionId: String,
    val partNumber: Int,
    val etag: String,
)

@kotlinx.serialization.Serializable
data class CompleteUploadPart(val partNumber: Int, val etag: String)

@kotlinx.serialization.Serializable
data class CompleteUploadRequest(val parts: List<CompleteUploadPart>)

@kotlinx.serialization.Serializable
data class FinalizedChatAttachment(
    val kind: String = "CHAT_ATTACHMENT",
    val file: Attachment,
)

@kotlinx.serialization.Serializable
data class DownloadUrl(val url: String)

@kotlinx.serialization.Serializable
data class CheckInToday(
    val workDate: String = "",
    val status: String = "NOT_CHECKED_IN",
    val checkInAt: String? = null,
    val checkOutAt: String? = null,
    val checkInMinutes: Int = 0,
    val onlineMinutes: Int = 0,
)

@kotlinx.serialization.Serializable
data class AttendanceAverages(
    val monthAverageMinutes: Double = 0.0,
    val totalAverageMinutes: Double = 0.0,
)

@kotlinx.serialization.Serializable
data class CheckInSeriesItem(
    val workDate: String,
    val status: String,
    val checkInAt: String? = null,
    val checkOutAt: String? = null,
)

@kotlinx.serialization.Serializable
data class CheckInSummary(
    val checkedInDays: Int = 0,
    val completedDays: Int = 0,
    val completionRate: Double = 0.0,
    val consecutiveCheckInDays: Int = 0,
    val onlineTodayMinutes: Int = 0,
)

@kotlinx.serialization.Serializable
data class CheckInRange(
    val startDate: String = "",
    val endDate: String = "",
    val days: Int = 0,
)

@kotlinx.serialization.Serializable
data class CheckInAverages(
    val online: AttendanceAverages = AttendanceAverages(),
    val checkIn: AttendanceAverages = AttendanceAverages(),
)

@kotlinx.serialization.Serializable
data class CheckInPanel(
    val today: CheckInToday = CheckInToday(),
    val summary: CheckInSummary = CheckInSummary(),
    val averages: CheckInAverages = CheckInAverages(),
    val recentRecords: List<CheckInSeriesItem> = emptyList(),
    val range: CheckInRange = CheckInRange(),
)

@kotlinx.serialization.Serializable
data class CurrentUser(
    val id: String,
    val email: String,
    val displayName: String? = null,
    val avatarUrl: String? = null,
    val role: String? = null,
    val createdAt: String? = null,
    val dndUntil: String? = null,
)

@kotlinx.serialization.Serializable
data class PasswordLoginRequest(val email: String, val password: String)

@kotlinx.serialization.Serializable
data class EmailRequest(val email: String)

@kotlinx.serialization.Serializable
data class VerifyCodeRequest(val email: String, val code: String)

@kotlinx.serialization.Serializable
data class RefreshTokenRequest(val refreshToken: String)

@kotlinx.serialization.Serializable
data class AppDeviceRequest(val deviceName: String)

@kotlinx.serialization.Serializable
data class AppDeviceSession(
    val deviceToken: String,
    val deviceTokenId: String,
    val deviceName: String = "",
    val user: AuthUser? = null,
)

@kotlinx.serialization.Serializable
data class RealtimeTicket(
    val ticket: String,
    val expiresAt: String? = null,
)

@kotlinx.serialization.Serializable
data class AppDevice(
    val id: String,
    val deviceName: String = "",
    val createdAt: String? = null,
    val lastUsedAt: String? = null,
    val revokedAt: String? = null,
)

@kotlinx.serialization.Serializable
data class UpdateProfileRequest(
    val displayName: String? = null,
    val dndUntil: String? = null,
)

@kotlinx.serialization.Serializable
data class MonthlyReportItem(
    val month: String,
    val generatedAt: String? = null,
    val dayCount: Int = 0,
)

@kotlinx.serialization.Serializable
data class MonthlyReportList(
    val items: List<MonthlyReportItem> = emptyList(),
)

@kotlinx.serialization.Serializable
data class RealtimePull(
    val events: List<kotlinx.serialization.json.JsonObject> = emptyList(),
    val nextCursor: String? = null,
)


/** App-level appearance preference; the system setting is the default. */
enum class ThemeMode { System, Light, Dark }

@kotlinx.serialization.Serializable
data class AvatarUploadResponse(val avatarUrl: String? = null)

@kotlinx.serialization.Serializable
data class ChangePasswordRequest(
    val currentPassword: String,
    val newPassword: String,
)



@kotlinx.serialization.Serializable
data class CreateDmRequest(val targetUserId: String)

@kotlinx.serialization.Serializable
data class DiscoverableGroup(
    val id: String,
    val name: String,
    val category: String? = null,
    val serverId: String? = null,
    val serverAvatarUrl: String? = null,
    val memberCount: Int = 0,
    val isCurrentUserMember: Boolean = false,
    val canSelfJoin: Boolean = false,
)

@kotlinx.serialization.Serializable
data class MessageReadReceipt(
    val totalRecipients: Int = 0,
    val readCount: Int = 0,
    val unreadCount: Int = 0,
    val readBy: List<MessageReadReceiptMember> = emptyList(),
    val unreadBy: List<MessageReadReceiptMember> = emptyList(),
)

@kotlinx.serialization.Serializable
data class MessageReadReceiptMember(
    val userId: String,
    val email: String = "",
    val displayName: String = "",
    val avatarUrl: String? = null,
)
