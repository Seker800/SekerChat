package com.sekerchat.android.core.database

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import kotlinx.coroutines.flow.Flow

@Dao
interface ServerDao {
    @Query("SELECT * FROM servers ORDER BY name")
    fun observeAll(): Flow<List<ServerEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(items: List<ServerEntity>)

    @Query("DELETE FROM servers WHERE id NOT IN (:ids)")
    suspend fun deleteMissing(ids: List<String>)

    @Transaction
    suspend fun replaceAll(items: List<ServerEntity>) {
        upsertAll(items)
        deleteMissing(items.map { it.id }.ifEmpty { listOf("__none__") })
    }
}

@Dao
interface GroupDao {
    @Query("SELECT * FROM groups ORDER BY updatedAt DESC")
    fun observeAll(): Flow<List<GroupEntity>>

    @Query("SELECT * FROM groups WHERE id = :groupId")
    fun observeOne(groupId: String): Flow<GroupEntity?>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(item: GroupEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(items: List<GroupEntity>)

    @Query("DELETE FROM groups WHERE id NOT IN (:ids)")
    suspend fun deleteMissing(ids: List<String>)

    @Transaction
    suspend fun replaceAll(items: List<GroupEntity>) {
        upsertAll(items)
        val ids = items.map { it.id }.ifEmpty { listOf("__none__") }
        deleteMissing(ids)
        // Messages of groups the user left would otherwise linger forever.
        deleteMessagesNotIn(ids)
    }

    @Query("DELETE FROM messages WHERE groupId NOT IN (:groupIds)")
    suspend fun deleteMessagesNotIn(groupIds: List<String>)

    @Query("UPDATE groups SET unreadCount = :count WHERE id = :groupId")
    suspend fun setUnread(groupId: String, count: Int)

    @Query("UPDATE groups SET notificationsMuted = :muted WHERE id = :groupId")
    suspend fun setMuted(groupId: String, muted: Boolean)

    @Query("UPDATE groups SET latestText = :text, latestSenderId = :senderId, latestType = :type, updatedAt = :updatedAt WHERE id = :groupId")
    suspend fun setLatest(groupId: String, text: String?, senderId: String?, type: String?, updatedAt: String)
}

@Dao
interface MessageDao {
    @Query("SELECT * FROM messages WHERE groupId = :groupId ORDER BY createdAt DESC, id DESC LIMIT :limit")
    fun observeLatest(groupId: String, limit: Int): Flow<List<MessageEntity>>

    @Query("SELECT * FROM messages WHERE groupId = :groupId AND createdAt < :before ORDER BY createdAt DESC, id DESC LIMIT :limit")
    suspend fun pageBefore(groupId: String, before: String, limit: Int): List<MessageEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(items: List<MessageEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(item: MessageEntity)

    @Query("SELECT * FROM messages WHERE id = :messageId")
    suspend fun find(messageId: String): MessageEntity?

    @Query("DELETE FROM messages WHERE id = :messageId")
    suspend fun delete(messageId: String)

    @Query("SELECT MIN(createdAt) FROM messages WHERE groupId = :groupId")
    suspend fun oldestCreatedAt(groupId: String): String?

    @Query("SELECT MAX(eventSequence) FROM messages WHERE groupId = :groupId")
    suspend fun maxEventSequence(groupId: String): String?

    @Query("DELETE FROM messages WHERE groupId = :groupId")
    suspend fun clearGroup(groupId: String)
}

@Dao
interface ReadCursorDao {
    @Query("SELECT lastReadEventSequence FROM read_cursors WHERE groupId = :groupId")
    suspend fun cursorFor(groupId: String): String?

    @Query("SELECT * FROM read_cursors")
    fun observeAll(): Flow<List<ReadCursorEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun set(cursor: ReadCursorEntity)
}

@Dao
interface PendingSendDao {
    @Query("SELECT * FROM pending_sends WHERE groupId = :groupId ORDER BY createdAt ASC")
    fun observeForGroup(groupId: String): Flow<List<PendingSendEntity>>

    @Query("SELECT * FROM pending_sends WHERE groupId = :groupId ORDER BY createdAt ASC")
    suspend fun listForGroup(groupId: String): List<PendingSendEntity>

    @Query("SELECT COUNT(*) FROM pending_sends WHERE groupId = :groupId")
    fun observeCount(groupId: String): Flow<Int>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(item: PendingSendEntity)

    @Query("DELETE FROM pending_sends WHERE clientMessageId = :clientMessageId")
    suspend fun remove(clientMessageId: String)

    @Query("UPDATE pending_sends SET failed = 1, error = :error, attempts = attempts + 1 WHERE clientMessageId = :clientMessageId")
    suspend fun markFailed(clientMessageId: String, error: String)

    @Query("SELECT * FROM pending_sends WHERE failed = 0 ORDER BY createdAt ASC LIMIT :limit")
    suspend fun retryable(limit: Int): List<PendingSendEntity>

    @Query("SELECT * FROM pending_sends WHERE clientMessageId = :clientMessageId")
    suspend fun find(clientMessageId: String): PendingSendEntity?
}

@Dao
interface CurrentUserDao {
    @Query("SELECT * FROM current_user LIMIT 1")
    fun observe(): Flow<CurrentUserEntity?>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(item: CurrentUserEntity)

    @Query("DELETE FROM current_user")
    suspend fun clear()
}
