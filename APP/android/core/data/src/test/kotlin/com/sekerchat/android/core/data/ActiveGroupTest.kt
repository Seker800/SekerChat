package com.sekerchat.android.core.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ActiveGroupTest {
    @Test fun latePauseCannotClearAnotherScreenEvenInTheSameGroup() {
        val active = ActiveGroupTracker()
        val leaveFirst = active.enter("a")
        val leaveSecond = active.enter("a")
        leaveFirst()
        assertEquals("a", active.groupId.value)
        val leaveThird = active.enter("b")
        leaveSecond()
        assertEquals("b", active.groupId.value)
        leaveThird()
        assertNull(active.groupId.value)
    }
}
