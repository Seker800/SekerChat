package com.sekerchat.android.core.notifications

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.data.IncomingNotice

/** Implemented by the Application class so services can reach the one object graph. */
interface SekerChatHost {
    val container: AppContainer
}

object Notifications {
    const val CHANNEL_MESSAGES = "messages"
    const val CHANNEL_SERVICE = "connection"

    const val EXTRA_GROUP_ID = "extra_group_id"
    const val EXTRA_MESSAGE_ID = "extra_message_id"
    const val ACTION_REPLY = "com.sekerchat.android.action.REPLY"
    const val EXTRA_REPLY_TEXT = "extra_reply_text"
    const val KEY_REPLY_TEXT = "reply_text"

    const val SERVICE_NOTIFICATION_ID = 1001
    private const val MESSAGE_GROUP_SUMMARY_ID = 2000

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return

        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_MESSAGES,
                "消息",
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = "新消息与提及提醒"
                enableVibration(true)
            },
        )
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_SERVICE,
                "保持连接",
                NotificationManager.IMPORTANCE_MIN,
            ).apply {
                description = "保持消息连接的常驻通知，可以隐藏但不要关闭"
                setShowBadge(false)
            },
        )
    }

    fun serviceNotification(context: Context): Notification =
        NotificationCompat.Builder(context, CHANNEL_SERVICE)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle("SekerChat")
            .setContentText("正在接收消息")
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()

    fun postMessage(context: Context, notice: IncomingNotice, silent: Boolean = false) {
        val manager = NotificationManagerCompat.from(context)
        if (!manager.areNotificationsEnabled()) return

        val openIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_GROUP_ID, notice.groupId)
            putExtra(EXTRA_MESSAGE_ID, notice.messageId)
        }
        val openPending = openIntent?.let {
            PendingIntent.getActivity(
                context,
                notice.groupId.hashCode(),
                it,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }

        val replyIntent = Intent(context, ReplyReceiver::class.java).apply {
            action = ACTION_REPLY
            putExtra(EXTRA_GROUP_ID, notice.groupId)
            putExtra(EXTRA_MESSAGE_ID, notice.messageId)
        }
        val replyPending = PendingIntent.getBroadcast(
            context,
            notice.messageId.hashCode(),
            replyIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
        )

        val remoteInput = androidx.core.app.RemoteInput.Builder(KEY_REPLY_TEXT)
            .setLabel("回复")
            .build()

        val title = notice.groupName.ifBlank { "新消息" }
        val body = buildString {
            if (notice.senderName != null) append(notice.senderName).append("：")
            append(if (notice.preview.isNotBlank()) notice.preview else "发来一条消息")
            if (notice.mentioned) append("（提到了你）")
        }

        val notification = NotificationCompat.Builder(context, CHANNEL_MESSAGES)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setContentIntent(openPending)
            .apply {
                // The foreground app plays its own tone; a notification that also sounds would
                // alert twice for the same message.
                if (silent) setSilent(true)
            }
            // Locked screens show only "新消息": message text is private by default.
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(
                NotificationCompat.Builder(context, CHANNEL_MESSAGES)
                    .setSmallIcon(android.R.drawable.stat_notify_chat)
                    .setContentTitle("新消息")
                    .setContentIntent(openPending)
                    .build(),
            )
            .addAction(
                NotificationCompat.Action.Builder(android.R.drawable.ic_menu_send, "回复", replyPending)
                    .addRemoteInput(remoteInput)
                    .build(),
            )
            .build()

        runCatching {
            manager.notify(notice.messageId.hashCode(), notification)
        }
    }

    fun cancelAll(context: Context) {
        NotificationManagerCompat.from(context).cancelAll()
    }

    /** Clears message notifications without touching the ongoing connection notification. */
    fun cancelMessageNotifications(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.activeNotifications
            .filter { it.notification.channelId == CHANNEL_MESSAGES }
            .forEach { runCatching { manager.cancel(it.tag, it.id) } }
    }
}
