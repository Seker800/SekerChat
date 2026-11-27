package com.sekerchat.android.core.notifications

import android.app.Service
import android.content.Intent
import android.os.IBinder
import androidx.core.app.NotificationManagerCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * Keeps one WebSocket alive while the app is backgrounded.
 *
 * Android kills background sockets freely, so the connection lives inside a foreground service
 * with a low-priority notification. This is the deliberate trade-off until a vendor push channel
 * is worth its review overhead for a ten-person team.
 */
class RealtimeService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var container: com.sekerchat.android.core.data.AppContainer? = null

    override fun onCreate() {
        super.onCreate()
        Notifications.ensureChannels(this)

        val host = application as? SekerChatHost
        if (host == null) {
            stopSelf()
            return
        }
        // Never keep a "正在接收消息" notification alive for a signed-out process.
        if (host.container.session.state.value !is com.sekerchat.android.core.data.SessionState.LoggedIn) {
            stopSelf()
            return
        }
        container = host.container

        startForeground(Notifications.SERVICE_NOTIFICATION_ID, Notifications.serviceNotification(this))

        val app = host.container
        app.startRealtime()

        scope.launch {
            app.coordinator.notices.collect { notice ->
                val enabled = app.settings.notificationsEnabled.first()
                if (!enabled) return@collect
                if (!NotificationManagerCompat.from(this@RealtimeService).areNotificationsEnabled()) return@collect
                Notifications.postMessage(this@RealtimeService, notice)
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (container == null) stopSelf()
        return START_STICKY
    }

    override fun onDestroy() {
        container?.stopRealtime()
        container = null
        scope.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
