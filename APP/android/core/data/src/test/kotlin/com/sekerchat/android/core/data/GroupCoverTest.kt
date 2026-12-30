package com.sekerchat.android.core.data

import com.sekerchat.android.core.model.Group
import com.sekerchat.android.core.model.SekerChatJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class GroupCoverTest {
    @Test
    fun storesCoverMetadataAndClearsItWhenRemoved() {
        val group = SekerChatJson.decodeFromString<Group>(
            """{"id":"one","coverImage":{"fileId":"art","hasThumbnail":true}}""",
        )
        val row = toGroupEntity(group)
        assertEquals("art", row.coverFileId)
        assertEquals(true, row.coverHasThumbnail)
        for (json in listOf("""{"id":"one"}""", """{"id":"one","coverImage":null}""")) {
            val plain = toGroupEntity(SekerChatJson.decodeFromString<Group>(json))
            assertNull(plain.coverFileId)
            assertNull(plain.coverHasThumbnail)
        }
    }
}
