package com.sekerchat.android.core.database

import androidx.room.Entity
import androidx.room.PrimaryKey

/** Last contiguous HTTP page boundary. Independent of live messages and the user's read cursor. */
@Entity(tableName = "message_coverage")
data class MessageCoverage(@PrimaryKey val groupId: String, val sequence: Long)
