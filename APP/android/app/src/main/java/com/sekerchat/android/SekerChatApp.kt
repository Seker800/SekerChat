package com.sekerchat.android

import android.app.Activity
import android.app.Application
import android.app.Application.ActivityLifecycleCallbacks
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.notifications.Notifications
import com.sekerchat.android.core.notifications.SekerChatHost
import com.sekerchat.android.core.ui.ByteFetcher
import com.sekerchat.android.core.ui.ImageFetch
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import okhttp3.Request

/**
 * Owns the process-wide [AppContainer].
 *
 * Image loading is bound here so every private avatar and attachment is fetched with the same
 * authenticated client as the rest of the app.
 */
class SekerChatApp : Application(), SekerChatHost {

    override val container: AppContainer by lazy { AppContainer(this) }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    override fun onCreate() {
        super.onCreate()
        Notifications.ensureChannels(this)
        bindImageLoader()
        trackForeground()
        scope.launch { container.session.bootstrap() }
    }

    private fun trackForeground() {
        registerActivityLifecycleCallbacks(
            object : ActivityLifecycleCallbacks {
                override fun onActivityResumed(activity: android.app.Activity) {
                    container.setForeground(true)
                }

                override fun onActivityPaused(activity: android.app.Activity) {
                    container.setForeground(false)
                }

                override fun onActivityCreated(activity: android.app.Activity, savedInstanceState: android.os.Bundle?) = Unit
                override fun onActivityStarted(activity: android.app.Activity) = Unit
                override fun onActivityStopped(activity: android.app.Activity) = Unit
                override fun onActivitySaveInstanceState(activity: android.app.Activity, outState: android.os.Bundle) = Unit
                override fun onActivityDestroyed(activity: android.app.Activity) = Unit
            },
        )
    }

    private fun bindImageLoader() {
        ImageFetch.fetcher = ByteFetcher { rawUrl ->
            kotlinx.coroutines.withContext(Dispatchers.IO) {
                val origin = container.address.origin
                val url = if (rawUrl.startsWith("/") && origin.isNotEmpty()) "$origin$rawUrl" else rawUrl
                // Only our own API gets the bearer token; presigned object URLs are self-authorising.
                val client = if (origin.isNotEmpty() && url.startsWith(origin)) {
                    container.client.rawClient
                } else {
                    container.client.bareClient
                }
                runCatching {
                    client.newCall(Request.Builder().url(url).get().build()).execute().use { response ->
                        if (response.isSuccessful) response.body.bytes() else null
                    }
                }.getOrNull()
            }
        }
    }
}
