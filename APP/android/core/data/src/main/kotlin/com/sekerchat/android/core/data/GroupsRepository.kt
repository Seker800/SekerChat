package com.sekerchat.android.core.data

import com.sekerchat.android.core.model.GroupCover
import com.sekerchat.android.core.database.GroupDao
import com.sekerchat.android.core.database.GroupEntity
import com.sekerchat.android.core.database.ServerDao
import com.sekerchat.android.core.database.ServerEntity
import com.sekerchat.android.core.model.ArchiveGroupRequest
import com.sekerchat.android.core.model.Group
import com.sekerchat.android.core.model.GroupMember
import com.sekerchat.android.core.model.SekerChatJson
import kotlinx.serialization.builtins.ListSerializer
import com.sekerchat.android.core.model.InviteMemberRequest
import com.sekerchat.android.core.model.Server
import com.sekerchat.android.core.model.UpdateGroupRequest
import com.sekerchat.android.core.model.UpdateMemberRoleRequest
import com.sekerchat.android.core.model.UpdateNotificationsRequest
import com.sekerchat.android.core.model.UserOption
import com.sekerchat.android.core.network.ApiException
import com.sekerchat.android.core.network.SekerChatClient
import com.sekerchat.android.core.network.apiCall
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.RequestBody.Companion.toRequestBody

/** Server/channel truth is always fetched; Room only mirrors the last successful read. */
class GroupsRepository(
    private val client: SekerChatClient,
    private val serverDao: ServerDao,
    private val groupDao: GroupDao,
) {
    fun observeServers(): Flow<List<Server>> = serverDao.observeAll().map { rows ->
        rows.map { Server(it.id, it.name, it.avatarUrl, it.archivedAt, it.updatedAt) }
    }

    fun observeGroups(): Flow<List<Group>> = groupDao.observeAll().map { rows -> rows.map(::toGroup) }

    fun observeGroup(groupId: String): Flow<Group?> =
        groupDao.observeOne(groupId).map { it?.let(::toGroup) }

    private val sync = GroupSync()

    internal suspend fun resetSync() = sync.reset()

    /** A user pull or completed mutation always requires a new snapshot. */
    suspend fun syncAll(force: Boolean = true) = sync.run(force, load = {
        coroutineScope {
            val api = client.api()
            val servers = async { apiCall { api.listServers() } }
            val channels = async { apiCall { api.listGroups() } }
            val dms = async {
                // GET /groups excludes DMs. Preserve them only for transient failures.
                operationResult { apiCall { api.listDms() }.map(::toGroupEntity) }
                    .getOrElse { error ->
                        if (!error.permitsOfflineRead()) throw error
                        groupDao.cachedDms()
                    }
            }
            servers.await().map(::toServerEntity) to (channels.await().map(::toGroupEntity) + dms.await())
        }
    }) { (servers, groups) ->
        serverDao.replaceAll(servers)
        groupDao.replaceAll(groups)
    }

    suspend fun refreshGroup(groupId: String): Group {
        val group = try {
            apiCall { client.api().getGroup(groupId) }
        } catch (error: ApiException) {
            if (error.status in setOf(403, 404, 410)) groupDao.forgetGroup(groupId)
            throw error
        }
        groupDao.upsert(toGroupEntity(group))
        return group
    }

    suspend fun renameGroup(groupId: String, name: String) {
        val group = apiCall { client.api().updateGroup(groupId, UpdateGroupRequest(name = name)) }
        groupDao.upsert(toGroupEntity(group))
    }

    suspend fun setMuted(groupId: String, muted: Boolean) {
        val preference = apiCall {
            client.api().updateNotifications(groupId, UpdateNotificationsRequest(muted))
        }
        groupDao.setMuted(groupId, preference.notificationsMuted)
    }

    suspend fun setArchived(groupId: String, archive: Boolean) {
        val group = apiCall { client.api().archiveGroup(groupId, ArchiveGroupRequest(archive)) }
        groupDao.upsert(toGroupEntity(group))
    }

    suspend fun inviteCandidates(groupId: String): List<UserOption> =
        apiCall { client.api().inviteCandidates(groupId) }

    suspend fun invite(groupId: String, email: String) {
        val group = apiCall { client.api().inviteMember(groupId, InviteMemberRequest(email.trim())) }
        groupDao.upsert(toGroupEntity(group))
    }

    suspend fun removeMember(groupId: String, userId: String) {
        val group = apiCall { client.api().removeMember(groupId, userId) }
        groupDao.upsert(toGroupEntity(group))
    }

    suspend fun updateMemberRole(groupId: String, userId: String, role: String) {
        val group = apiCall {
            client.api().updateMemberRole(groupId, userId, UpdateMemberRoleRequest(role))
        }
        groupDao.upsert(toGroupEntity(group))
    }

    /** Uploads a new server icon and returns the refreshed group. */
    suspend fun uploadServerIcon(groupId: String, bytes: ByteArray, mimeType: String) {
        val serverId = apiCall { client.api().getGroup(groupId) }.serverId
            ?: throw IllegalStateException("这个频道没有所属服务器，暂时不能设置图标。")
        val part = okhttp3.MultipartBody.Part.createFormData(
            "file",
            "icon",
            bytes.toRequestBody(mimeType.toMediaTypeOrNull()),
        )
        apiCall { client.api().uploadServerAvatar(serverId, part) }
        refreshGroup(groupId)
    }

    /** Creates a channel and returns it; the caller navigates into it. */
    suspend fun createGroup(name: String, serverId: String?): Result<String> = operationResult {
        val group = apiCall {
            client.api().createGroup(
                com.sekerchat.android.core.model.CreateGroupRequest(name = name, serverId = serverId),
            )
        }
        syncAll()
        group.id
    }

    /** Opens (or creates) the direct conversation with a member. */
    suspend fun openDirectMessage(targetUserId: String): Result<String> = operationResult {
        val group = apiCall {
            client.api().createDm(com.sekerchat.android.core.model.CreateDmRequest(targetUserId))
        }
        syncAll()
        group.id
    }

    suspend fun directMessageCandidates(): Result<List<com.sekerchat.android.core.model.UserOption>> =
        operationResult { apiCall { client.api().dmCandidates() } }

    suspend fun discoverGroups(): Result<List<com.sekerchat.android.core.model.DiscoverableGroup>> =
        operationResult { apiCall { client.api().discoverableGroups() } }

    suspend fun joinGroup(groupId: String): Result<String> = operationResult {
        val group = apiCall { client.api().joinGroup(groupId) }
        syncAll()
        group.id
    }

    suspend fun leave(groupId: String) {
        apiCall { client.api().leaveGroup(groupId) }
        groupDao.forgetGroup(groupId)
        syncAll()
    }

    suspend fun markRead(groupId: String) {
        apiCall { client.api().markGroupRead(groupId) }
        groupDao.setUnread(groupId, 0)
    }

    private fun toGroup(groupEntity: GroupEntity): Group {
        val latestText = groupEntity.latestText
        val latestSenderId = groupEntity.latestSenderId
        val latestType = groupEntity.latestType
        return Group(
        id = groupEntity.id,
        name = groupEntity.name,
        category = groupEntity.category,
        serverId = groupEntity.serverId,
        isDM = groupEntity.isDM,
        latestMessage = if (latestText == null && latestType == null) {
            null
        } else {
            com.sekerchat.android.core.model.MessagePreview(
                // A file or image has no text; the list still needs something human-readable.
                text = latestText?.takeIf { it.isNotBlank() } ?: when (latestType) {
                    "IMAGE" -> "[图片]"
                    "FILE" -> "[文件]"
                    else -> null
                },
                senderId = latestSenderId,
                type = latestType,
            )
        },
        serverAvatarUrl = groupEntity.serverAvatarUrl,
        coverImage = groupEntity.coverFileId?.let { GroupCover(it, groupEntity.coverHasThumbnail == true) },
        archivedAt = groupEntity.archivedAt,
        currentUserRole = groupEntity.currentUserRole,
        unreadCount = groupEntity.unreadCount,
        notificationsMuted = groupEntity.notificationsMuted,
        memberCount = groupEntity.memberCount,
        members = groupEntity.membersJson
            ?.let { runCatching { SekerChatJson.decodeFromString(ListSerializer(GroupMember.serializer()), it) }.getOrNull() }
            .orEmpty(),
        updatedAt = groupEntity.updatedAt,
    )
    }
}

private fun toServerEntity(server: Server) = ServerEntity(
    id = server.id,
    name = server.name,
    avatarUrl = server.avatarUrl,
    archivedAt = server.archivedAt,
    updatedAt = server.updatedAt,
)

internal fun toGroupEntity(group: Group) = GroupEntity(
    id = group.id,
    name = group.name,
    category = group.category,
    serverId = group.serverId,
    isDM = group.isDM,
    unreadCount = group.unreadCount,
    notificationsMuted = group.notificationsMuted,
    archivedAt = group.archivedAt,
    latestText = group.latestMessage?.text,
    latestSenderId = group.latestMessage?.senderId,
    latestType = group.latestMessage?.type,
    currentUserRole = group.currentUserRole,
    memberCount = group.memberCount,
    serverAvatarUrl = group.serverAvatarUrl,
    coverFileId = group.coverImage?.fileId,
    coverHasThumbnail = group.coverImage?.hasThumbnail,
    updatedAt = group.updatedAt,
    membersJson = if (group.members.isEmpty()) {
        null
    } else {
        SekerChatJson.encodeToString(ListSerializer(GroupMember.serializer()), group.members)
    },
)
