package com.sekerchat.android

import android.app.Application
import android.app.Application.ActivityLifecycleCallbacks
import android.content.Intent
import androidx.core.content.ContextCompat
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.data.ImageDiskCache
import com.sekerchat.android.core.data.SessionState
import com.sekerchat.android.core.notifications.Notifications
import com.sekerchat.android.core.notifications.RealtimeService
import com.sekerchat.android.core.notifications.SekerChatHost
import com.sekerchat.android.core.ui.ByteFetcher
import com.sekerchat.android.core.ui.ImageFetch
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import com.sekerchat.android.core.data.SessionImages
import com.sekerchat.android.core.network.owns
import kotlinx.coroutines.launch
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/**
 * Owns the process-wide [AppContainer].
 *
 * Image loading is bound here so every private avatar and attachment is fetched with the same
 * authenticated client as the rest of the app.
 */
class SekerChatApp : Application(), SekerChatHost {

    override val container: AppContainer by lazy { AppContainer(this) }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    private val imageCache by lazy { ImageDiskCache(cacheDir) }
    private var images: SessionImages? = null

    override fun onCreate() {
        super.onCreate()
        container.onSignOutCleanup = {
            unbindImages()
            imageCache.clear()
        }
        Notifications.ensureChannels(this)
        scope.launch(Dispatchers.IO) { imageCache.prune() }
        trackForeground()
        trackSessionService()
        scope.launch { container.session.bootstrap() }
    }

    /**
     * The connection service exists only while signed in. Starting it here (and nowhere else)
     * keeps "登录就常驻、退出就消失" true, including after a logout from any screen.
     */
    private fun trackSessionService() {
        scope.launch {
            container.session.state.collect { state ->
                if (state is SessionState.LoggedIn) {
                    bindImageLoader()
                    ensureRealtimeService()
                } else {
                    unbindImages()
                    // RealtimeService owns shutdown after its foreground registration.
                }
            }
        }
    }

    /** 只有登录态才需要长连接；重复调用是幂等的，服务被系统杀掉后这里会把它拉回来。 */
    private fun ensureRealtimeService() {
        if (container.session.state.value !is SessionState.LoggedIn) return
        runCatching {
            ContextCompat.startForegroundService(
                this,
                Intent(this, RealtimeService::class.java),
            )
        }
    }

    private fun trackForeground() {
        registerActivityLifecycleCallbacks(
            object : ActivityLifecycleCallbacks {
                override fun onActivityResumed(activity: android.app.Activity) {
                    container.setForeground(true)
                    // 回到前台时顺手确认长连接服务还活着：系统清理过后台服务时，
                    // 界面看起来一切正常，但其实一条消息都收不到。
                    ensureRealtimeService()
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

    @Synchronized
    private fun bindImageLoader() {
        if (images != null) return
        val state = container.session.state.value as? SessionState.LoggedIn ?: return
        val account = "${container.address.origin}/${state.user.id}"
        val loader = SessionImages(imageCache, account) { request ->
            val client = if (container.address.owns(request.url)) {
                container.client.rawClient
            } else {
                container.client.bareClient
            }
            client.newCall(request)
        }
        images = loader
        ImageFetch.bind(ByteFetcher { rawUrl ->
            val url = container.files.resolveUrl(rawUrl)?.toHttpUrlOrNull() ?: return@ByteFetcher null
            loader.fetch(url)
        })
    }

    @Synchronized
    private fun unbindImages() {
        ImageFetch.bind(null)
        images?.close()
        images = null
    }
}
