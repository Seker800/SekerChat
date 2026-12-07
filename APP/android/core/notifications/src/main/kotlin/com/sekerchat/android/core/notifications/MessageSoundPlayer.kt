package com.sekerchat.android.core.notifications

import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.util.Log
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.PI
import kotlin.math.sin

/**
 * Plays the short message/mention tones the web client uses.
 *
 * The app sounds these itself while it is in the foreground, because foreground notifications
 * are posted silently to avoid alerting twice for one message.
 */
class MessageSoundPlayer(context: Context) {

    private val appContext = context.applicationContext
    private val audioManager = appContext.getSystemService(AudioManager::class.java)
    private val notificationManager = appContext.getSystemService(NotificationManager::class.java)
    private val executor = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "sekerchat-sound").apply { isDaemon = true }
    }
    private val lastMessageSoundAt = AtomicLong(0)

    /** Returns true when a tone was queued, so the caller can silence the duplicate notification. */
    fun playMessage(): Boolean {
        val now = System.currentTimeMillis()
        val previous = lastMessageSoundAt.get()
        if (now - previous < MESSAGE_SOUND_INTERVAL_MS) return false
        if (!lastMessageSoundAt.compareAndSet(previous, now)) return false
        return play(ToneSynth.messagePcm(), "message")
    }

    fun playMention(): Boolean = play(ToneSynth.mentionPcm(), "mention")

    fun release() {
        executor.shutdownNow()
    }

    private fun play(pcm: ShortArray, kind: String): Boolean {
        if (!alertsAllowed()) {
            Log.d(TAG, "skipped $kind: silent mode or DND")
            return false
        }
        Log.d(TAG, "playing $kind")
        executor.execute {
            val track = runCatching { buildTrack(pcm) }.getOrNull() ?: return@execute
            try {
                track.write(pcm, 0, pcm.size)
                track.play()
                Thread.sleep(pcm.size * 1_000L / ToneSynth.SAMPLE_RATE + 60)
            } catch (error: Exception) {
                // A missing audio route must never take down message delivery.
                Log.d(TAG, "playback failed: ${error.javaClass.simpleName}")
            } finally {
                runCatching { track.stop() }
                track.release()
            }
        }
        return true
    }

    /** Silent mode and Do Not Disturb keep the app quiet even while it is in the foreground. */
    private fun alertsAllowed(): Boolean {
        if (audioManager?.ringerMode != AudioManager.RINGER_MODE_NORMAL) return false
        return notificationManager?.currentInterruptionFilter == NotificationManager.INTERRUPTION_FILTER_ALL
    }

    private fun buildTrack(pcm: ShortArray): AudioTrack =
        AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(ToneSynth.SAMPLE_RATE)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build(),
            )
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setBufferSizeInBytes(pcm.size * Short.SIZE_BYTES)
            .build()

    private companion object {
        const val TAG = "SekerSound"
        const val MESSAGE_SOUND_INTERVAL_MS = 1_000L
    }
}

/** Pure PCM synthesis; mirrors apps/frontend-react/src/utils/sound.ts. */
internal object ToneSynth {
    const val SAMPLE_RATE = 44_100

    private const val MESSAGE_FREQUENCY = 800.0
    private const val MESSAGE_LENGTH_MS = 150
    private const val MENTION_FREQUENCY = 1_000.0
    private const val MENTION_LENGTH_MS = 80
    private const val MENTION_GAP_MS = 100
    private const val ATTACK_MS = 8
    private const val RELEASE_MS = 16
    private const val PEAK = 0.35

    fun messagePcm(): ShortArray =
        render(toneCount = 1, lengthMs = MESSAGE_LENGTH_MS, gapMs = 0, frequency = MESSAGE_FREQUENCY)

    fun mentionPcm(): ShortArray =
        render(toneCount = 3, lengthMs = MENTION_LENGTH_MS, gapMs = MENTION_GAP_MS, frequency = MENTION_FREQUENCY)

    private fun render(toneCount: Int, lengthMs: Int, gapMs: Int, frequency: Double): ShortArray {
        val toneSamples = samplesFor(lengthMs)
        val gapSamples = samplesFor(gapMs)
        val pcm = ShortArray(toneSamples * toneCount + gapSamples * (toneCount - 1))
        var offset = 0
        repeat(toneCount) { index ->
            offset = renderTone(pcm, offset, frequency, toneSamples)
            if (index < toneCount - 1) offset += gapSamples
        }
        return pcm
    }

    private fun samplesFor(durationMs: Int): Int = durationMs * SAMPLE_RATE / 1_000

    private fun renderTone(pcm: ShortArray, start: Int, frequency: Double, sampleCount: Int): Int {
        val attackSamples = samplesFor(ATTACK_MS).coerceAtLeast(1)
        val releaseSamples = samplesFor(RELEASE_MS).coerceAtLeast(1)
        for (i in 0 until sampleCount) {
            val envelope = when {
                i < attackSamples -> i.toDouble() / attackSamples
                i >= sampleCount - releaseSamples -> (sampleCount - i).toDouble() / releaseSamples
                else -> 1.0
            }
            val value = sin(2.0 * PI * frequency * i / SAMPLE_RATE) * PEAK * envelope
            pcm[start + i] = (value * Short.MAX_VALUE).toInt().toShort()
        }
        return start + sampleCount
    }
}
