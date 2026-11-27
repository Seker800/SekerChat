package com.sekerchat.android.core.notifications

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.RemoteInput
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

private val receiverScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

/** Handles the inline "回复" action on a message notification. */
class ReplyReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Notifications.ACTION_REPLY) return

        val groupId = intent.getStringExtra(Notifications.EXTRA_GROUP_ID) ?: return
        val text = RemoteInput.getResultsFromIntent(intent)
            ?.getCharSequence(Notifications.KEY_REPLY_TEXT)
            ?.toString()
            ?.trim()
        if (text.isNullOrBlank()) return

        val host = context.applicationContext as? SekerChatHost ?: return
        val pending = goAsync()
        receiverScope.launch {
            try {
                host.container.messages.sendText(groupId, text)
            } finally {
                pending.finish()
            }
        }
    }
}
