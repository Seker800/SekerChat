package com.sekerchat.android.core.data

/**
 * Per-conversation composer drafts.
 *
 * Kept in memory for the process, like the web client: leaving a conversation and coming back
 * restores what was typed, but a restart starts clean.
 */
class DraftStore {
    private val drafts = mutableMapOf<String, String>()

    fun get(groupId: String): String = synchronized(drafts) { drafts[groupId].orEmpty() }

    fun set(groupId: String, text: String) {
        synchronized(drafts) {
            if (text.isBlank()) drafts.remove(groupId) else drafts[groupId] = text
        }
    }

    fun clearAll() = synchronized(drafts) { drafts.clear() }

    fun clear(groupId: String) {
        synchronized(drafts) { drafts.remove(groupId) }
    }
}
