package com.sekerchat.android

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.sekerchat.android.core.notifications.Notifications
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

class MainActivity : ComponentActivity() {

    private val pendingGroupId = MutableStateFlow<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        handleIntent(intent)
        val container = (application as SekerChatApp).container
        setContent {
            AppRoot(
                container = container,
                pendingGroupId = pendingGroupId as StateFlow<String?>,
            )
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    private fun handleIntent(intent: Intent?) {
        val groupId = intent?.getStringExtra(Notifications.EXTRA_GROUP_ID) ?: return
        if (groupId.isNotBlank()) pendingGroupId.value = groupId
    }

    fun consumePendingGroup() {
        pendingGroupId.value = null
    }
}
