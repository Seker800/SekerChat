package com.sekerchat.android.core.database

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(
    entities = [
        ServerEntity::class,
        GroupEntity::class,
        MessageEntity::class,
        ReadCursorEntity::class,
        PendingSendEntity::class,
        CurrentUserEntity::class,
    ],
    version = 4,
    exportSchema = true,
)
abstract class SekerChatDatabase : RoomDatabase() {
    abstract fun serverDao(): ServerDao
    abstract fun groupDao(): GroupDao
    abstract fun messageDao(): MessageDao
    abstract fun readCursorDao(): ReadCursorDao
    abstract fun pendingSendDao(): PendingSendDao
    abstract fun currentUserDao(): CurrentUserDao

    companion object {
        fun build(context: Context): SekerChatDatabase =
            Room.databaseBuilder(context, SekerChatDatabase::class.java, "sekerchat.db")
                // Room is a cache for server truth; losing it is recoverable by a resync.
                .fallbackToDestructiveMigration(dropAllTables = true)
                .build()
    }
}
