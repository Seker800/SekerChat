package com.sekerchat.android.core.notifications

import android.app.Service
import android.content.Intent
import android.os.IBinder
import androidx.core.app.NotificationManagerCompat
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.data.SessionState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Keeps one WebSocket alive while the app is backgrounded.
 *
 * Android kills background sockets freely, so the connection lives inside a foreground service
 * with a low-priority notification. This is the deliberate trade-off until a vendor push channel
 * is worth its review overhead for a ten-person team.
 */
class RealtimeService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var container: AppContainer? = null
    private var soundPlayer: MessageSoundPlayer? = null
    private var started = false

    override fun onCreate() {
        super.onCreate()
        Notifications.ensureChannels(this)

        val host = application as? SekerChatHost
        if (host == null) {
            stopSelf()
            return
        }
        container = host.container
        soundPlayer = MessageSoundPlayer(this)

        // startForeground must follow startForegroundService quickly. Session restoration can
        // take a network round trip, and at boot it has not started yet, so post the ongoing
        // notification before waiting for it.
        startForeground(Notifications.SERVICE_NOTIFICATION_ID, Notifications.serviceNotification(this))

        scope.launch {
            val state = withTimeoutOrNull(SESSION_RESOLVE_TIMEOUT_MS) {
                container?.session?.state?.first { it !is SessionState.Loading }
            }
            if (state is SessionState.LoggedIn) {
                startForSession()
                // A boot/update receiver can start us before Application finishes restoring
                // credentials. Only this registered service may stop itself on logout.
                host.container.session.state.first { it !is SessionState.LoggedIn }
            }
            stopSelf()
        }
    }

    private fun startForSession() {
        if (started) return
        val app = container ?: return
        started = true
        app.startRealtime()
        ReconnectWatchdog.schedule(this)
        scope.launch {
            app.coordinator.notices.collect { notice ->
                val enabled = app.settings.notificationsEnabled.first()
                if (!enabled) return@collect
                if (!NotificationManagerCompat.from(this@RealtimeService).areNotificationsEnabled()) return@collect

                val soundQueued = if (app.isAppForeground) {
                    soundPlayer?.let { player ->
                        if (notice.mentioned) player.playMention() else player.playMessage()
                    } ?: false
                } else {
                    false
                }
                Notifications.postMessage(this@RealtimeService, notice, silent = soundQueued)
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (container == null) stopSelf()
        return START_STICKY
    }

    override fun onDestroy() {
        val signedOut = container?.session?.state?.value !is SessionState.LoggedIn
        if (signedOut) {
            Notifications.cancelMessageNotifications(this)
            ReconnectWatchdog.cancel(this)
        }
        container?.stopRealtime()
        soundPlayer?.release()
        soundPlayer = null
        container = null
        scope.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private companion object {
        const val SESSION_RESOLVE_TIMEOUT_MS = 60_000L
    }
}
