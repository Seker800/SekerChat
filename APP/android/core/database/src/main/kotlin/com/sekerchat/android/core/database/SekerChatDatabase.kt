package com.sekerchat.android.core.database

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration

@Database(
    entities = [
        ServerEntity::class,
        GroupEntity::class,
        MessageEntity::class,
        MessageCoverage::class,
        ReadCursorEntity::class,
        PendingSendEntity::class,
        CurrentUserEntity::class,
        RemoteSnapshotEntity::class,
    ],
    version = 7,
    exportSchema = true,
)
abstract class SekerChatDatabase : RoomDatabase() {
    abstract fun serverDao(): ServerDao
    abstract fun groupDao(): GroupDao
    abstract fun messageDao(): MessageDao
    abstract fun readCursorDao(): ReadCursorDao
    abstract fun pendingSendDao(): PendingSendDao
    abstract fun currentUserDao(): CurrentUserDao
    abstract fun remoteSnapshotDao(): RemoteSnapshotDao

    companion object {
        /**
         * Migrations are explicit and additive.
         *
         * The destructive fallback was used while the schema was still moving; from v5 on, a
         * version bump without a matching migration now fails loudly in debug instead of silently
         * wiping the user's cached history. Schemas are exported to `schemas/` so every migration
         * can be written against a committed contract.
         */
        /** 4 → 5: add the generic response snapshot table used by the read-only screens. */
        val MIGRATION_4_5: Migration = object : Migration(4, 5) {
            override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `RemoteSnapshot` (" +
                        "`key` TEXT NOT NULL, `body` TEXT NOT NULL, `fetchedAt` INTEGER NOT NULL, " +
                        "PRIMARY KEY(`key`))",
                )
            }
        }

        // Only an uninterrupted HTTP sync can advance this boundary after migration.
        val MIGRATION_5_6: Migration = object : Migration(5, 6) {
            override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                db.execSQL("CREATE TABLE message_coverage (groupId TEXT NOT NULL PRIMARY KEY, sequence INTEGER NOT NULL)")
                db.execSQL(
                    "INSERT INTO message_coverage SELECT groupId, MAX(CAST(eventSequence AS INTEGER)) " +
                        "FROM messages WHERE CAST(eventSequence AS INTEGER) > 0 GROUP BY groupId",
                )
            }
        }

        val MIGRATION_6_7: Migration = object : Migration(6, 7) {
            override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE groups ADD COLUMN coverFileId TEXT")
                db.execSQL("ALTER TABLE groups ADD COLUMN coverHasThumbnail INTEGER")
            }
        }

        private val MIGRATIONS = arrayOf(MIGRATION_4_5, MIGRATION_5_6, MIGRATION_6_7)

        fun build(context: Context): SekerChatDatabase =
            Room.databaseBuilder(context, SekerChatDatabase::class.java, "sekerchat.db")
                .addMigrations(*MIGRATIONS)
                .build()
    }
}
