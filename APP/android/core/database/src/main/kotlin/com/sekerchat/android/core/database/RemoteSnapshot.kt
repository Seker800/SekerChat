package com.sekerchat.android.core.database

import androidx.room.Dao
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query

/**
 * Last successful response of a read-only endpoint, keyed by a stable string.
 *
 * One table for every screen: pages ask [com.sekerchat.android.core.data.RemoteCache] for data and
 * get "fresh, or the last snapshot" without owning cache code of their own.
 */
@Entity(tableName = "RemoteSnapshot")
data class RemoteSnapshotEntity(
    @PrimaryKey val key: String,
    val body: String,
    val fetchedAt: Long,
)

@Dao
interface RemoteSnapshotDao {
    @Query("SELECT body FROM RemoteSnapshot WHERE key = :key")
    suspend fun body(key: String): String?

    @Query("SELECT fetchedAt FROM RemoteSnapshot WHERE key = :key")
    suspend fun fetchedAt(key: String): Long?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(snapshot: RemoteSnapshotEntity)

    @Query("DELETE FROM RemoteSnapshot WHERE key = :key")
    suspend fun remove(key: String)

    @Query("DELETE FROM RemoteSnapshot")
    suspend fun clear()
}
