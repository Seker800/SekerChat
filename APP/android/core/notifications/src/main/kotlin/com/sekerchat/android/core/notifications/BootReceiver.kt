package com.sekerchat.android.core.notifications

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import com.sekerchat.android.core.data.SecureTokenStore

/**
 * Restores the long connection after a reboot or an app update.
 *
 * Without a vendor push channel this is the only way messages reach a user who has not opened
 * the app since the device restarted.
 */
class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> Unit
            else -> return
        }
        if (SecureTokenStore(context).accessToken().isNullOrBlank()) return
        runCatching {
            ContextCompat.startForegroundService(context, Intent(context, RealtimeService::class.java))
        }
    }
}
