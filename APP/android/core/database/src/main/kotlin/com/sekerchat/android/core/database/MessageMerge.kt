package com.sekerchat.android.core.database

/** Late HTTP pages and socket echoes must not undo an edit, revocation or local receipt. */
internal fun changedMessages(
    current: Map<String, MessageEntity>,
    incoming: List<MessageEntity>,
): List<MessageEntity> {
    val changes = linkedMapOf<String, MessageEntity>()
    for (row in incoming) {
        val old = changes[row.id] ?: current[row.id]
        if (old != null) {
            if (old.groupId != row.groupId || old.revokedAt != null && row.revokedAt == null) continue
            if (row.revokedAt == null && old.editedAt.orEmpty() > row.editedAt.orEmpty()) continue
        }
        val merged = if (row.readReceiptJson == null && old?.readReceiptJson != null) {
            row.copy(readReceiptJson = old.readReceiptJson)
        } else row
        if (merged != old) changes[row.id] = merged
    }
    return changes.values.toList()
}
