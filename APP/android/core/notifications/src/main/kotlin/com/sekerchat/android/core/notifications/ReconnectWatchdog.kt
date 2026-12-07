package com.sekerchat.android.core.notifications

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import com.sekerchat.android.core.data.SecureTokenStore

/**
 * Periodic alarm that restarts [RealtimeService] if the system or an OEM task killer removed it.
 *
 * The alarm lives in AlarmManager, so it survives process death; a wake-up is delivered even in
 * Doze, within the platform's inexact-alarm throttling. This is a best-effort fallback for the
 * case where no vendor push channel exists.
 */
object ReconnectWatchdog {

    internal const val ACTION = "com.sekerchat.android.action.REALTIME_WATCHDOG"
    private const val INTERVAL_MS = 15 * 60 * 1000L
    private const val REQUEST_CODE = 7301

    fun schedule(context: Context) {
        val alarmManager = context.getSystemService(AlarmManager::class.java) ?: return
        val nextAt = System.currentTimeMillis() + INTERVAL_MS
        runCatching {
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextAt, pendingIntent(context))
        }
    }

    fun cancel(context: Context) {
        val alarmManager = context.getSystemService(AlarmManager::class.java) ?: return
        runCatching { alarmManager.cancel(pendingIntent(context)) }
    }

    private fun pendingIntent(context: Context): PendingIntent =
        PendingIntent.getBroadcast(
            context,
            REQUEST_CODE,
            Intent(context, ReconnectWatchdogReceiver::class.java).setAction(ACTION),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
}

class ReconnectWatchdogReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ReconnectWatchdog.ACTION) return

        if (SecureTokenStore(context).accessToken().isNullOrBlank()) {
            ReconnectWatchdog.cancel(context)
            return
        }

        val started = runCatching {
            ContextCompat.startForegroundService(context, Intent(context, RealtimeService::class.java))
        }.isSuccess
        if (!started) {
            // Without the battery-optimization exemption the system refuses background
            // foreground-service starts. Retrying every interval would only burn wake-ups;
            // the next app launch or login schedules the watchdog again.
            return
        }
        ReconnectWatchdog.schedule(context)
    }
}
