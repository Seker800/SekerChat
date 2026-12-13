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

    @Query("SELECT * FROM groups WHERE isDM = 1")
    suspend fun cachedDms(): List<GroupEntity>

    @Query("DELETE FROM groups WHERE id NOT IN (:ids)")
    suspend fun deleteMissing(ids: List<String>)

    @Transaction
    suspend fun replaceAll(items: List<GroupEntity>) {
        upsertAll(items)
        val ids = items.map { it.id }.ifEmpty { listOf("__none__") }
        deleteMissing(ids)
        // Messages of groups the user left would otherwise linger forever.
        deleteMessagesNotIn(ids)
        deleteCoverageNotIn(ids)
        deleteCursorsNotIn(ids)
    }

    @Query("DELETE FROM read_cursors WHERE groupId NOT IN (:groupIds)")
    suspend fun deleteCursorsNotIn(groupIds: List<String>)

    @Query("DELETE FROM message_coverage WHERE groupId NOT IN (:groupIds)")
    suspend fun deleteCoverageNotIn(groupIds: List<String>)

    @Query("DELETE FROM messages WHERE groupId NOT IN (:groupIds)")
    suspend fun deleteMessagesNotIn(groupIds: List<String>)

    @Query("DELETE FROM groups WHERE id = :groupId")
    suspend fun removeGroup(groupId: String)

    @Query("DELETE FROM messages WHERE groupId = :groupId")
    suspend fun removeMessages(groupId: String)

    @Query("DELETE FROM message_coverage WHERE groupId = :groupId")
    suspend fun removeCoverage(groupId: String)

    @Query("DELETE FROM read_cursors WHERE groupId = :groupId")
    suspend fun removeCursor(groupId: String)

    @Transaction
    suspend fun forgetGroup(groupId: String) {
        removeGroup(groupId)
        removeMessages(groupId)
        removeCoverage(groupId)
        removeCursor(groupId)
    }

    @Query("UPDATE groups SET unreadCount = :count WHERE id = :groupId")
    suspend fun setUnread(groupId: String, count: Int)

    @Query("UPDATE groups SET notificationsMuted = :muted WHERE id = :groupId")
    suspend fun setMuted(groupId: String, muted: Boolean)
}

@Dao
interface MessageDao {
    @Query("SELECT sequence FROM message_coverage WHERE groupId = :groupId")
    suspend fun coveredSequence(groupId: String): Long?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun saveCoverage(coverage: MessageCoverage)

    @Transaction
    suspend fun advanceCoverage(groupId: String, sequence: Long) {
        if (sequence > (coveredSequence(groupId) ?: 0L)) saveCoverage(MessageCoverage(groupId, sequence))
    }

    @Query("SELECT * FROM messages WHERE id IN (:ids)")
    suspend fun existing(ids: List<String>): List<MessageEntity>

    @Transaction
    suspend fun merge(rows: List<MessageEntity>) {
        if (rows.isEmpty()) return
        val current = existing(rows.map { it.id }).associateBy { it.id }
        val changes = changedMessages(current, rows)
        if (changes.isNotEmpty()) upsertAll(changes)
    }

    @Query("SELECT * FROM messages WHERE groupId = :groupId ORDER BY createdAt DESC, id DESC LIMIT :limit")
    fun observeLatest(groupId: String, limit: Int): Flow<List<MessageEntity>>

    @Query("""
        SELECT * FROM messages WHERE groupId = :groupId
        AND createdAt <= :time AND (createdAt < :time OR id <= :id)
        ORDER BY createdAt DESC, id DESC LIMIT :limit
    """)
    fun observeAt(groupId: String, time: String, id: String, limit: Int): Flow<List<MessageEntity>>

    @Query("""
        SELECT createdAt, id FROM messages WHERE groupId = :groupId
        AND createdAt >= :time AND (createdAt > :time OR id > :id)
        ORDER BY createdAt ASC, id ASC LIMIT :limit
    """)
    suspend fun newerKeys(groupId: String, time: String, id: String, limit: Int): List<MessageKey>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(items: List<MessageEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(item: MessageEntity)

    @Query("DELETE FROM messages WHERE id = :messageId")
    suspend fun delete(messageId: String)
}

@Dao
interface ReadCursorDao {
    @Query("SELECT lastReadEventSequence FROM read_cursors WHERE groupId = :groupId")
    suspend fun cursorFor(groupId: String): String?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun set(cursor: ReadCursorEntity)
}

@Dao
interface PendingSendDao {
    @Query("SELECT * FROM pending_sends WHERE groupId = :groupId ORDER BY createdAt ASC")
    fun observeForGroup(groupId: String): Flow<List<PendingSendEntity>>

    @Query("SELECT * FROM pending_sends WHERE groupId = :groupId ORDER BY createdAt ASC")
    suspend fun listForGroup(groupId: String): List<PendingSendEntity>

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
}

data class MessageKey(val createdAt: String, val id: String)
