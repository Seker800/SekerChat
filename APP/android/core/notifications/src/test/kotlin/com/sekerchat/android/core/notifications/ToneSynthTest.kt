package com.sekerchat.android.core.notifications

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

class ToneSynthTest {

    @Test
    fun messageToneHasExpectedLength() {
        val pcm = ToneSynth.messagePcm()

        assertEquals(150 * ToneSynth.SAMPLE_RATE / 1_000, pcm.size)
        assertTrue(pcm.any { it != 0.toShort() })
    }

    @Test
    fun mentionToneKeepsSilenceBetweenTheThreeBeeps() {
        val pcm = ToneSynth.mentionPcm()

        assertEquals(440 * ToneSynth.SAMPLE_RATE / 1_000, pcm.size)
        val gapStart = 80 * ToneSynth.SAMPLE_RATE / 1_000 + 4
        val gapEnd = 180 * ToneSynth.SAMPLE_RATE / 1_000 - 4
        assertTrue((gapStart until gapEnd).all { pcm[it] == 0.toShort() })
    }

    @Test
    fun peakStaysBelowFullScale() {
        val peak = ToneSynth.mentionPcm().maxOf { abs(it.toInt()) }

        assertTrue(peak < Short.MAX_VALUE)
        assertTrue(peak > Short.MAX_VALUE / 4)
    }
}
