package com.sekerchat.android.feature.channels

import com.sekerchat.android.core.model.UserOption
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class InviteCandidatesTest {

    private val candidates = listOf(
        UserOption(id = "1", email = "alice@example.test", displayName = "Alice"),
        UserOption(id = "2", email = "bob@example.test", displayName = "鲍勃"),
        UserOption(id = "3", email = "carol@example.test", displayName = null),
        UserOption(id = "4", email = "alina@example.test", displayName = "alina"),
    )

    @Test
    fun `empty query keeps the server order`() {
        assertEquals(candidates, matchInviteCandidates(candidates, ""))
        assertEquals(candidates, matchInviteCandidates(candidates, "   "))
    }

    @Test
    fun `matches a chinese nickname`() {
        assertEquals(listOf("2"), matchInviteCandidates(candidates, "鲍").map { it.id })
    }

    @Test
    fun `matches the nickname prefix before a partial match`() {
        assertEquals(listOf("1", "4"), matchInviteCandidates(candidates, "ali").map { it.id })
    }

    @Test
    fun `falls back to the email when the nickname does not match`() {
        assertEquals(listOf("2"), matchInviteCandidates(candidates, "bob").map { it.id })
    }

    @Test
    fun `returns nothing when nothing matches`() {
        assertTrue(matchInviteCandidates(candidates, "zzz").isEmpty())
    }

    @Test
    fun `label prefers the nickname and falls back to the email`() {
        assertEquals("Alice", inviteLabel(candidates[0]))
        assertEquals("carol@example.test", inviteLabel(candidates[2]))
        assertEquals("only@example.test", inviteLabel(UserOption(id = "9", email = "only@example.test")))
        assertEquals("这个成员", inviteLabel(UserOption(id = "10")))
    }

    @Test
    fun `only duplicated labels need the email hint`() {
        val duplicated = duplicatedInviteLabels(candidates + UserOption(id = "5", email = "alice2@example.test", displayName = "alice"))
        assertEquals(setOf("alice"), duplicated)
    }
}
