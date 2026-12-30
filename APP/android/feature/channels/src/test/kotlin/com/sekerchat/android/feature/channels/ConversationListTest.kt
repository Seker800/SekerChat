package com.sekerchat.android.feature.channels

import com.sekerchat.android.core.model.Group
import com.sekerchat.android.core.model.GroupCover
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ConversationListTest {
    private fun row(name: String, server: String? = null, direct: Boolean = false): ChannelRowModel {
        val group = Group(id = name, name = name, serverId = server, isDM = direct, coverImage = GroupCover("image"))
        return ChannelRowModel(group, direct, name, "", server, null)
    }

    private val design = row("Design", "studio")
    private val release = row("发布记录", "ops")
    private val person = row("Lin", direct = true)
    private val rows = listOf(design, person, release)

    @Test
    fun inboxAndPrivateMessagesStaySeparate() {
        assertEquals(listOf(design, release), visibleConversations(rows, false, null, null))
        assertEquals(listOf(person), visibleConversations(rows, true, null, null))
    }

    @Test
    fun searchRespectsTheCurrentServer() {
        assertEquals(listOf(design), visibleConversations(rows, false, "studio", " DES "))
        assertTrue(visibleConversations(rows, false, "ops", "DES").isEmpty())
    }

    @Test
    fun onlyChannelsWithValidArtworkDisplayCovers() {
        assertTrue(design.group.hasCover)
        assertFalse(person.group.hasCover)
        assertFalse(design.group.copy(coverImage = null).hasCover)
        assertFalse(design.group.copy(coverImage = GroupCover(" ")).hasCover)
    }
}
